import { z } from "zod";
import { syncOutcome, webhookFailed, websiteOrderDeleted } from "./alerts";
import { createNhanhClient, NhanhError } from "./client";
import type { NhanhSettings } from "./config";
import {
	carrierUsage,
	deliveryTimes,
	descriptionParagraphs,
	mapOrderProjection,
	mapProduct,
	type SourceVariant,
	unitsSold,
} from "./mapping";
import {
	markOrdersDeleted,
	markPartialReturn,
	reconcileOrders,
	saveOrderProjection,
} from "./orders";
import type { ModelRow, NhanhStore } from "./store";
import {
	markWebhook,
	pendingWebhooks,
	purgeWebhooks,
	webhookReceivedAt,
} from "./webhook";

type Client = ReturnType<typeof createNhanhClient>;
const int = z.coerce.number().int();
const rawProduct = z
	.object({
		id: int.positive(),
		parentId: int.optional().nullable(),
		name: z.string().default(""),
		code: z.string().default(""),
		categoryId: int.optional().nullable(),
		category: z
			.object({ id: int.optional().nullable() })
			.partial()
			.optional()
			.nullable(),
		images: z
			.object({
				avatar: z.string().nullable().optional(),
				others: z.array(z.string()).default([]),
			})
			.optional()
			.nullable(),
		createdAt: int.positive().optional().nullable(),
		// "Xuất xứ" in the Nhanh product form (Bảo hành tab).
		countryName: z.string().trim().max(100).optional().nullable().catch(null),
		// "Thương hiệu" in the Nhanh product form; names come from product/brand.
		brandId: int.nonnegative().optional().nullable().catch(null),
		// The live API may send arrays as JSON strings ("[12,15]") or plain lists ("12,15"), like depotIds;
		// anything unreadable becomes null (never an exception that would stop the whole sync).
		tagIds: z
			.preprocess((v) => {
				if (typeof v !== "string") return v;
				try {
					return v.trim().startsWith("[")
						? JSON.parse(v)
						: v.split(",").filter((x) => x.trim());
				} catch {
					return null;
				}
			}, z.array(int.positive()))
			.optional()
			.nullable()
			.catch(null),
	})
	.passthrough();

// parentId: -2 = parent (model), -1/empty = standalone product (model and its own only variant), > 0 = child SKU.
export function splitProducts(
	rows: unknown[],
	depotId: number,
	/** product/list rows always describe the labels: no tagIds there means "no labels" (webhooks may omit it). */
	fullRows = true,
) {
	const models: ModelRow[] = [];
	const variants: {
		modelId: number;
		variant: SourceVariant & {
			origin?: string | null;
			brandId?: number | null;
		};
	}[] = [];
	const review: { id: number; code: string }[] = [];
	for (const raw of rows) {
		const r = rawProduct.safeParse(raw);
		if (!r.success) continue;
		const p = r.data;
		const parentId = p.parentId ?? -1;
		const images = [p.images?.avatar, ...(p.images?.others ?? [])].filter(
			(u): u is string => !!u,
		);
		const model: ModelRow = {
			id: p.id,
			name: p.name,
			code: p.code,
			categoryId: p.categoryId ?? p.category?.id ?? null,
			images,
			createdAt: p.createdAt ?? null,
			tagIds: p.tagIds ?? (fullRows ? [] : null),
			origin: p.countryName || (fullRows ? "" : null),
			brandId: p.brandId || (fullRows ? 0 : null),
		};
		if (parentId === -2) {
			models.push(model);
			continue;
		}
		try {
			// Staff may fill "Xuất xứ" on the parent or only on its colour/size SKUs, which can arrive on another
			// page: each SKU keeps its own and the catalog read picks the parent's, else a SKU's.
			const variant = {
				...mapProduct(raw, depotId),
				origin: p.countryName || (fullRows ? "" : null),
				brandId: p.brandId || (fullRows ? 0 : null),
			};
			if (parentId > 0) variants.push({ modelId: parentId, variant });
			else {
				models.push(model);
				variants.push({ modelId: p.id, variant });
			}
		} catch (e) {
			if (e instanceof NhanhError) review.push({ id: p.id, code: e.code });
			else throw e;
		}
	}
	return { models, variants, review };
}

const now = () => Date.now();
// Bump to force one full rescan after an upgrade (2: createdAt for "Mới"; 3: every category, incl. paused ones;
// 4: product label ids for the homepage shelves; 5: origin "Xuất xứ"; 6: brand "Thương hiệu").
const CATALOG_SCHEMA = "6";

export async function syncCatalog(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
) {
	const startedAt = now();
	const last =
		store.getState("catalogSchema") === CATALOG_SCHEMA
			? Number(store.getState("catalogSyncedAt") ?? 0)
			: 0;
	// Incremental by updatedAt after the first full scan (docs: product updatedAt excludes stock).
	const filters = last ? { updatedAtFrom: Math.floor(last / 1000) - 300 } : {};
	const categories: { id: number; name: string; parentId: number | null }[] =
		[];
	for await (const page of client.pages<Record<string, unknown>>(
		"product/category",
		// Every category, active or paused: one without products yet is shown as "Sắp ra mắt".
		{},
		100,
	)) {
		for (const c of page) {
			const r = z
				.object({
					id: int.positive(),
					name: z.string(),
					parentId: int.optional().nullable(),
				})
				.safeParse(c);
			if (r.success)
				categories.push({
					id: r.data.id,
					name: r.data.name,
					parentId: r.data.parentId || null,
				});
		}
	}
	store.replaceCategories(categories);
	// Labels are optional content: a failure keeps the previous list.
	await syncTags(client, store).catch((e) =>
		console.error("[nhanh] tags", e instanceof NhanhError ? e.code : String(e)),
	);
	// Brand names are optional content too: a failure keeps the previous list (products then show "ELIMAZ").
	await syncBrands(client, store).catch((e) =>
		console.error(
			"[nhanh] brands",
			e instanceof NhanhError ? e.code : String(e),
		),
	);
	const depot = await client.call<unknown[]>("business/depot", {
		filters: { ids: [settings.depotId] },
	});
	const depotRow = z
		.array(
			z.object({
				id: int,
				location: z
					.object({
						cityId: int,
						districtId: int.optional().nullable(),
						wardId: int,
						address: z.string().optional().nullable(),
					})
					.partial()
					.optional()
					.nullable(),
				locationV2: z
					.object({
						cityId: int,
						wardId: int,
						address: z.string().optional().nullable(),
					})
					.partial()
					.optional()
					.nullable(),
			}),
		)
		.safeParse(depot.data);
	const found = depotRow.success
		? depotRow.data.find((d) => d.id === settings.depotId)
		: undefined;
	if (!found)
		throw new NhanhError("STALE_SOURCE", { reason: "depot not granted" });
	store.setState("depot", JSON.stringify(found));
	const missingParents = new Set<number>();
	const seenModels = new Set<number>();
	let reviewCount = 0;
	for await (const page of client.pages<unknown>(
		"product/list",
		filters,
		100,
	)) {
		const split = splitProducts(page, settings.depotId);
		store.upsertCatalog(split.models, split.variants, startedAt);
		for (const m of split.models) seenModels.add(m.id);
		for (const v of split.variants)
			if (!seenModels.has(v.modelId)) missingParents.add(v.modelId);
		reviewCount += split.review.length;
	}
	// Parents can sit on another page or be outside the status filter; fetch them by id (≤ 100 per call).
	const known = new Set(store.readCatalog().models.map((m) => m.id));
	const need = [...missingParents].filter((id) => !known.has(id));
	for (let i = 0; i < need.length; i += 100) {
		const r = await client.call<unknown[]>("product/list", {
			filters: { ids: need.slice(i, i + 100) },
			paginator: { size: 100 },
		});
		const split = splitProducts(r.data ?? [], settings.depotId);
		store.upsertCatalog(split.models, [], startedAt);
	}
	await syncInventory(client, settings, store);
	store.setState("catalogSyncedAt", String(startedAt));
	store.setState("catalogSchema", CATALOG_SCHEMA);
	// Descriptions are optional content: a failure here never fails the catalog sync.
	await syncDescriptions(client, store).catch((e) =>
		console.error(
			"[nhanh] descriptions",
			e instanceof NhanhError ? e.code : String(e),
		),
	);
	// Shipping follows the carriers staff use in the CRM; a failure keeps the previous usage.
	if (settings.shipConnection === 2)
		await syncCarrierUsage(client, settings, store).catch((e) =>
			console.error(
				"[nhanh] carrier usage",
				e instanceof NhanhError ? e.code : String(e),
			),
		);
	// "Dự kiến nhận hàng" is optional content: a failure keeps the previous figures.
	await syncDeliveryTimes(client, settings, store).catch((e) =>
		console.error(
			"[nhanh] delivery times",
			e instanceof NhanhError ? e.code : String(e),
		),
	);
	// "Đã bán …" and best sellers are optional content: a failure keeps the previous figures.
	await syncSales(client, settings, store).catch((e) =>
		console.error(
			"[nhanh] sales",
			e instanceof NhanhError ? e.code : String(e),
		),
	);
	// Order tracking catches up on anything a missed webhook left behind; a failure waits for the next run.
	await reconcileOrders(client, settings, store).catch((e) =>
		console.error(
			"[nhanh] orders",
			e instanceof NhanhError ? e.code : String(e),
		),
	);
	store.setState("catalogReview", String(reviewCount));
	return { categories: categories.length, review: reviewCount };
}

const inventoryRow = z.object({
	productId: int.positive().optional(),
	id: int.positive().optional(),
	inventory: z
		.object({
			depots: z
				.array(z.object({ id: int, available: z.coerce.number() }))
				.default([]),
		})
		.optional(),
	depots: z
		.array(z.object({ id: int, available: z.coerce.number() }))
		.optional(),
});
/** Label names by id ("nhãn sản phẩm" created by staff in Nhanh), kept in nhanh_state as JSON. */
export async function syncTags(client: Client, store: NhanhStore) {
	const tags: { id: number; name: string }[] = [];
	let rows = 0;
	for await (const page of client.pages<unknown>("product/tags", {}, 100))
		for (const raw of page) {
			rows++;
			const r = z
				.object({ id: int.positive(), name: z.string() })
				.safeParse(raw);
			if (r.success) tags.push({ id: r.data.id, name: r.data.name.trim() });
		}
	// Rows we cannot read (unexpected shape) must not empty the shelves: keep the previous list then.
	if (rows > 0 && !tags.length) return;
	store.setState("productTags", JSON.stringify(tags));
}

/**
 * Brand names by id ("Thương hiệu" set up by staff in Nhanh, owner 28/10: "lấy từ Nhanh"), kept in nhanh_state.
 * Inactive brands (status 2) are left out, so a product pointing at one shows "ELIMAZ".
 */
export async function syncBrands(client: Client, store: NhanhStore) {
	const brands: { id: number; name: string }[] = [];
	let rows = 0;
	for await (const page of client.pages<unknown>("product/brand", {}, 100))
		for (const raw of page) {
			rows++;
			const r = z
				.object({
					id: int.positive(),
					name: z.string(),
					status: int.optional().nullable(),
				})
				.safeParse(raw);
			if (r.success && r.data.status !== 2 && r.data.name.trim())
				brands.push({ id: r.data.id, name: r.data.name.trim() });
		}
	if (rows > 0 && !brands.length && store.getState("productBrands")) return;
	store.setState("productBrands", JSON.stringify(brands));
}

export function inventoryUpdates(rows: unknown[], depotId: number) {
	const out: { id: number; available: number }[] = [];
	for (const raw of rows) {
		const r = inventoryRow.safeParse(raw);
		if (!r.success) continue;
		const id = r.data.productId ?? r.data.id;
		const depot = (r.data.inventory?.depots ?? r.data.depots ?? []).find(
			(d) => d.id === depotId,
		);
		if (id && depot) out.push({ id, available: depot.available });
	}
	return out;
}

export async function syncInventory(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
) {
	const startedAt = now();
	const last = Number(store.getState("inventorySyncedAt") ?? 0);
	const filters = {
		depotIds: [settings.depotId],
		...(last ? { updatedAtFrom: Math.floor(last / 1000) - 300 } : {}),
	};
	for await (const page of client.pages<unknown>(
		"product/inventory",
		filters,
		100,
	))
		store.setAvailable(inventoryUpdates(page, settings.depotId), startedAt);
	store.setState("inventorySyncedAt", String(startedAt));
}

// product/list has no description; read product/detail (one call per model) for models on sale only,
// refreshed at most once a day or after a productUpdate webhook. Read-only.
export async function syncDescriptions(
	client: Client,
	store: NhanhStore,
	maxAgeMs = 24 * 3600_000,
	limit = 60,
) {
	const { models, variants } = store.readCatalog();
	const onSale = new Set(
		variants
			.filter((v) => v.variant.publication !== "HIDDEN")
			.map((v) => v.modelId),
	);
	let fetched = 0;
	for (const m of models) {
		if (!onSale.has(m.id) || fetched >= limit) continue;
		const prev = store.getState(`desc:${m.id}`);
		const at = prev ? Number(JSON.parse(prev).at ?? 0) : 0;
		if (now() - at < maxAgeMs) continue;
		const r = await client.call<Record<string, unknown>>("product/detail", {
			filters: { id: m.id },
		});
		const d = (r.data ?? {}) as { description?: unknown; content?: unknown };
		const paragraphs = descriptionParagraphs(d.description);
		store.setState(
			`desc:${m.id}`,
			JSON.stringify({
				at: now(),
				paragraphs: paragraphs.length
					? paragraphs
					: descriptionParagraphs(d.content),
			}),
		);
		fetched++;
	}
	return fetched;
}

// order/list (read-only) over the last 30 days → most used shop carrier services, refreshed every 6 hours.
export async function syncCarrierUsage(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
	maxAgeMs = 6 * 3600_000,
	maxOrders = 1000,
) {
	const prev = store.getState("carrierUsage");
	if (prev && now() - Number(JSON.parse(prev).at ?? 0) < maxAgeMs) return;
	const to = Math.floor(now() / 1000);
	const orders: unknown[] = [];
	for await (const page of client.pages<unknown>(
		"order/list",
		{
			createdAtFrom: to - 30 * 86400,
			createdAtTo: to,
			depotIds: [settings.depotId],
		},
		100,
	)) {
		orders.push(...page);
		if (orders.length >= maxOrders) break;
	}
	// No shop-carrier orders in the window: keep what we had rather than forget the CRM's choice.
	const fresh = carrierUsage(orders);
	const usage = fresh.length || !prev ? fresh : (JSON.parse(prev).usage ?? []);
	store.setState("carrierUsage", JSON.stringify({ at: now(), usage }));
}

// Apply stored webhooks in arrival order. Anything that fails is marked with its error and kept for review.
export function processWebhooks(store: NhanhStore, settings: NhanhSettings) {
	const done: string[] = [];
	for (const row of pendingWebhooks(settings.dataDir, 500)) {
		try {
			const body = JSON.parse(row.payload) as { data?: unknown };
			if (row.event === "productAdd" || row.event === "productUpdate") {
				const split = splitProducts([body.data], settings.depotId, false);
				store.upsertCatalog(split.models, split.variants, row.receivedAt);
				// Content may have changed: refetch descriptions on the next sync.
				for (const m of split.models)
					if (store.getState(`desc:${m.id}`))
						store.setState(`desc:${m.id}`, JSON.stringify({ at: 0 }));
			} else if (row.event === "productDelete") {
				store.hideVariants(z.array(int).parse(body.data), row.receivedAt);
			} else if (row.event === "inventoryChange") {
				store.setAvailable(
					inventoryUpdates(
						z.array(z.unknown()).parse(body.data),
						settings.depotId,
					),
					row.receivedAt,
				);
			} else if (row.event === "orderAdd" || row.event === "orderUpdate") {
				saveOrderProjection(store, mapOrderProjection(body.data));
			} else if (row.event === "orderDelete") {
				const deleted = markOrdersDeleted(
					store,
					z.array(int).parse(body.data),
					row.receivedAt,
				);
				if (deleted.length) websiteOrderDeleted(deleted);
			} else if (row.event === "orderPartialReturn") {
				markPartialReturn(store, body.data, row.receivedAt);
			} else if (row.event === "appUninstalled") {
				store.setState("tokenRevoked", String(now()));
			}
			markWebhook(settings.dataDir, row.id);
			done.push(row.id);
		} catch (e) {
			markWebhook(
				settings.dataDir,
				row.id,
				e instanceof Error ? e.message.slice(0, 200) : "ERROR",
			);
			webhookFailed(store, row.event);
		}
	}
	if (done.length) purgeWebhooks(settings.dataDir);
	return done.length;
}

const lastWebhookRun = new Map<string, number>();
// Single-flight background refresh: pages render from the snapshot while a sync runs.
let running: Promise<unknown> | null = null;
/** Delivery times for "Dự kiến nhận hàng": orders created 35–5 days ago (most are delivered by then), daily. */
export async function syncDeliveryTimes(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
	maxAgeMs = 24 * 3600_000,
	maxOrders = 2000,
) {
	const prev = store.getState("deliveryTimes");
	if (prev && now() - Number(JSON.parse(prev).at ?? 0) < maxAgeMs) return;
	const to = Math.floor(now() / 1000) - 5 * 86400;
	const orders: unknown[] = [];
	for await (const page of client.pages<unknown>(
		"order/list",
		{
			createdAtFrom: to - 30 * 86400,
			createdAtTo: to,
			depotIds: [settings.depotId],
		},
		100,
	)) {
		orders.push(...page);
		if (orders.length >= maxOrders) break;
	}
	const times = deliveryTimes(orders);
	// Too few delivered orders this month: keep the previous figures rather than show none, but mark them checked
	// so the next catalog sync does not pull the orders again.
	if (!times.overall && prev) {
		store.setState(
			"deliveryTimes",
			JSON.stringify({ ...JSON.parse(prev), at: now() }),
		);
		return;
	}
	store.setState("deliveryTimes", JSON.stringify({ at: now(), ...times }));
}
/** Units sold in the last 30 days per Nhanh SKU, every channel, daily (read-only order/list). */
export async function syncSales(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
	maxAgeMs = 24 * 3600_000,
	maxOrders = 20000,
) {
	const prev = store.getState("sales30");
	if (prev && now() - Number(JSON.parse(prev).at ?? 0) < maxAgeMs) return;
	const to = Math.floor(now() / 1000);
	const orders: unknown[] = [];
	// order/list spans at most a few weeks per call; walk the month in weekly windows.
	for (let from = to - 30 * 86400; from < to; from += 7 * 86400)
		for await (const page of client.pages<unknown>(
			"order/list",
			{ createdAtFrom: from, createdAtTo: Math.min(to, from + 7 * 86400 - 1) },
			100,
		)) {
			orders.push(...page);
			if (orders.length >= maxOrders) break;
		}
	store.setState(
		"sales30",
		JSON.stringify({
			at: now(),
			byVariant: unitsSold(orders, settings.testOrderNote),
		}),
	);
}
export function refreshInBackground(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
	maxAgeMs = 10 * 60000,
) {
	// Open the inbox only when a webhook arrived since the last run (plus a 1-minute fallback for anything
	// stored by another process), not on every request.
	const lastRun = lastWebhookRun.get(settings.dataDir) ?? 0;
	if (
		webhookReceivedAt(settings.dataDir) >= lastRun ||
		now() - lastRun >= 60_000
	) {
		lastWebhookRun.set(settings.dataDir, now());
		processWebhooks(store, settings);
	}
	const last = Number(store.getState("catalogSyncedAt") ?? 0);
	const current = store.getState("catalogSchema") === CATALOG_SCHEMA;
	if (running || (current && now() - last < maxAgeMs)) return running;
	// The admin warning shows the latest run only: a later successful sync clears it.
	running = syncCatalog(client, settings, store)
		.then(() => syncOutcome(store, ""))
		.catch((e) =>
			syncOutcome(store, e instanceof NhanhError ? e.code : "SYNC_FAILED"),
		)
		.finally(() => {
			running = null;
		});
	return running;
}
