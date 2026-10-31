import { z } from "zod";
import { lowerVi } from "../../features/text";
import { syncOutcome, webhookFailed, websiteOrderDeleted } from "./alerts";
import { createNhanhClient, NhanhError } from "./client";
import type { NhanhSettings } from "./config";
import {
	carrierUsage,
	deliveryTimes,
	mapOrderProjection,
	mapProduct,
	productText,
	type SourceVariant,
	unitsSold,
} from "./mapping";
import {
	markOrdersDeleted,
	markPartialReturn,
	partialReturnOrderId,
	reconcileOrders,
	saveOrderProjection,
	trackedOrderIds,
} from "./orders";
import {
	CATALOG_SCHEMA,
	type CategoryRow,
	modelFields,
	readCategory,
	type VariantFields,
	variantFields,
} from "./product-record";
import { attributeOrder, productBrands, sales30 } from "./state";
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
		// Webhook payloads carry category as an object instead of categoryId.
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
	})
	.passthrough();

// parentId: -2 = parent (model), -1/empty = standalone product (model and its own only variant), > 0 = child SKU.
export function splitProducts(
	rows: unknown[],
	depotId: number,
	/** product/list rows describe the product completely; webhook payloads may omit fields (kept as stored). */
	fullRows = true,
) {
	const models: ModelRow[] = [];
	const variants: {
		modelId: number;
		variant: SourceVariant & VariantFields;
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
			...modelFields(p, fullRows),
		};
		if (parentId === -2) {
			models.push(model);
			continue;
		}
		try {
			// Staff may fill a field (e.g. "Xuất xứ") on the parent or only on its colour/size SKUs, which can arrive
			// on another page: each SKU keeps its own and the catalog read picks the parent's, else a SKU's.
			const variant = {
				...mapProduct(raw, depotId),
				...variantFields(p, fullRows),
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
	const categories: CategoryRow[] = [];
	for await (const page of client.pages<unknown>(
		"product/category",
		// Every category, active or paused: one without products yet is shown as "Sắp ra mắt".
		{},
		100,
	))
		for (const raw of page) {
			const c = readCategory(raw);
			if (c) categories.push(c);
		}
	store.replaceCategories(categories);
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
	if (rows > 0 && !brands.length && store.getState(productBrands.key)) return;
	productBrands.set(store, brands);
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

/** 2: "Mô tả ngắn" and "Bài viết chi tiết" both show (29/10); 1 (unset) showed the article only without a description. */
const DESCRIPTION_VERSION = 2;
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
		const stored = prev ? JSON.parse(prev) : {};
		// Text read under an older rule (version) is read again once, whatever its age.
		const at = stored.v === DESCRIPTION_VERSION ? Number(stored.at ?? 0) : 0;
		if (now() - at < maxAgeMs) continue;
		const r = await client.call<Record<string, unknown>>("product/detail", {
			filters: { id: m.id },
		});
		const d = (r.data ?? {}) as {
			description?: unknown;
			content?: unknown;
			attributes?: unknown;
		};
		const paragraphs = productText(d.description, d.content);
		const orders = z
			.array(z.object({ name: z.string(), order: int }))
			.catch([])
			.parse(d.attributes)
			.filter((a) => a.order > 0 && a.name.trim());
		if (orders.length)
			attributeOrder.set(store, {
				...attributeOrder.get(store),
				...Object.fromEntries(orders.map((a) => [lowerVi(a.name), a.order])),
			});
		store.setState(
			`desc:${m.id}`,
			JSON.stringify({ v: DESCRIPTION_VERSION, at: now(), paragraphs }),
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

// Webhooks are signals, never data: the verify token is a static shared secret, so a body could be forged by anyone
// who learns it (a 1.000 ₫ price, a fake "delivered", a fake uninstall). Each event only names the products or
// orders that changed; the site reads them back from Nhanh and applies what Nhanh answers. Events wait a few
// seconds so a burst about the same products becomes one read, and API reads per minute are capped.
export const WEBHOOK_SETTLE_MS = 3000;
const WEBHOOK_CALLS_PER_MINUTE = 20;
// A read that keeps failing (Nhanh down, rate limited) is retried on later runs, then given up and kept for review.
const WEBHOOK_GIVE_UP_MS = 6 * 3600_000;
// Nhanh answers these for a token that no longer works (app removed, token replaced or for another business).
const TOKEN_GONE: ReadonlySet<string> = new Set([
	"ERR_INVALID_ACCESS_TOKEN",
	"ERR_INVALID_BUSINESS_ID",
]);
const ids = z.array(int.positive());
const idOf = z
	.object({
		id: int.positive().optional(),
		productId: int.positive().optional(),
	})
	.transform((r) => r.productId ?? r.id);
const orderRow = z.object({
	info: z.object({
		id: int.positive(),
		returnFromId: int.optional().nullable(),
		originalOrderId: int.optional().nullable(),
		idReturn: int.optional().nullable(),
	}),
	channel: z
		.object({ appOrderId: z.string().optional().nullable() })
		.partial()
		.optional()
		.nullable(),
});

type Signal = {
	products: number[];
	deleted: number[];
	stock: number[];
	orders: number[];
	deletedOrders: number[];
	partialReturn?: { returnId: number; originalId: number; appOrderId: string };
	uninstall?: boolean;
};
/** What a stored event asks the site to read back. Throws when the event cannot be read (kept for review). */
function webhookSignal(
	event: string,
	data: unknown,
	store: NhanhStore,
): Signal {
	const s: Signal = {
		products: [],
		deleted: [],
		stock: [],
		orders: [],
		deletedOrders: [],
	};
	if (event === "productAdd" || event === "productUpdate")
		s.products.push(z.object({ id: int.positive() }).parse(data).id);
	else if (event === "productDelete") s.deleted.push(...ids.parse(data));
	else if (event === "inventoryChange")
		for (const item of z.array(z.unknown()).parse(data)) {
			const id = idOf.safeParse(item);
			if (id.success && id.data) s.stock.push(id.data);
		}
	else if (event === "orderAdd" || event === "orderUpdate")
		s.orders.push(orderRow.parse(data).info.id);
	// Nhanh sends deletions for every channel's orders: only this site's orders are worth a read.
	else if (event === "orderDelete")
		s.deletedOrders.push(...trackedOrderIds(store, ids.parse(data)));
	else if (event === "orderPartialReturn") {
		const appOrderId = partialReturnOrderId(data);
		const r = z
			.object({
				info: z.object({ id: int.positive() }),
				originalOrder: z.object({ id: int.positive() }),
			})
			.parse(data);
		if (!appOrderId) throw new NhanhError("INVALID_SOURCE_ORDER");
		s.partialReturn = {
			returnId: r.info.id,
			originalId: r.originalOrder.id,
			appOrderId,
		};
	} else if (event === "appUninstalled") s.uninstall = true;
	return s;
}
const productIdsOf = (s: Signal) => [...s.products, ...s.deleted, ...s.stock];
const orderIdsOf = (s: Signal) => [
	...s.orders,
	...s.deletedOrders,
	...(s.partialReturn
		? [s.partialReturn.returnId, s.partialReturn.originalId]
		: []),
];
const callsFor = (products: Set<number>, orders: Set<number>, token: boolean) =>
	Math.ceil(products.size / 100) +
	Math.ceil(orders.size / 100) +
	(token ? 1 : 0);
function backoffFor(e: unknown) {
	const until =
		e instanceof NhanhError && e.code === "RATE_LIMITED"
			? Number((e.detail as { unlockedAt?: number } | undefined)?.unlockedAt)
			: 0;
	return Number.isFinite(until) && until > now() ? until : now() + 30_000;
}
const failCode = (e: unknown) =>
	e instanceof NhanhError ? e.code : "REFETCH_FAILED";

/**
 * Applies stored webhooks that have settled (older than `settleMs`): reads the named products (product/list by id,
 * which carries price, variants and stock) and orders (order/list by id) from Nhanh and applies those answers. A
 * product or order named as deleted is hidden or marked only when Nhanh no longer returns it; an uninstall revokes
 * the token only when Nhanh refuses it. When a read fails nothing changes and the events wait for a later run.
 */
export async function processWebhooks(
	client: Client,
	store: NhanhStore,
	settings: NhanhSettings,
	options: { settleMs?: number; maxCalls?: number } = {},
) {
	const settleMs = options.settleMs ?? WEBHOOK_SETTLE_MS;
	const maxCalls = Math.max(1, options.maxCalls ?? WEBHOOK_CALLS_PER_MINUTE);
	const startedAt = now();
	const pending = pendingWebhooks(settings.dataDir, 500);
	const ready = pending.filter((r) => r.receivedAt <= startedAt - settleMs);
	const result = {
		applied: 0,
		waiting: pending.length - ready.length,
		calls: 0,
		backoffUntil: 0,
	};
	const fail = (row: { id: string; event: string }, error: string) => {
		markWebhook(settings.dataDir, row.id, error);
		webhookFailed(store, row.event);
	};
	// Coalesce: one set of product ids and one of order ids for every event taken in this run.
	const batch: {
		row: (typeof ready)[number];
		signal: Signal;
		data: unknown;
	}[] = [];
	const productIds = new Set<number>(),
		orderIds = new Set<number>();
	let checkToken = false;
	for (const row of ready) {
		let signal: Signal, data: unknown;
		try {
			data = (JSON.parse(row.payload) as { data?: unknown }).data;
			signal = webhookSignal(row.event, data, store);
		} catch (e) {
			fail(row, e instanceof Error ? e.message.slice(0, 200) : "ERROR");
			continue;
		}
		const p = new Set([...productIds, ...productIdsOf(signal)]);
		const o = new Set([...orderIds, ...orderIdsOf(signal)]);
		const token: boolean = checkToken || !!signal.uninstall;
		if (batch.length && callsFor(p, o, token) > maxCalls) {
			result.waiting++;
			continue;
		}
		for (const id of p) productIds.add(id);
		for (const id of o) orderIds.add(id);
		checkToken = token;
		batch.push({ row, signal, data });
	}
	if (!batch.length) return result;

	const failed = new Set<"products" | "orders" | "token">();
	const onFail = (part: "products" | "orders" | "token", e: unknown) => {
		failed.add(part);
		result.backoffUntil = Math.max(result.backoffUntil, backoffFor(e));
		console.error("[nhanh-webhook]", part, failCode(e));
	};
	const call = <T>(path: Parameters<Client["call"]>[0], body: unknown) => {
		result.calls++;
		return client.call<T>(path, body);
	};

	// Products: price, name, variants and stock all come from product/list, never from the event body.
	const returned = new Set<number>();
	if (productIds.size)
		try {
			const list = [...productIds];
			const rows: unknown[] = [];
			for (let i = 0; i < list.length; i += 100) {
				const r = await call<unknown[]>("product/list", {
					filters: { ids: list.slice(i, i + 100) },
					paginator: { size: 100 },
				});
				rows.push(...(r.data ?? []));
			}
			const split = splitProducts(rows, settings.depotId);
			// A colour/size SKU whose model the site has never seen: read the model too, as the catalog sync does.
			const batchModels = new Set(split.models.map((m) => m.id));
			const parents = [
				...new Set(
					split.variants
						.map((v) => v.modelId)
						.filter((id) => !batchModels.has(id)),
				),
			];
			const known = store.knownModels(parents);
			const missing = parents.filter((id) => !known.has(id));
			for (let i = 0; i < missing.length; i += 100) {
				const r = await call<unknown[]>("product/list", {
					filters: { ids: missing.slice(i, i + 100) },
					paginator: { size: 100 },
				});
				split.models.push(
					...splitProducts(r.data ?? [], settings.depotId).models,
				);
			}
			store.upsertCatalog(split.models, split.variants, startedAt);
			// Stock also for SKUs held for review (their price or depot could not be read).
			store.setAvailable(inventoryUpdates(rows, settings.depotId), startedAt);
			for (const raw of rows) {
				const r = rawProduct.safeParse(raw);
				if (r.success) returned.add(r.data.id);
			}
			// Content may have changed: refetch descriptions on the next sync.
			const edited = new Set(batch.flatMap((b) => b.signal.products));
			for (const m of split.models)
				if (edited.has(m.id) && store.getState(`desc:${m.id}`))
					store.setState(`desc:${m.id}`, JSON.stringify({ at: 0 }));
			// Deleted in Nhanh: only what Nhanh no longer returns is hidden.
			const gone = batch
				.flatMap((b) => b.signal.deleted)
				.filter((id) => !returned.has(id));
			if (gone.length) store.hideVariants(gone, startedAt);
		} catch (e) {
			onFail("products", e);
		}

	// Orders: status, carrier and tracking link come from order/list (ids bypass its 31-day window).
	const orders = new Map<number, z.infer<typeof orderRow>>();
	if (orderIds.size)
		try {
			const list = [...orderIds];
			for (let i = 0; i < list.length; i += 100) {
				const r = await call<unknown[]>("order/list", {
					filters: { ids: list.slice(i, i + 100) },
					paginator: { size: 100 },
				});
				for (const raw of r.data ?? []) {
					const o = orderRow.safeParse(raw);
					if (!o.success) continue;
					orders.set(o.data.info.id, o.data);
					try {
						saveOrderProjection(store, mapOrderProjection(raw));
					} catch {
						/* a row we cannot read is left to the next order reconcile */
					}
				}
			}
			const gone = batch
				.flatMap((b) => b.signal.deletedOrders)
				.filter((id) => !orders.has(id));
			const deleted = markOrdersDeleted(store, gone, startedAt);
			if (deleted.length) websiteOrderDeleted(deleted);
		} catch (e) {
			onFail("orders", e);
		}

	// Uninstall: a token Nhanh still accepts means the event was not Nhanh's; the shop stays connected.
	let tokenGone = false;
	if (checkToken)
		try {
			await call("app/checkaccesstoken", { secretKey: settings.secretKey });
		} catch (e) {
			if (e instanceof NhanhError && TOKEN_GONE.has(e.code)) tokenGone = true;
			else onFail("token", e);
		}

	const done: string[] = [];
	for (const { row, signal, data } of batch) {
		const needs = [
			...(productIdsOf(signal).length ? (["products"] as const) : []),
			...(orderIdsOf(signal).length ? (["orders"] as const) : []),
			...(signal.uninstall ? (["token"] as const) : []),
		];
		if (needs.some((n) => failed.has(n))) {
			if (row.receivedAt < startedAt - WEBHOOK_GIVE_UP_MS)
				fail(row, "REFETCH_FAILED");
			else result.waiting++;
			continue;
		}
		let error: string | undefined;
		if (signal.partialReturn) {
			const { returnId, originalId, appOrderId } = signal.partialReturn;
			const original = orders.get(originalId),
				ret = orders.get(returnId);
			const linked =
				!!original &&
				!!ret &&
				original.channel?.appOrderId === appOrderId &&
				(ret.info.returnFromId === originalId ||
					ret.info.originalOrderId === originalId ||
					original.info.idReturn === returnId);
			if (linked) markPartialReturn(store, data, row.receivedAt);
			else error = "NOT_CONFIRMED";
		}
		if (signal.uninstall) {
			if (tokenGone) store.setState("tokenRevoked", String(now()));
			else error = "NOT_CONFIRMED";
		}
		if (error) {
			console.error("[nhanh-webhook]", row.event, error);
			fail(row, error);
			continue;
		}
		markWebhook(settings.dataDir, row.id);
		done.push(row.id);
	}
	if (done.length) purgeWebhooks(settings.dataDir);
	result.applied = done.length;
	return result;
}

// Background webhook runs, one at a time per data dir, within the per-minute read budget and any Nhanh lock.
const webhookRuns = new Map<
	string,
	{
		lastRun: number;
		waiting: boolean;
		backoffUntil: number;
		calls: number[];
		running: Promise<unknown> | null;
	}
>();
function processWebhooksInBackground(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
) {
	let run = webhookRuns.get(settings.dataDir);
	if (!run) {
		run = {
			lastRun: 0,
			waiting: false,
			backoffUntil: 0,
			calls: [],
			running: null,
		};
		webhookRuns.set(settings.dataDir, run);
	}
	const t = now();
	// Open the inbox only when a webhook arrived since the last run, events are still settling, or (for anything
	// stored by another process) a minute has passed; not on every request.
	if (
		run.running ||
		t < run.backoffUntil ||
		t - run.lastRun < 1000 ||
		!(
			webhookReceivedAt(settings.dataDir) >= run.lastRun ||
			run.waiting ||
			t - run.lastRun >= 60_000
		)
	)
		return run.running;
	run.calls = run.calls.filter((at) => at > t - 60_000);
	const budget = WEBHOOK_CALLS_PER_MINUTE - run.calls.length;
	if (budget <= 0) return null;
	const current = run;
	current.lastRun = t;
	current.running = processWebhooks(client, store, settings, {
		maxCalls: budget,
	})
		.then((r) => {
			current.waiting = r.waiting > 0;
			current.backoffUntil = r.backoffUntil;
			for (let i = 0; i < r.calls; i++) current.calls.push(t);
		})
		.catch((e) =>
			console.error(
				"[nhanh-webhook]",
				e instanceof NhanhError ? e.code : "WEBHOOK_RUN_FAILED",
			),
		)
		.finally(() => {
			current.running = null;
		});
	return current.running;
}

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
	if (now() - sales30.get(store).at < maxAgeMs) return;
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
	sales30.set(store, {
		at: now(),
		byVariant: unitsSold(orders, settings.testOrderNote),
	});
}
export function refreshInBackground(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
	maxAgeMs = 10 * 60000,
) {
	void processWebhooksInBackground(client, settings, store);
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
