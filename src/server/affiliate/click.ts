// One shopper arriving through a CTV link (/r/CODE?to=… or any page with ?ref=CODE). Always answers 302, never a page.
// The CRM decides whether the code counts; here: record the click (800 ms), keep the cookie, and when the CRM is
// down queue the click locally (crm.sqlite, same clickId, dropped after 24 h) and still set the cookie.
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
	CLICK_TIMEOUT_MS,
	type ClickBody,
	affiliateClient,
	webAffiliateConfig,
	webAffiliateRecordClick,
} from "../crm/affiliate";
import type { CrmClient } from "../crm/client";
import { type CrmStore, createCrmStore } from "../crm/store";
import { clientKey } from "../security/client-ip";
import { createRateLimiter } from "../security/rate-limit";
import {
	CODE_PATTERN,
	REF_COOKIE,
	SID_COOKIE,
	affiliateSecret,
	cookieValue,
	readRef,
	refFresh,
	safeTo,
	sessionKeyHash,
	setCookie,
	signRef,
} from "./cookie";

const DAY = 86_400;
const QUEUE_MAX_AGE_MS = 86_400_000;
const DEFAULT_WINDOW_DAYS = 30;
// Clicks per shopper IP (Cloudflare's address): a real shopper opens a link a few times, a script trying codes (a
// cookie only comes back for a live code) or flooding the CRM with clicks meets the limit. Above it: the redirect
// only, no click, no cookie.
const clickLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

const redirect = (to: string, cookies: string[] = []) => {
	const headers = new Headers({
		Location: to,
		"Cache-Control": "no-store",
		"Referrer-Policy": "no-referrer",
	});
	for (const c of cookies) headers.append("Set-Cookie", c);
	return new Response(null, { status: 302, headers });
};

export const clickStore = (): CrmStore =>
	createCrmStore(resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data"));

/** Send queued clicks again (same clickId = same Idempotency-Key: the CRM keeps one click). */
export async function flushClicks(
	client: CrmClient,
	store: CrmStore,
	now = Date.now(),
) {
	for (const row of store.clickDue(now, QUEUE_MAX_AGE_MS)) {
		const r = await webAffiliateRecordClick(client, row.body as ClickBody);
		// Taken, or refused for good (4xx): done. Busy or no answer: later, doubling to 10 minutes.
		if (r.ok || r.kind === "final") store.clickDone(row.clickId);
		else
			store.clickRetryAt(
				row.clickId,
				now + Math.min(30_000 * 2 ** row.attempts, 600_000),
			);
	}
}

export async function handleReferral(
	request: Request,
	rawCode: string,
	rawTo: string | null,
): Promise<Response> {
	const to = safeTo(rawTo);
	const secret = affiliateSecret();
	if (!secret) return redirect(to);
	if (!CODE_PATTERN.test(rawCode)) return redirect("/");
	if (!clickLimiter.take(clientKey(request.headers))) return redirect(to);
	const code = rawCode.toUpperCase();
	const client = affiliateClient(CLICK_TIMEOUT_MS);
	if (!client) return redirect(to);
	const config = await webAffiliateConfig(client);
	if (config && !config.enabled) return redirect(to);
	const windowDays = config?.windowDays || DEFAULT_WINDOW_DAYS;
	const firstClick = config?.model === "first_click";

	const secure =
		new URL(process.env.APP_ORIGIN ?? request.url).protocol === "https:";
	const header = request.headers.get("cookie");
	const cookies: string[] = [];
	let sid = cookieValue(header, SID_COOKIE);
	if (!sid || !/^[0-9a-f-]{36}$/.test(sid)) {
		sid = randomUUID();
		cookies.push(setCookie(SID_COOKIE, sid, 365 * DAY, secure));
	}
	const old = readRef(cookieValue(header, REF_COOKIE), secret);
	const keepOld = firstClick && !!old && refFresh(old, windowDays);

	const body: ClickBody = {
		clickId: randomUUID(),
		code,
		landingPath: to.slice(0, 512),
		sessionKeyHash: sessionKeyHash(secret, sid),
		occurredAt: new Date().toISOString(),
		...(request.headers.get("user-agent")
			? { userAgent: request.headers.get("user-agent")!.slice(0, 256) }
			: {}),
	};
	const r = await webAffiliateRecordClick(client, body);
	let keep = true;
	if (r.ok) keep = r.data?.valid === true;
	else if (r.kind === "final") keep = false;
	else {
		try {
			clickStore().clickPut(body.clickId, body);
		} catch {
			// The queue is a convenience: the shopper still gets the cookie.
		}
		void flushLater(client);
	}
	if (keep && !keepOld) {
		const days = (r.ok && r.data?.windowDays) || windowDays;
		cookies.push(
			setCookie(
				REF_COOKIE,
				signRef({ c: code, k: body.clickId, t: Date.now() }, secret),
				days * DAY,
				secure,
			),
		);
	}
	return redirect(to, cookies);
}

let flushTimer: ReturnType<typeof setTimeout> | undefined;
/** Try the queue once, 35 s after the first queued click (the row waits 30 s). */
function flushLater(client: CrmClient) {
	if (flushTimer) return;
	flushTimer = setTimeout(() => {
		flushTimer = undefined;
		void flushClicks(client, clickStore()).catch(() => {});
	}, 35_000);
	flushTimer.unref?.();
}
