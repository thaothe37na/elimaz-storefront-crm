import { z } from "zod";
import type { CommerceSource } from "../commerce/source";
import { lowerVi } from "../../features/text";
import {
	type BuiltCatalog,
	projectCatalog,
	VARIANT_PREFIX,
} from "../catalog/nhanh-projection";
import { warmCatalogPhotos } from "../media/warm-photos";
import { tokenCheck } from "./alerts";
import { createNhanhClient, NhanhError } from "./client";
import { type NhanhSettings, readStoredToken } from "./config";
import {
	type CarrierUsage,
	carrierChoices,
	carrierNames,
	type DeliveryTimes,
	mapOrderProjection,
	parseOrderAdd,
	pickByUsage,
	pickCarrier,
} from "./mapping";
import { readOrderProjection } from "./orders";
import { createNhanhPromotionSource } from "./promotions";
import { nhanhReadCache, shippingFeeKey } from "./read-cache";
import { attributeOrder, productBrands, sales30 } from "./state";
import { catalogRevision, createNhanhStore } from "./store";
import { inventoryUpdates, refreshInBackground } from "./sync";

const catalogCache = new Map<
	string,
	{ revision: string; at: number; value: BuiltCatalog }
>();

// Opens the synced Nhanh snapshot as the website catalogue (projection in catalog/nhanh-projection.ts) and wraps
// the few live calls checkout needs.
export { VARIANT_PREFIX };

const int = z.coerce.number().int();
export function createNhanhSource(
	settings: NhanhSettings,
	fetchImpl?: typeof fetch,
): CommerceSource {
	const store = createNhanhStore(settings.dataDir);
	const token = readStoredToken(settings.dataDir);
	// Never connected (local, tests) says nothing; a revoked app counts as expired.
	if (token)
		tokenCheck(
			store,
			store.getState("tokenRevoked") ? { expiredAt: 0 } : token,
		);
	// Fail closed: no token, expired token, revoked app or another business never falls back to fixture data.
	if (
		!token ||
		token.businessId !== settings.businessId ||
		token.expiredAt * 1000 <= Date.now() ||
		store.getState("tokenRevoked")
	)
		throw new NhanhError("CRM_UNAVAILABLE");
	const client = createNhanhClient({
		appId: settings.appId,
		businessId: settings.businessId,
		accessToken: token.accessToken,
		baseUrl: settings.baseUrl,
		fetch: fetchImpl,
		readOnly: settings.readOnly,
	});
	if (settings.locationVersion !== "v2")
		throw new NhanhError("INTEGRATION_REVIEW", {
			reason: "UI supports 2-level addresses",
		});
	refreshInBackground(client, settings, store);
	if (!store.getState("catalogSyncedAt"))
		throw new NhanhError("CRM_UNAVAILABLE", {
			reason: "catalog not synced yet",
		});

	// The built catalog is reused until the snapshot changes (sync, webhook, admin) or 5 minutes pass:
	// every page and API call used to rebuild it from SQLite.
	function catalog() {
		const cacheKey = `${settings.dataDir}|${settings.requireImages !== false}`;
		const revision = catalogRevision(settings.dataDir);
		const hit = catalogCache.get(cacheKey);
		if (hit && hit.revision === revision && Date.now() - hit.at < 300_000)
			return hit.value;
		const value = buildCatalog();
		catalogCache.set(cacheKey, { revision, at: Date.now(), value });
		warmCatalogPhotos(
			value.products.flatMap((p) =>
				Object.values(p.galleryByColor).flatMap((photos) =>
					photos.map((photo) => photo.url),
				),
			),
		);
		return value;
	}

	function buildCatalog() {
		return projectCatalog(
			store.readCatalog(),
			{
				brandNames: new Map(
					productBrands.get(store).map((b) => [b.id, b.name]),
				),
				sold: sales30.get(store).byVariant,
				attributeOrder: attributeOrder.get(store),
			},
			{ requireImages: settings.requireImages !== false },
		);
	}

	function sourceVariant(variantId: string) {
		const id = Number(variantId.slice(VARIANT_PREFIX.length));
		if (
			!variantId.startsWith(VARIANT_PREFIX) ||
			!Number.isSafeInteger(id) ||
			id <= 0
		)
			return null;
		const v = store.variant(id);
		if (!v || v.publication === "HIDDEN" || !v.color || !v.size) return null;
		return v;
	}

	async function addresses(parentId?: number) {
		const parent = parentId ?? null;
		const cached = store.locations("v2", parent);
		if (cached.length) return cached;
		const r = await client.call<unknown[]>("shipping/location", {
			filters: {
				locationVersion: "v2",
				type: parent === null ? "CITY" : "WARD",
				...(parent === null ? {} : { parentId: parent }),
			},
		});
		const rows = z
			.array(z.object({ id: int.positive(), name: z.string() }))
			.catch([])
			.parse(r.data);
		store.saveLocations("v2", parent, rows);
		return store.locations("v2", parent);
	}

	function validLocation(cityId: number, wardId: number) {
		return (
			store.location("v2", wardId)?.parentId === cityId &&
			!!store.location("v2", cityId)
		);
	}

	async function shippingChoices(input: {
		weightGrams: number;
		merchandiseTotal: number;
		recipient: { cityId: number; wardId: number; address: string };
	}) {
		const depot = z
			.object({
				locationV2: z.object({
					cityId: int,
					wardId: int,
					address: z.string().optional().nullable(),
				}),
			})
			.safeParse(JSON.parse(store.getState("depot") ?? "null"));
		if (!depot.success)
			throw new NhanhError("STALE_SOURCE", {
				reason: "depot location missing",
			});
		const filters = {
			type: settings.shipConnection,
			depotId: settings.depotId,
			shippingWeight: input.weightGrams,
			price: input.merchandiseTotal,
			totalCod: input.merchandiseTotal,
			shippingFrom: {
				...depot.data.locationV2,
				address: depot.data.locationV2.address ?? "",
				locationVersion: "v2",
			},
			shippingTo: {
				cityId: input.recipient.cityId,
				wardId: input.recipient.wardId,
				address: input.recipient.address,
				locationVersion: "v2",
			},
		};
		// The same cart to the same ward asks the same question: answers are reused for 10 minutes, keyed by the whole
		// request (depot, weight, value, destination, carrier), so a fee is never reused for another address or parcel.
		const fee = (body: unknown) =>
			nhanhReadCache().shippingFee.get(shippingFeeKey(settings, body), () =>
				client.call<unknown[]>("shipping/fee", body),
			) as ReturnType<typeof client.call<unknown[]>>;
		const choices = (rows: unknown) =>
			carrierChoices(rows, {
				connection: settings.shipConnection,
				merchandiseTotal: input.merchandiseTotal,
				// Full customer fee; the commerce service applies freeship after discounts are known.
				freeShipThreshold: null,
			}).map((c) => ({
				...c,
				carrierName: carrierNames[c.carrierId] ?? `Hãng ${c.carrierId}`,
			}));
		if (settings.shipConnection === 1) {
			const r = await fee({ filters });
			const all = choices(r.data);
			return settings.preferredCarriers?.length
				? pickCarrier(all, settings.preferredCarriers)
				: all;
		}
		// Shop carrier accounts (type 2): Nhanh quotes one carrier per call (carrier.id is required).
		// Carriers and services follow the CRM's own recent orders; preferredCarriers is only the fallback.
		const usage = shopCarrierUsage();
		const ids = usage.length
			? [...new Set(usage.map((u) => u.carrierId))]
			: settings.preferredCarriers?.length
				? carrierIdsByName(settings.preferredCarriers)
				: Object.keys(carrierNames).map(Number);
		const quotes = await Promise.allSettled(
			ids.map((id) => fee({ filters: { ...filters, carrier: { id } } })),
		);
		const rows = quotes.flatMap((q) =>
			q.status === "fulfilled" && Array.isArray(q.value.data)
				? q.value.data
				: [],
		);
		const failed = quotes.find((q) => q.status === "rejected");
		if (!rows.length && failed?.status === "rejected") throw failed.reason;
		// Several shop accounts per carrier: quote with the one the CRM uses for that carrier.
		const accounts = settings.carrierAccounts ?? {};
		const all = choices(rows).filter(
			(c) =>
				c.carrier.sendCarrierType !== 2 ||
				!accounts[c.carrierId] ||
				c.carrier.accountId === accounts[c.carrierId],
		);
		const picked = usage.length
			? pickByUsage(all, usage)
			: settings.preferredCarriers?.length
				? pickCarrier(all, settings.preferredCarriers)
				: all;
		rememberServices(picked);
		return picked;
	}

	// Service names come only with a fee quote; the admin's carrier list shows the last ones seen (owner 11/11).
	function rememberServices(
		picked: { carrierId: number; serviceName: string }[],
	) {
		if (!picked.length) return;
		let known: Record<string, string> = {};
		try {
			known = JSON.parse(store.getState("carrierServiceNames") ?? "{}");
		} catch {
			known = {};
		}
		let changed = false;
		for (const c of picked)
			if (known[c.carrierId] !== c.serviceName) {
				known[c.carrierId] = c.serviceName;
				changed = true;
			}
		if (changed) store.setState("carrierServiceNames", JSON.stringify(known));
	}

	/** The carriers the shop's staff use in Nhanh (last 30 days), for the admin's "Hãng giao hàng trên web". */
	function carrierCatalog() {
		let names: Record<string, string> = {};
		try {
			names = JSON.parse(store.getState("carrierServiceNames") ?? "{}");
		} catch {
			names = {};
		}
		const byCarrier = new Map<number, number>();
		for (const u of shopCarrierUsage())
			byCarrier.set(u.carrierId, (byCarrier.get(u.carrierId) ?? 0) + u.count);
		const accounts = settings.carrierAccounts ?? {};
		return [...byCarrier]
			.sort((a, b) => b[1] - a[1])
			.map(([carrierId, orders]) => ({
				carrierId,
				name: carrierNames[carrierId] ?? `Hãng ${carrierId}`,
				serviceName: names[carrierId] ?? null,
				account: accounts[carrierId]
					? `Tài khoản ${accounts[carrierId]}`
					: null,
				orders,
			}));
	}

	function shopCarrierUsage(): CarrierUsage[] {
		const raw = store.getState("carrierUsage");
		if (!raw) return [];
		const r = z
			.object({
				usage: z.array(
					z.object({
						carrierId: int.positive(),
						serviceCode: z.string().min(1),
						count: int,
					}),
				),
			})
			.safeParse(JSON.parse(raw));
		return r.success ? r.data.usage : [];
	}

	function carrierIdsByName(names: string[]) {
		return names.flatMap((name) => {
			const hit = Object.entries(carrierNames).find(([, n]) =>
				lowerVi(n).includes(lowerVi(name)),
			);
			return hit ? [Number(hit[0])] : [];
		});
	}

	async function createOrder(payload: unknown) {
		const r = await client.call("order/add", payload);
		return parseOrderAdd(r.data);
	}

	// order/list cannot filter by appOrderId: scan the creation window of API-channel orders.
	async function findOrder(appOrderId: string, createdAtMs: number) {
		const from = Math.floor(createdAtMs / 1000) - 600,
			to = Math.floor(createdAtMs / 1000) + 3600;
		for await (const page of client.pages<unknown>(
			"order/list",
			{ createdAtFrom: from, createdAtTo: to, depotIds: [settings.depotId] },
			100,
			20,
		)) {
			for (const raw of page) {
				try {
					const o = mapOrderProjection(raw);
					if (o.appOrderId === appOrderId) return o;
				} catch {
					/* skip malformed rows */
				}
			}
		}
		return null;
	}

	function orderProjection(appOrderId: string) {
		return readOrderProjection(store, appOrderId);
	}

	/**
	 * Live sellable stock in our depot straight from Nhanh (product/inventory, read-only, ~0.1 s), used at checkout.
	 * Nhanh's `available` already excludes stock held by open orders. The answer also refreshes the snapshot so
	 * every shopper sees the corrected numbers. Variants Nhanh does not return count as 0.
	 */
	async function liveAvailable(variantIds: string[]) {
		const ids = variantIds.map((id) => Number(id.slice(VARIANT_PREFIX.length)));
		const r = await client.call<unknown[]>("product/inventory", {
			filters: { ids, depotIds: [settings.depotId] },
			paginator: { size: 100 },
		});
		const updates = inventoryUpdates(r.data ?? [], settings.depotId);
		if (updates.length) store.setAvailable(updates, Date.now());
		const live = new Map(
			updates.map((u) => [
				VARIANT_PREFIX + u.id,
				Math.max(0, Math.floor(u.available)),
			]),
		);
		return new Map(variantIds.map((id) => [id, live.get(id) ?? 0]));
	}

	/** Delivery days for a province (falls back to all provinces); undefined until enough orders were delivered. */
	function deliveryEstimate(cityId?: number) {
		const raw = store.getState("deliveryTimes");
		if (!raw) return undefined;
		const times = JSON.parse(raw) as DeliveryTimes;
		return (
			(cityId ? times.byCity?.[String(cityId)] : undefined) ?? times.overall
		);
	}

	return {
		catalog,
		deliveryEstimate,
		liveAvailable,
		sourceVariant,
		addresses,
		validLocation,
		shippingChoices,
		carrierCatalog,
		createOrder,
		findOrder,
		orderProjection,
		promotions: createNhanhPromotionSource(client, settings, store),
		depotId: settings.depotId,
		sourceName: settings.sourceName,
	};
}
export type NhanhSource = CommerceSource;
