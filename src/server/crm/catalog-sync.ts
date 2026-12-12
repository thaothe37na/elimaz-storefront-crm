// Keeps the local CRM catalogue copy (store.ts) current (Task 211, M5-28):
// - empty copy → the whole catalogue page by page (≤ 200), written in one transaction;
// - every 15 s → webCatalogChanges(since = until − 90 s) → webCatalogProducts?ids= (≤ 100 per call) → overwrite;
//   ids the CRM no longer returns leave the copy; hasMore → ask again; hasMore with until stuck → reload everything;
// - taxonomy every 5 min and locations every day (both with ETag), units sold over 30 days every 10 min;
// - CRM not answering → the copy keeps serving; after 10 minutes without a good catalogue sync, staff get one
//   Telegram message (again only after a recovery) [WB14].
// Nothing here throws to the caller: tick() records failures and returns.
import { notifyStaff } from "../notify/telegram";
import type { CrmClient, CrmResult, CrmSchemas } from "./client";
import type { CrmStore, CrmWebProduct } from "./store";

export const SYNC_EVERY = {
	changes: 15_000,
	taxonomy: 5 * 60_000,
	sold: 10 * 60_000,
	locations: 24 * 3600_000,
} as const;
export const DOWN_ALERT_AFTER_MS = 10 * 60_000;
/**
 * How far back each round asks again. It must outlast the CRM's own 60 s cache of a product: a product fetched while
 * that cache still held an older copy would otherwise never be asked for again (the next round starts after its change)
 * and the website would keep the old stock or price until the product changes once more. 60 s + 30 s of margin for
 * pages read slowly and clock skew.
 */
const OVERLAP_MS = 90_000;
const PAGE = 200;
const IDS_PER_CALL = 100;
const CHANGES_LIMIT = 1000;
const MAX_ROUNDS = 50;

export type CatalogSyncOptions = {
	client: CrmClient;
	store: CrmStore;
	now?: () => number;
	notify?: (text: string) => unknown;
};

export class CrmSyncError extends Error {
	constructor(public reason: string) {
		super(reason);
	}
}

/** Store keys (crm_state). */
export const STATE = {
	syncedAt: "catalogSyncedAt",
	since: "changesSince",
	lastGood: "catalogLastGoodAt",
	alerted: "downAlertedAt",
	taxonomy: "taxonomy",
	taxonomyEtag: "taxonomyEtag",
	sold: "sold30",
	locations: "locations",
	locationsEtag: "locationsEtag",
	ran: (job: string) => `ran:${job}`,
} as const;

// Never the response body or a header: a reason the logs and the alert can carry safely.
function failure(r: Exclude<CrmResult<unknown>, { ok: true }>) {
	if (r.kind === "unreachable") return `unreachable:${r.cause}`;
	if (r.kind === "retry") return `retry:${r.error}`;
	return `final:${r.status}:${r.error}`;
}
async function must<T>(p: Promise<CrmResult<T>>) {
	const r = await p;
	if (!r.ok) throw new CrmSyncError(failure(r));
	return r;
}

export function createCatalogSync(o: CatalogSyncOptions) {
	const { client, store } = o;
	const now = o.now ?? Date.now;
	const notify = o.notify ?? ((text: string) => notifyStaff(text));
	let running: Promise<void> | null = null;

	async function fullLoad() {
		const startedAt = now();
		const items: CrmWebProduct[] = [];
		let cursor: string | undefined;
		for (let page = 0; page < 10_000; page++) {
			const query: Record<string, string> = { limit: String(PAGE) };
			if (cursor) query.cursor = cursor;
			const r = await must(
				client.get<CrmSchemas["WebProductPage"]>(
					"/api/v1/web/catalog/products",
					query,
				),
			);
			if (!r.data) throw new CrmSyncError("empty_page");
			items.push(...r.data.items);
			cursor = r.data.nextCursor;
			if (!cursor) break;
		}
		store.replaceAll(items, {
			[STATE.syncedAt]: String(now()),
			// Our clock, not the CRM's: OVERLAP_MS earlier covers the CRM's cache and changes made while the pages were read.
			[STATE.since]: new Date(startedAt - OVERLAP_MS).toISOString(),
		});
	}

	async function fetchByIds(ids: string[]) {
		const found: CrmWebProduct[] = [];
		for (let i = 0; i < ids.length; i += IDS_PER_CALL) {
			const chunk = ids.slice(i, i + IDS_PER_CALL);
			const r = await must(
				client.get<CrmSchemas["WebProductPage"]>(
					"/api/v1/web/catalog/products",
					{ ids: chunk.join(",") },
				),
			);
			found.push(...(r.data?.items ?? []));
		}
		return found;
	}

	async function pollChanges() {
		const stored = store.getState(STATE.since);
		if (!stored) return fullLoad();
		let since: string = stored;
		let previousUntil: string | undefined;
		for (let round = 0; round < MAX_ROUNDS; round++) {
			const r: CrmResult<CrmSchemas["WebCatalogChanges"]> = await must(
				client.get<CrmSchemas["WebCatalogChanges"]>(
					"/api/v1/web/catalog/changes",
					{ since, limit: String(CHANGES_LIMIT) },
				),
			);
			const feed = r.ok ? r.data : undefined;
			const until: number = feed ? Date.parse(feed.until) : Number.NaN;
			if (!feed || !Number.isFinite(until))
				throw new CrmSyncError("bad_changes");
			// More than a page of changes inside the overlap window: the feed cannot move on, read everything.
			if (feed.hasMore && previousUntil === feed.until) return fullLoad();
			const ids = [...new Set(feed.productIds)];
			const found = await fetchByIds(ids);
			const returned = new Set(found.map((p) => p.id));
			const next: string = new Date(until - OVERLAP_MS).toISOString();
			store.apply(
				found.filter((p) => ids.includes(p.id)),
				ids.filter((id) => !returned.has(id)),
				{ [STATE.since]: next, [STATE.syncedAt]: String(now()) },
			);
			if (!feed.hasMore) return;
			previousUntil = feed.until;
			since = next;
		}
		return fullLoad();
	}

	async function withEtag<T>(path: string, valueKey: string, etagKey: string) {
		const etag = store.getState(etagKey) ?? undefined;
		const r = await must(
			client.get<T>(
				path,
				undefined,
				store.getState(valueKey) ? etag : undefined,
			),
		);
		if (r.notModified) return;
		if (r.data === undefined) throw new CrmSyncError("empty");
		store.setData(valueKey, JSON.stringify(r.data));
		store.setState(etagKey, r.etag ?? "");
	}
	const refreshTaxonomy = () =>
		withEtag<CrmSchemas["WebTaxonomy"]>(
			"/api/v1/web/catalog/taxonomy",
			STATE.taxonomy,
			STATE.taxonomyEtag,
		);
	const refreshLocations = () =>
		withEtag<CrmSchemas["WebLocations"]>(
			"/api/v1/web/locations",
			STATE.locations,
			STATE.locationsEtag,
		);
	async function refreshSold() {
		const r = await must(
			client.get<CrmSchemas["WebSold30"]>("/api/v1/web/catalog/sold-30d"),
		);
		const sold = JSON.stringify(r.data?.items ?? []);
		if (store.getState(STATE.sold) !== sold) store.setData(STATE.sold, sold);
	}

	const due = (job: keyof typeof SYNC_EVERY) => {
		const last = Number(store.getState(STATE.ran(job)) ?? 0);
		return now() - last >= SYNC_EVERY[job];
	};
	const ran = (job: string) => store.setState(STATE.ran(job), String(now()));

	async function job(name: keyof typeof SYNC_EVERY, fn: () => Promise<void>) {
		if (!due(name)) return true;
		ran(name);
		try {
			await fn();
			return true;
		} catch (e) {
			console.warn(
				"[crm] sync",
				name,
				e instanceof CrmSyncError ? e.reason : "error",
			);
			return false;
		}
	}

	async function catalogue() {
		if (!store.getState(STATE.syncedAt)) {
			// First copy (or a failed one): retried on every tick until it succeeds.
			ran("changes");
			try {
				await fullLoad();
				return true;
			} catch (e) {
				console.warn(
					"[crm] sync full",
					e instanceof CrmSyncError ? e.reason : "error",
				);
				return false;
			}
		}
		return job("changes", pollChanges);
	}

	async function watchHealth(ok: boolean | undefined) {
		if (ok === undefined) return; // nothing was due
		if (ok) {
			store.setState(STATE.lastGood, String(now()));
			store.setState(STATE.alerted, "");
			return;
		}
		const lastGood = Number(
			store.getState(STATE.lastGood) ?? store.getState(STATE.syncedAt) ?? 0,
		);
		if (!lastGood) {
			// Never synced: count from the first failure.
			store.setState(STATE.lastGood, String(now()));
			return;
		}
		if (store.getState(STATE.alerted)) return;
		if (now() - lastGood < DOWN_ALERT_AFTER_MS) return;
		store.setState(STATE.alerted, String(now()));
		const minutes = Math.round((now() - lastGood) / 60_000);
		try {
			await notify(
				`⚠️ Website chưa lấy được danh mục từ CRM ${minutes} phút. Website vẫn bán theo bản sao lần cuối; giá, còn/hết mới trên CRM chưa lên web. Kiểm CRM và khóa dịch vụ của website.`,
			);
		} catch {
			/* best effort */
		}
	}

	async function runTick() {
		// Taxonomy first: the catalogue copy is mapped against it.
		await job("taxonomy", refreshTaxonomy);
		await job("sold", refreshSold);
		await job("locations", refreshLocations);
		const wasDue = !store.getState(STATE.syncedAt) || due("changes");
		const ok = await catalogue();
		await watchHealth(wasDue ? ok : undefined);
	}

	return {
		/** Runs the jobs that are due; one run at a time. */
		tick(): Promise<void> {
			running ??= runTick().finally(() => {
				running = null;
			});
			return running;
		},
		fullLoad,
		pollChanges,
		refreshTaxonomy,
		refreshSold,
		refreshLocations,
	};
}
export type CatalogSync = ReturnType<typeof createCatalogSync>;
