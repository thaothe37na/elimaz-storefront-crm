// Website settings from the CRM (CRM plan WS-4: Website → Cài đặt): hotline, email, support hours, social links and the
// licence shown in the footer and on the policy pages. COMMERCE_SOURCE=crm only. One local copy of webSite in crm.sqlite
// (crm_state), refreshed every 60 s with its ETag like the banners and looks (content.ts); the CRM not answering → the
// copy keeps serving; nothing before the first answer (the site uses its SITE_* env values).
// Shop details only, no customer data. Nothing here throws; failures are logged without the values.
import type { CrmClient, CrmSchemas } from "./client";
import { CONTENT_EVERY_MS, CONTENT_RETRY_MS } from "./content";
import type { CrmStore } from "./store";

export type CrmSiteInfo = CrmSchemas["WebSiteInfo"];

export const SITE_STATE = {
	info: "content:site",
	etag: "content:site:etag",
	ranAt: "ran:content:site",
	failedAt: "failed:content:site",
} as const;

export function createCrmSiteInfo(o: {
	client: Pick<CrmClient, "get">;
	store: CrmStore;
	now?: () => number;
}) {
	const { client, store } = o;
	const now = o.now ?? Date.now;
	let running: Promise<void> | null = null;
	let built: { raw: string; value: CrmSiteInfo | null } | null = null;

	async function load() {
		const r = await client.get<CrmSiteInfo>(
			"/api/v1/web/site",
			undefined,
			store.getState(SITE_STATE.info)
				? (store.getState(SITE_STATE.etag) ?? undefined)
				: undefined,
		);
		if (!r.ok)
			throw new Error(
				r.kind === "final" ? `final:${r.status}:${r.error}` : r.kind,
			);
		if (!r.notModified) {
			if (typeof r.data?.household !== "boolean")
				throw new Error("bad_response");
			store.setState(SITE_STATE.info, JSON.stringify(r.data));
			store.setState(SITE_STATE.etag, r.etag ?? "");
		}
		store.setState(SITE_STATE.ranAt, String(now()));
	}

	/** Ask the CRM now (one at a time). */
	function refresh(): Promise<void> {
		running ??= load()
			.catch((e) => {
				store.setState(SITE_STATE.failedAt, String(now()));
				console.error(
					"[crm] site settings",
					e instanceof Error ? e.message : "error",
				);
			})
			.finally(() => {
				running = null;
			});
		return running;
	}

	/** Refresh when the last answer is 60 s old and the last failure 15 s old. */
	function tick(): Promise<void> {
		const ran = Number(store.getState(SITE_STATE.ranAt) ?? 0) || 0;
		const failed = Number(store.getState(SITE_STATE.failedAt) ?? 0) || 0;
		return now() - ran >= CONTENT_EVERY_MS && now() - failed >= CONTENT_RETRY_MS
			? refresh()
			: Promise.resolve();
	}

	/** The copy; null before the first answer. */
	function info(): CrmSiteInfo | null {
		const raw = store.getState(SITE_STATE.info);
		if (!raw) return null;
		if (built?.raw !== raw) {
			let value: CrmSiteInfo | null = null;
			try {
				value = JSON.parse(raw);
			} catch {
				/* Unreadable copy: as if the CRM had not answered. */
			}
			built = { raw, value };
		}
		return built.value;
	}

	return { refresh, tick, info };
}
export type CrmSite = ReturnType<typeof createCrmSiteInfo>;
