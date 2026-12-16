// Affiliate (CTV) calls to the CRM, /api/v1/web/affiliate/* (CRM contract, operationId web*Affiliate*). The website only
// records clicks, keeps the cookie and passes referralRef on an order; who is credited is the CRM's decision.
// Portal calls carry X-Web-Account-Id = the verified customer id, set here on the server, never from the browser.
import {
	type CrmClient,
	type CrmResult,
	type CrmSchemas,
	createCrmClient,
} from "./client";
import { crmSettings } from "./settings";

export type AffiliateConfig = CrmSchemas["WebAffiliateConfig"];
export type AffiliateMe = CrmSchemas["WebAffiliateMe"];
export const CLICK_TIMEOUT_MS = 800;
const CACHE_MS = 60_000;

/** The CRM client for affiliate calls (server only). The programme needs the CRM, not the shop's catalogue source:
 * CRM_API_URL and CRM_SERVICE_KEY are checked as for COMMERCE_SOURCE=crm; null when they are missing or wrong. */
export function affiliateClient(timeoutMs?: number): CrmClient | null {
	const s = crmSettings({ ...process.env, COMMERCE_SOURCE: "crm" }).crm;
	return s
		? createCrmClient({
				baseUrl: s.apiUrl,
				serviceKey: s.serviceKey,
				...(timeoutMs ? { timeoutMs } : {}),
			})
		: null;
}

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(
	key: string,
	load: () => Promise<T>,
	now = Date.now(),
) {
	const hit = cache.get(key);
	if (hit && now - hit.at < CACHE_MS) return hit.value as T;
	const value = await load();
	// A failed read (null) is remembered too, so a CRM that is down is not asked on every click.
	cache.set(key, { at: now, value });
	if (cache.size > 2000) cache.clear();
	return value;
}
export const forgetAffiliateCache = () => cache.clear();

/** Programme settings, 60 s in memory; null when the CRM did not answer. */
export const webAffiliateConfig = (client: CrmClient) =>
	cached("config", async () => {
		const r = await client.get<AffiliateConfig>("/api/v1/web/affiliate/config");
		return r.ok && r.data ? r.data : null;
	});

/** Is this code a live CTV code (code only, no name)? 60 s per code; null when the CRM did not answer. */
export const webAffiliateResolveCode = (client: CrmClient, code: string) =>
	cached(`code:${code.toUpperCase()}`, async () => {
		const r = await client.get<CrmSchemas["WebAffiliateCode"]>(
			`/api/v1/web/affiliate/codes/${encodeURIComponent(code)}`,
		);
		return r.ok && r.data ? r.data : null;
	});

export type ClickBody = CrmSchemas["WebAffiliateClickRequest"];
export const webAffiliateRecordClick = (client: CrmClient, body: ClickBody) =>
	client.post<CrmSchemas["WebAffiliateClickResult"]>(
		"/api/v1/web/affiliate/clicks",
		body,
		{ idempotencyKey: body.clickId },
	);

const P = "/api/v1/web/affiliate";
/** Portal calls for one verified account. */
export function affiliatePortal(client: CrmClient, accountId: string) {
	const headers = { "X-Web-Account-Id": accountId };
	const get = <T>(path: string, query?: Record<string, string>) =>
		client.get<T>(`${P}${path}`, query, undefined, headers);
	const post = <T>(path: string, body: unknown, key: string) =>
		client.post<T>(`${P}${path}`, body, { idempotencyKey: key, headers });
	return {
		me: () => get<AffiliateMe>("/me"),
		payouts: () => get<CrmSchemas["WebAffiliatePayoutList"]>("/me/payouts"),
		orders: () =>
			get<CrmSchemas["WebAffiliateOrderList"]>("/me/orders", { limit: "50" }),
		links: () => get<CrmSchemas["WebAffiliateLinkList"]>("/me/links"),
		stats: (from: Date, to: Date) =>
			get<CrmSchemas["WebAffiliateStats"]>("/me/stats", {
				from: from.toISOString(),
				to: to.toISOString(),
			}),
		apply: (key: string, body: CrmSchemas["WebAffiliateApplyRequest"]) =>
			post<AffiliateMe>("/applications", body, key),
		acceptTerms: (key: string, termsId: string) =>
			post<AffiliateMe>("/me/terms-acceptances", { termsId }, key),
		createLink: (key: string, body: CrmSchemas["WebCreateLinkRequest"]) =>
			post<CrmSchemas["WebAffiliateLink"]>("/me/links", body, key),
		archiveLink: (key: string, id: string) =>
			post<undefined>(`/me/links/${encodeURIComponent(id)}/archive`, {}, key),
		putPayoutProfile: (key: string, body: CrmSchemas["PayoutProfileInput"]) =>
			client.put<CrmSchemas["MaskedPayoutProfile"]>(
				`${P}/me/payout-profile`,
				body,
				{
					idempotencyKey: key,
					headers,
				},
			),
	};
}
/** Terms are the same for everyone: no account header. */
export const webAffiliateCurrentTerms = (client: CrmClient) =>
	client.get<CrmSchemas["AffiliateTerms"]>(`${P}/terms/current`);
export type { CrmResult };

/** The answer's data when the CRM said yes (never 304: no ETag is sent here), else null. */
export const dataOf = <T>(r: CrmResult<T> | null): T | null =>
	r?.ok ? (r.data ?? null) : null;
