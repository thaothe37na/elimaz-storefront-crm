// Discount campaigns from the CRM (Task 463, M5-51; CRM Task 452). COMMERCE_SOURCE=crm only.
// - Local copy in crm.sqlite (crm_state): webCampaigns (enabled campaigns not yet over, with targets and links),
//   refreshed every 60 s with its ETag. The CRM not answering → the copy keeps serving; campaign times are applied
//   locally, so a campaign still ends on time while the CRM is down.
// - The copy is turned into the website's own campaign shape (campaigns/store.ts `Campaign`) so the one pricing path
//   (campaigns/rules.ts campaignPrograms → engine cheapestProgram) prices cards, cart and the copy-priced quote with
//   the CRM's rule: round(list × (100 − %) / 100), only when 0 < price < list; lowest price wins, tie → smaller id.
//   The CRM quote (webQuote) prices the order itself; both use the same rounding table (web-campaign-rounding.json).
// - Targets are CRM ids; the website lists CRM products as crm-model-<uuid> in category crm-cat-<uuid> (mapping.ts),
//   so targets get the same prefixes.
// - One campaign page (/uu-dai/<slug>-<linkKey>) reads webCampaign (paused and ended included, draft → 404), kept 30 s.
// Nothing here throws to the background caller; reads never call the CRM except campaignByKey.
import type { Campaign, CampaignSnapshot } from "../campaigns/store";
import type { CrmClient, CrmSchemas } from "./client";
import { CRM_CATEGORY_PREFIX, CRM_MODEL_PREFIX } from "./mapping";
import type { CrmStore } from "./store";

type WebCampaign = CrmSchemas["WebCampaignPublic"];

export const CAMPAIGNS_EVERY_MS = 60_000;
export const CAMPAIGN_PAGE_TTL_MS = 30_000;
/** After a failed refresh, wait this long before asking again (reads call tick() on every request). */
export const CAMPAIGNS_RETRY_MS = 15_000;
const PAGE_CACHE_MAX = 200;

/** crm_state keys. */
export const CAMPAIGN_STATE = {
	list: "campaigns",
	etag: "campaignsEtag",
	revision: "campaignsRevision",
	ranAt: "ran:campaigns",
	failedAt: "failed:campaigns",
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK_KEY = /^[0-9a-f]{8}$/;

export class CrmCampaignError extends Error {
	constructor(public reason: string) {
		super(reason);
	}
}

/** A CRM campaign as the website's campaign, or null when it is not one the website can apply safely. */
export function toWebsiteCampaign(c: WebCampaign): Campaign | null {
	if (
		!UUID.test(c.id) ||
		!Number.isInteger(c.percent) ||
		c.percent < 1 ||
		c.percent > 99 ||
		!Number.isSafeInteger(c.revision) ||
		!["all", "products", "categories"].includes(c.scope) ||
		!Array.isArray(c.targetIds) ||
		!c.targetIds.every((id) => UUID.test(id)) ||
		(c.scope === "all") !== (c.targetIds.length === 0) ||
		!(Date.parse(c.startsAt) < Date.parse(c.endsAt)) ||
		typeof c.name !== "string"
	)
		return null;
	const prefix =
		c.scope === "products" ? CRM_MODEL_PREFIX : CRM_CATEGORY_PREFIX;
	const id = c.id.toLowerCase();
	return {
		id,
		revision: c.revision,
		name: c.name,
		scope: c.scope,
		targetIds: c.targetIds.map((t) => prefix + t.toLowerCase()),
		percent: c.percent,
		startsAt: new Date(Date.parse(c.startsAt)).toISOString(),
		endsAt: new Date(Date.parse(c.endsAt)).toISOString(),
		allowCoupon: c.allowCoupon === true,
		clearance: c.clearance === true,
		// The CRM's status: draft and paused by state, the rest by time (applied again locally, campaignPrograms).
		state:
			c.status === "draft"
				? "draft"
				: c.status === "paused"
					? "paused"
					: "enabled",
		createdAt: "",
		updatedAt: "",
		createdBy: "crm",
		updatedBy: "crm",
	};
}

/** The campaign page path the CRM gives (its current slug), as campaign-link.ts builds it. */
export function crmCampaignPath(c: Pick<WebCampaign, "slug" | "linkKey">) {
	return `/uu-dai/${[c.slug, c.linkKey].filter(Boolean).join("-")}`;
}

export type CrmCampaignPage = { campaign: Campaign; path: string };

export function createCrmCampaigns(o: {
	client: Pick<CrmClient, "get">;
	store: CrmStore;
	now?: () => number;
}) {
	const { client, store } = o;
	const now = o.now ?? Date.now;
	let running: Promise<void> | null = null;
	let built: { raw: string; revision: number; value: CampaignSnapshot } | null =
		null;
	const pages = new Map<string, { at: number; page: CrmCampaignPage | null }>();

	async function load() {
		const etag = store.getState(CAMPAIGN_STATE.etag) ?? undefined;
		const r = await client.get<CrmSchemas["WebCampaignList"]>(
			"/api/v1/web/campaigns",
			undefined,
			store.getState(CAMPAIGN_STATE.list) ? etag : undefined,
		);
		if (!r.ok)
			throw new CrmCampaignError(
				r.kind === "final" ? `final:${r.status}:${r.error}` : r.kind,
			);
		if (r.notModified) {
			store.setState(CAMPAIGN_STATE.ranAt, String(now()));
			return;
		}
		if (!r.data || !Array.isArray(r.data.items))
			throw new CrmCampaignError("empty");
		const items = r.data.items.filter((c) => {
			// Only scheduled/active come in this list; anything else is not applied (fail-closed).
			const ok =
				(c.status === "scheduled" || c.status === "active") &&
				toWebsiteCampaign(c) !== null;
			if (!ok)
				console.error("[crm] campaign skipped", String(c?.id).slice(0, 36));
			return ok;
		});
		const raw = JSON.stringify(items);
		const previous = store.getState(CAMPAIGN_STATE.list);
		const revision = Number(store.getState(CAMPAIGN_STATE.revision) ?? 0) || 0;
		if (raw !== previous) {
			// The revision moves first: list cursors signed with the old one are refused (service.ts catalog).
			store.setState(CAMPAIGN_STATE.revision, String(revision + 1));
			store.setState(CAMPAIGN_STATE.list, raw);
			pages.clear();
		}
		if (r.etag) store.setState(CAMPAIGN_STATE.etag, r.etag);
		store.setState(CAMPAIGN_STATE.ranAt, String(now()));
	}

	/** Ask the CRM now (one at a time); failures are logged, the copy stays. */
	function refresh(): Promise<void> {
		running ??= load()
			.catch((e) => {
				store.setState(CAMPAIGN_STATE.failedAt, String(now()));
				console.error(
					"[crm] campaigns",
					e instanceof CrmCampaignError ? e.reason : "error",
				);
			})
			.finally(() => {
				running = null;
			});
		return running;
	}

	/** Refresh when the last good or unchanged answer is 60 s old and the last failure 15 s old (the source's 15 s
	 * timer and reads call this). */
	function tick(): Promise<void> {
		const ran = Number(store.getState(CAMPAIGN_STATE.ranAt) ?? 0) || 0;
		const failed = Number(store.getState(CAMPAIGN_STATE.failedAt) ?? 0) || 0;
		if (now() - ran < CAMPAIGNS_EVERY_MS || now() - failed < CAMPAIGNS_RETRY_MS)
			return Promise.resolve();
		return refresh();
	}

	function stored(): WebCampaign[] {
		const raw = store.getState(CAMPAIGN_STATE.list);
		if (!raw) return [];
		try {
			const items = JSON.parse(raw);
			return Array.isArray(items) ? items : [];
		} catch {
			return [];
		}
	}

	/** The copy as the website's campaign snapshot (empty before the first answer: no campaign price is invented). */
	function snapshot(): CampaignSnapshot {
		const raw = store.getState(CAMPAIGN_STATE.list) ?? "";
		const revision = Number(store.getState(CAMPAIGN_STATE.revision) ?? 0) || 0;
		if (built && built.raw === raw && built.revision === revision)
			return built.value;
		const value: CampaignSnapshot = {
			revision,
			campaigns: stored().flatMap((c) => {
				const w = toWebsiteCampaign(c);
				return w ? [w] : [];
			}),
		};
		built = { raw, revision, value };
		return value;
	}

	/**
	 * One campaign page by its link key: the CRM's answer (paused and ended included; draft or unknown → null), kept
	 * 30 s. The CRM not answering → the copy (running or scheduled campaigns); not there either → CrmCampaignError.
	 */
	async function byKey(linkKey: string): Promise<CrmCampaignPage | null> {
		const key = linkKey.toLowerCase();
		if (!LINK_KEY.test(key)) return null;
		const hit = pages.get(key);
		if (hit && now() - hit.at < CAMPAIGN_PAGE_TTL_MS) return hit.page;
		const r = await client.get<WebCampaign>(
			`/api/v1/web/campaigns/${encodeURIComponent(key)}`,
		);
		let page: CrmCampaignPage | null;
		if (r.ok && r.data) {
			const c = toWebsiteCampaign(r.data);
			page =
				c && c.state !== "draft"
					? { campaign: c, path: crmCampaignPath(r.data) }
					: null;
		} else if (!r.ok && r.kind === "final" && r.status === 404) page = null;
		else {
			const copy = stored().find((c) => c.linkKey === key);
			const c = copy && toWebsiteCampaign(copy);
			if (!copy || !c)
				throw new CrmCampaignError(r.ok ? "empty" : `campaign page ${r.kind}`);
			return { campaign: c, path: crmCampaignPath(copy) };
		}
		if (pages.size >= PAGE_CACHE_MAX) pages.clear();
		pages.set(key, { at: now(), page });
		return page;
	}

	/** A campaign by id: the copy, else a page read in the last 30 s (paused or ended campaign pages). */
	function byId(id: string): Campaign | undefined {
		const found = snapshot().campaigns.find((c) => c.id === id);
		if (found) return found;
		for (const { at, page } of pages.values())
			if (page?.campaign.id === id && now() - at < CAMPAIGN_PAGE_TTL_MS)
				return page.campaign;
		return undefined;
	}

	return { refresh, tick, snapshot, byKey, byId };
}
export type CrmCampaigns = ReturnType<typeof createCrmCampaigns>;
