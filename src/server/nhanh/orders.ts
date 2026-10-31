import { z } from "zod";
import { websiteOrderDeleted } from "./alerts";
import { type createNhanhClient, NhanhError } from "./client";
import type { NhanhSettings } from "./config";
import { mapOrderProjection } from "./mapping";
import type { NhanhStore } from "./store";

/**
 * Tracking of the orders this website created, as Nhanh reports them (read-only). Kept in nhanh_state:
 * "order:<appOrderId>" → projection, "orderRef:<Nhanh order id>" → appOrderId. Fed by the order webhooks and, every
 * few minutes, by order/list + order/deleted, so a webhook Nhanh gave up on (3 tries) never freezes a status.
 */
export const WEBSITE_ORDER_PREFIX = "ELIMAZ-";
export type OrderProjection = ReturnType<typeof mapOrderProjection> & {
	/** Staff recorded a partial return in Nhanh (orderPartialReturn). */
	partialReturnAt?: number;
	/** Staff deleted the order in Nhanh: shown as under review, never guessed as cancelled or delivered. */
	deletedAt?: number;
};
type Client = ReturnType<typeof createNhanhClient>;
const int = z.coerce.number().int();
const orderKey = (appOrderId: string) => `order:${appOrderId}`;
const refKey = (sourceOrderId: number) => `orderRef:${sourceOrderId}`;

export function readOrderProjection(
	store: NhanhStore,
	appOrderId: string,
): OrderProjection | null {
	const raw = store.getState(orderKey(appOrderId));
	return raw ? (JSON.parse(raw) as OrderProjection) : null;
}

/**
 * Applies one Nhanh order (webhook or order/list row). Only this website's orders; the newest update wins; another
 * Nhanh order carrying the same appOrderId (a return or exchange) never replaces the original; deletion is final.
 */
export function saveOrderProjection(
	store: NhanhStore,
	o: ReturnType<typeof mapOrderProjection>,
) {
	if (!o.appOrderId?.startsWith(WEBSITE_ORDER_PREFIX)) return false;
	const prev = readOrderProjection(store, o.appOrderId);
	if (prev) {
		if (prev.sourceOrderId !== o.sourceOrderId || prev.deletedAt) return false;
		if ((o.sourceUpdatedAt ?? 0) < (prev.sourceUpdatedAt ?? 0)) return false;
	}
	const next: OrderProjection = {
		...o,
		...(prev?.partialReturnAt ? { partialReturnAt: prev.partialReturnAt } : {}),
	};
	store.setState(orderKey(o.appOrderId), JSON.stringify(next));
	store.setState(refKey(o.sourceOrderId), o.appOrderId);
	return true;
}

// Projections saved before the "orderRef:" index existed are found by a one-off scan.
function appOrderIdOf(store: NhanhStore, sourceOrderId: number) {
	const indexed = store.getState(refKey(sourceOrderId));
	if (indexed) return indexed;
	for (const [, value] of store.stateEntries("order:")) {
		const p = JSON.parse(value) as OrderProjection;
		if (p.sourceOrderId === sourceOrderId && p.appOrderId) return p.appOrderId;
	}
	return null;
}

/** The Nhanh ids among these that are website orders this site tracks and has not yet marked deleted. */
export function trackedOrderIds(store: NhanhStore, sourceOrderIds: number[]) {
	return sourceOrderIds.filter((id) => {
		const appOrderId = appOrderIdOf(store, id);
		const prev = appOrderId ? readOrderProjection(store, appOrderId) : null;
		return !!prev && !prev.deletedAt;
	});
}

/** orderDelete / order/deleted: the website orders among these Nhanh ids, newly marked (for the staff alert). */
export function markOrdersDeleted(
	store: NhanhStore,
	sourceOrderIds: number[],
	at = Date.now(),
) {
	const marked: string[] = [];
	for (const id of sourceOrderIds) {
		const appOrderId = appOrderIdOf(store, id);
		const prev = appOrderId ? readOrderProjection(store, appOrderId) : null;
		if (!appOrderId || !prev || prev.deletedAt) continue;
		store.setState(
			orderKey(appOrderId),
			JSON.stringify({
				...prev,
				status: "ProcessingReview",
				deletedAt: at,
			} satisfies OrderProjection),
		);
		marked.push(appOrderId);
	}
	return marked;
}

const partialReturnSchema = z.object({
	originalOrder: z.object({
		id: int.positive(),
		channel: z
			.object({ appOrderId: z.string().optional().nullable() })
			.partial()
			.optional()
			.nullable(),
	}),
});
/** The website order an orderPartialReturn event is about, or null (another channel's order). */
export function partialReturnOrderId(data: unknown) {
	const r = partialReturnSchema.safeParse(data);
	const id = r.success ? r.data.originalOrder.channel?.appOrderId : null;
	return id?.startsWith(WEBSITE_ORDER_PREFIX) ? id : null;
}
export function markPartialReturn(
	store: NhanhStore,
	data: unknown,
	at = Date.now(),
) {
	const appOrderId = partialReturnOrderId(data);
	const prev = appOrderId ? readOrderProjection(store, appOrderId) : null;
	if (!appOrderId || !prev || prev.partialReturnAt) return false;
	store.setState(
		orderKey(appOrderId),
		JSON.stringify({ ...prev, partialReturnAt: at } satisfies OrderProjection),
	);
	return true;
}

/**
 * Every `maxAgeMs`, reads what changed in Nhanh since the last run (order/list by updatedAt, order/deleted by
 * deletion time; first run: the last 30 days, the API allows 31) and applies it like the webhooks would.
 */
export async function reconcileOrders(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
	now = Date.now(),
	maxAgeMs = 10 * 60000,
) {
	const last = Number(store.getState("ordersReconciledAt") ?? 0);
	if (now - last < maxAgeMs) return { updated: 0, deleted: [] as string[] };
	const to = Math.floor(now / 1000),
		from = Math.max(to - 30 * 86400, last ? Math.floor(last / 1000) - 300 : 0);
	let updated = 0;
	for await (const page of client.pages<unknown>("order/list", {
		updatedAtFrom: from,
		updatedAtTo: to,
		depotIds: [settings.depotId],
	}))
		for (const raw of page) {
			try {
				if (saveOrderProjection(store, mapOrderProjection(raw))) updated++;
			} catch {
				/* a row we cannot read is left to the next run or a webhook */
			}
		}
	// The deleted-orders log needs a permission the app may lack (ERR_403 on 28/10/2026). Deletions then come from
	// the orderDelete webhook only, and the log is tried again once a day.
	const ids: number[] = [];
	const blockedAt = Number(store.getState("orderDeletedBlockedAt") ?? 0);
	if (now - blockedAt >= 86400000)
		try {
			for await (const page of client.pages<unknown>("order/deleted", {
				createdAtFrom: from,
				createdAtTo: to,
			}))
				for (const raw of page) {
					const r = z.object({ id: int.positive() }).safeParse(raw);
					if (r.success) ids.push(r.data.id);
				}
		} catch (e) {
			if (!(e instanceof NhanhError && e.code === "ERR_403")) throw e;
			store.setState("orderDeletedBlockedAt", String(now));
		}
	const deleted = markOrdersDeleted(store, ids, now);
	if (deleted.length) websiteOrderDeleted(deleted);
	store.setState("ordersReconciledAt", String(now));
	return { updated, deleted };
}
