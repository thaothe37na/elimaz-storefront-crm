import { z } from "zod";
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
import { productCode } from "./naming";
import { createNhanhPromotionSource } from "./promotions";
import { catalogRevision, createNhanhStore } from "./store";
import { inventoryUpdates, refreshInBackground } from "./sync";

type BuiltCatalog = {
	products: (WebProduct & { sourceModelId: number })[];
	categories: { id: string; name: string }[];
	upcoming: { id: string; name: string }[];
};
const catalogCache = new Map<
	string,
	{ revision: string; at: number; value: BuiltCatalog }
>();

// Adapts the synced Nhanh snapshot to the website catalog model and wraps the few live calls checkout needs.
export const VARIANT_PREFIX = "nhanh-";
const int = z.coerce.number().int();
/** Label names for a model's Nhanh tag ids; unknown ids (label deleted in Nhanh) are dropped. */
export function labelsOf(
	tagIds: number[] | null | undefined,
	names: Map<number, string>,
) {
	const labels = (tagIds ?? []).flatMap((id) => {
		const name = names.get(id);
		return name ? [name] : [];
	});
	return labels.length ? { labels } : {};
}
const slugify = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/đ/g, "d")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 80);

export type WebVariant = {
	id: string;
	color: string;
	size: string;
	unitPrice: number;
	available: number;
	sku?: string;
};
export type WebProduct = {
	id: string;
	slug: string;
	name: string;
	code?: string;
	categoryId: string;
	variants: WebVariant[];
	mediaStatus: "AVAILABLE" | "MISSING";
	description?: string[];
	listedAt?: string;
	/** Nhanh "Xuất xứ", e.g. "Việt Nam"; absent when staff have not set it. */
	origin?: string;
	/** Nhanh "Thương hiệu" name; absent when staff have not set one (the product page then shows "ELIMAZ"). */
	brand?: string;
	/** Nhanh label names (e.g. "Must have", "Must try"). */
	labels?: string[];
	/** Units sold in the last 30 days across every channel (all colours/sizes of the model). */
	soldRecently?: number;
	galleryByColor: Record<string, { url: string; alt: string }[]>;
};

const foldName = (s: string) =>
	s
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[đĐ]/g, "d")
		.replace(/\s+/g, "")
		.toLowerCase();
/**
 * The live API has sent countryName as the plain and accented names run together ("Viet NamViệt Nam", seen
 * 2026-10-27): keep the accented one. Any other value is shown as staff entered it.
 */
export function cleanOrigin(value: string) {
	const v = value.replace(/\s+/g, " ").trim();
	for (let i = 1; i < v.length; i++) {
		const a = v.slice(0, i).trim(),
			b = v.slice(i).trim();
		if (a && b && foldName(a) === foldName(b))
			return b.normalize("NFD").length > a.normalize("NFD").length ? b : a;
	}
	return v;
}
/** Brand name for a model: the parent's brand wins, else the first SKU's; none (or unknown id) = no brand. */
export function brandOf(
	model: number | null | undefined,
	variants: { variant: { brandId?: number | null } }[],
	names: Map<number, string>,
) {
	const id = model || variants.find((v) => v.variant.brandId)?.variant.brandId;
	const brand = id ? names.get(id) : undefined;
	return brand ? { brand } : {};
}
// The parent's "Xuất xứ" wins; otherwise the first SKU that has one (staff may fill it per SKU only).
export function originOf(
	model: string | null | undefined,
	variants: { variant: { origin?: string | null } }[],
) {
	const origin = cleanOrigin(
		model || variants.find((v) => v.variant.origin)?.variant.origin || "",
	);
	return origin ? { origin } : {};
}
export function createNhanhSource(
	settings: NhanhSettings,
	fetchImpl?: typeof fetch,
) {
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

	function descriptionOf(raw: string | undefined) {
		const paragraphs = raw
			? z.array(z.string()).catch([]).parse(JSON.parse(raw).paragraphs)
			: [];
		return paragraphs.length ? { description: paragraphs } : {};
	}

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
		const { models, variants, categories, descriptions } = store.readCatalog();
		const tagNames = new Map(
			z
				.array(z.object({ id: z.number(), name: z.string() }))
				.catch([])
				.parse(JSON.parse(store.getState("productTags") ?? "[]"))
				.map((t) => [t.id, t.name]),
		);
		const brandNames = new Map(
			z
				.array(z.object({ id: z.number(), name: z.string() }))
				.catch([])
				.parse(JSON.parse(store.getState("productBrands") ?? "[]"))
				.map((b) => [b.id, b.name]),
		);
		const sold = z
			.record(z.string(), z.number())
			.catch({})
			.parse(JSON.parse(store.getState("sales30") ?? "{}").byVariant ?? {});
		const soldOf = (rows: typeof variants) => {
			const n = rows.reduce(
				(sum, x) => sum + (sold[x.variant.sourceVariantId] ?? 0),
				0,
			);
			return n > 0 ? { soldRecently: n } : {};
		};
		const byModel = new Map<number, typeof variants>();
		for (const v of variants) {
			const list = byModel.get(v.modelId);
			if (list) list.push(v);
			else byModel.set(v.modelId, [v]);
		}
		const products: (WebProduct & { sourceModelId: number })[] = [];
		for (const m of models) {
			const visible = (byModel.get(m.id) ?? [])
				.map((x) => x.variant)
				.filter((v) => v.publication !== "HIDDEN" && v.color && v.size);
			if (!visible.length) continue;
			const galleryByColor: WebProduct["galleryByColor"] = {};
			for (const v of visible) {
				const color = v.color as string;
				if (galleryByColor[color]) continue;
				const urls = v.images.length ? v.images : m.images;
				if (urls.length)
					galleryByColor[color] = urls.map((url) => ({
						url,
						alt: `${m.name.trim()} · ${color}`,
					}));
			}
			// Only models with at least one photo are sold on the web (owner decision 22/10); NHANH_REQUIRE_IMAGES=0 lists all.
			if (
				settings.requireImages !== false &&
				!Object.keys(galleryByColor).length
			)
				continue;
			products.push({
				sourceModelId: m.id,
				id: `nhanh-model-${m.id}`,
				slug: `${slugify(m.name) || "san-pham"}-${m.id}`,
				// Exactly as staff typed it in Nhanh (owner 28/10: "tên y như Nhanh"); the 22/10 tidy-up rule is retired.
				name: m.name.trim(),
				...(productCode(m.name, m.code)
					? { code: productCode(m.name, m.code) }
					: {}),
				categoryId: m.categoryId ? `nhanh-cat-${m.categoryId}` : "nhanh-cat-0",
				mediaStatus: Object.keys(galleryByColor).length
					? "AVAILABLE"
					: "MISSING",
				...descriptionOf(descriptions.get(m.id)),
				...(m.createdAt
					? { listedAt: new Date(m.createdAt * 1000).toISOString() }
					: {}),
				...labelsOf(m.tagIds, tagNames),
				...originOf(m.origin, byModel.get(m.id) ?? []),
				...brandOf(m.brandId, byModel.get(m.id) ?? [], brandNames),
				...soldOf(byModel.get(m.id) ?? []),
				galleryByColor,
				variants: visible.map((v) => ({
					id: VARIANT_PREFIX + v.sourceVariantId,
					color: v.color as string,
					size: v.size as string,
					unitPrice: v.unitPrice,
					available: v.publication === "SELLABLE" ? v.available : 0,
					...(v.code ? { sku: v.code } : {}),
				})),
			});
		}
		// Names and order come straight from Nhanh (CRM is the source of truth); a category that has no product on
		// sale yet is listed as upcoming ("Sắp ra mắt") until staff add one.
		const used = new Set(products.map((p) => p.categoryId));
		const all = categories.map((c) => ({
			id: `nhanh-cat-${c.id}`,
			name: c.name.trim(),
		}));
		return {
			products,
			categories: all.filter((c) => used.has(c.id)),
			upcoming: all.filter((c) => !used.has(c.id)),
		};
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
			const r = await client.call<unknown[]>("shipping/fee", { filters });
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
			ids.map((id) =>
				client.call<unknown[]>("shipping/fee", {
					filters: { ...filters, carrier: { id } },
				}),
			),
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
		if (usage.length) return pickByUsage(all, usage);
		return settings.preferredCarriers?.length
			? pickCarrier(all, settings.preferredCarriers)
			: all;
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
		const fold = (s: string) => s.trim().toLocaleLowerCase("vi");
		return names.flatMap((name) => {
			const hit = Object.entries(carrierNames).find(([, n]) =>
				fold(n).includes(fold(name)),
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
		const raw = store.getState(`order:${appOrderId}`);
		return raw
			? (JSON.parse(raw) as ReturnType<typeof mapOrderProjection>)
			: null;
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
		createOrder,
		findOrder,
		orderProjection,
		promotions: createNhanhPromotionSource(client, settings, store),
	};
}
export type NhanhSource = ReturnType<typeof createNhanhSource>;
