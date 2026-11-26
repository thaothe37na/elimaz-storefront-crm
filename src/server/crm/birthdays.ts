// Birthday gifts with the CRM (Task 213 as changed by Task 450/468, QĐ40). In crm mode the website no longer picks
// customers or makes codes: it sends the birthday form (webRegisterBirthday) and the "stop" link (webBirthdayStop),
// reads the gifts the CRM made (webBirthdayOutbox), sends them by Zalo/email as before, then tells the CRM
// (webMarkCouponGiven). The CRM's own birthday run is off by default so the two never both give. Writes the CRM did
// not answer wait in birthday.sqlite (kv) and go again on the next run. Phones and names never reach a log.
import { createHash } from "node:crypto";
import { vnDay } from "../birthday/rules";
import type { Senders } from "../birthday/send";
import type { BirthdayStore } from "../birthday/store";
import type { CrmClient, CrmSchemas } from "./client";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const REG_PREFIX = "crm-reg:";
export const STOP_PREFIX = "crm-stop:";
export const GIFT_PREFIX = "crm-gift:";
const STOP_TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

export type CrmRegistration = {
	phone: string;
	name: string;
	day: number;
	month: number;
	zalo: boolean;
	mail: boolean;
	email: string | null;
};

/** A birthday saved on the website while the CRM is the source: queued, then sent (first registration wins). */
export function queueRegistration(store: BirthdayStore, r: CrmRegistration) {
	store.setKv(REG_PREFIX + r.phone, JSON.stringify(r));
}

/** At most this many stop codes wait for the CRM (the stop link needs no sign-in: the queue must not grow forever). */
export const STOP_QUEUE_MAX = 500;
export function queueStop(store: BirthdayStore, token: string) {
	if (!STOP_TOKEN.test(token)) return false;
	if (
		!store.kv(STOP_PREFIX + token) &&
		store.kvPrefix(STOP_PREFIX).length >= STOP_QUEUE_MAX
	)
		return false;
	store.setKv(STOP_PREFIX + token, "1");
	return true;
}
/** The CRM's business refusals of a registration (bad phone, bad day or email): dropping it is right. Any other 4xx
 * (wrong or revoked key, missing permission, path not there yet) says nothing about the customer: keep and resend. */
const REGISTER_REFUSALS = new Set(["invalid_phone", "invalid_input"]);

export type PushResult = { sent: number; refused: string[]; waiting: number };

/** Sends queued registrations and stops. Refused for good → dropped (CRM code kept); no answer → kept for later. */
export async function pushBirthdays(
	client: CrmClient,
	store: BirthdayStore,
): Promise<PushResult> {
	const out: PushResult = { sent: 0, refused: [], waiting: 0 };
	for (const { key, value } of store.kvPrefix(REG_PREFIX)) {
		let r: CrmRegistration;
		try {
			r = JSON.parse(value) as CrmRegistration;
		} catch {
			store.setKv(key, null);
			continue;
		}
		const body: CrmSchemas["WebBirthdayRequest"] = {
			phone: r.phone,
			fullName: (r.name || "Khách website").slice(0, 200),
			day: r.day,
			month: r.month,
			zalo: r.zalo,
			mail: r.mail && !!r.email,
			...(r.mail && r.email ? { email: r.email } : {}),
		};
		const res = await client.post<CrmSchemas["WebBirthdayResult"]>(
			"/api/v1/web/birthdays",
			body,
			// One key per phone: a resend after a lost answer gets the CRM's stored answer.
			{ idempotencyKey: sha(`birthday:${r.phone}`) },
		);
		if (res.ok) {
			store.setKv(key, null);
			out.sent++;
		} else if (res.kind === "final" && REGISTER_REFUSALS.has(res.error)) {
			store.setKv(key, null);
			out.refused.push(`REGISTER ${res.error}`);
		} else {
			out.waiting++;
			if (res.kind === "final") out.refused.push(`REGISTER ${res.error}`);
		}
	}
	for (const { key } of store.kvPrefix(STOP_PREFIX)) {
		const token = key.slice(STOP_PREFIX.length);
		const res = await client.post<CrmSchemas["WebBirthdayStopResult"]>(
			"/api/v1/web/birthdays/stop",
			{ token },
			{ idempotencyKey: sha(`stop:${token}`) },
		);
		// 404 not_found: not a CRM stop code (nothing to stop there). Other 4xx: keep, the customer asked to stop.
		if (res.ok || (res.kind === "final" && res.error === "not_found")) {
			store.setKv(key, null);
			if (res.ok) out.sent++;
		} else {
			out.waiting++;
			if (res.kind === "final") out.refused.push(`STOP ${res.error}`);
		}
	}
	return out;
}

/**
 * The "Hủy nhận quà sinh nhật" link. CRM stop codes go to the CRM (no answer → queued, the shopper still sees
 * "stopped"); a code from a gift the website sent before the switch is the website's own (404 at the CRM).
 */
export async function stopWithCrm(
	client: CrmClient,
	store: BirthdayStore,
	token: string,
	now: number,
): Promise<boolean> {
	if (!STOP_TOKEN.test(token)) return false;
	const local = /^[A-Za-z0-9_-]{20,40}$/.test(token) && store.stop(token, now);
	const res = await client.post<CrmSchemas["WebBirthdayStopResult"]>(
		"/api/v1/web/birthdays/stop",
		{ token },
		{ idempotencyKey: sha(`stop:${token}`) },
	);
	if (res.ok) return true;
	if (res.kind === "final" && res.error === "not_found") return local;
	return queueStop(store, token) || local;
}

type GiftState = {
	amount: number;
	minOrder: number;
	/** ms: the code no longer works from this moment (CRM validTo). */
	validTo: number;
	zalo: string | null;
	mail: string | null;
	given: boolean;
	/** Failed rounds the CRM has counted (webBirthdayGiftFailed answered). */
	failures?: number;
	/** A failed round not yet counted by the CRM: resent with the same key until it answers. */
	failPending?: boolean;
};

/** What the voucher box may show for a CRM birthday code before the buyer's phone is known (sent by this website). */
export function giftHint(store: BirthdayStore, code: string, now: number) {
	const raw = store.kv(GIFT_PREFIX + code.trim().toUpperCase());
	if (!raw) return undefined;
	try {
		const g = JSON.parse(raw) as GiftState;
		return now < g.validTo
			? { amount: g.amount, minOrder: g.minOrder }
			: undefined;
	} catch {
		return undefined;
	}
}

export type CrmGiftRun = {
	due: number;
	given: number;
	sent: { zalo: number; mail: number };
	failed: string[];
	/** Gifts no channel reached, reported to the CRM (webBirthdayGiftFailed) in this run. */
	reportedFailed?: number;
};

/** Outbox page size, pages read per run, and gifts tried per run (the run holds the 10-minute "gifts" lock). */
export const OUTBOX_PAGE = 200;
export const OUTBOX_MAX_PAGES = 10;
export const GIFTS_PER_RUN = 500;

const errText = (e: unknown) =>
	(e instanceof Error ? e.message : String(e)).slice(0, 80);
/** "+84912345678" → "0912345678" (the senders and the gift text use the local form). */
const localPhone = (p: string) => p.replace(/^\+84(?=\d{9}$)/, "0");

/** "Not sent yet" for a channel that failed or had no sender: a new round (after a counted failure) tries again. */
const retryable = (v: string | null) =>
	v !== null && (v === "off" || v.startsWith("failed:"));

/**
 * Sends the CRM's gifts (outbox, read page by page with its cursor): each wanted channel once per round (sent, off or
 * failed is remembered per code, so a crash or a lost "given" never sends twice), then marks the code given at the
 * CRM when at least one channel reached the customer. A gift no channel reached is reported once per round
 * (webBirthdayGiftFailed, one key per code and round): the CRM takes it out of the outbox for a while, so it never
 * holds back newer gifts, and brings it back for another round (or, after its last round, leaves it to staff in
 * "Cần nhắn"). A send cut off half way ("sending") is neither resent, marked given nor reported.
 */
export async function sendCrmGifts(deps: {
	client: CrmClient;
	store: BirthdayStore;
	senders: Senders;
	origin: string;
	now: number;
}): Promise<CrmGiftRun> {
	const { client, store, senders, origin } = deps;
	const run: CrmGiftRun = {
		due: 0,
		given: 0,
		sent: { zalo: 0, mail: 0 },
		failed: [],
		reportedFailed: 0,
	};
	const push = await pushBirthdays(client, store);
	run.failed.push(...push.refused);
	const seen = new Set<string>();
	let tried = 0;
	let cursor: string | undefined;
	for (let page = 0; ; page++) {
		if (page >= OUTBOX_MAX_PAGES) {
			// The rest waits for the next run (the CRM keeps them; given and reported gifts have left the list).
			run.failed.push("OUTBOX more next run");
			break;
		}
		const res = await client.get<CrmSchemas["WebBirthdayOutbox"]>(
			"/api/v1/web/birthdays/outbox",
			{ limit: String(OUTBOX_PAGE), ...(cursor ? { cursor } : {}) },
		);
		if (!res.ok || !Array.isArray(res.data?.items)) {
			run.failed.push(
				`OUTBOX ${res.ok ? "empty" : res.kind === "unreachable" ? res.cause : res.error}`,
			);
			break;
		}
		let full = false;
		for (const item of res.data.items) {
			if (tried >= GIFTS_PER_RUN) {
				full = true;
				break;
			}
			const code = String(item.code ?? "").toUpperCase();
			if (seen.has(code)) continue;
			seen.add(code);
			if (await giftOne(item, code)) tried++;
		}
		if (full) {
			run.failed.push("OUTBOX more next run");
			break;
		}
		const next = res.data.nextCursor;
		if (!next || next === cursor || !res.data.items.length) break;
		cursor = next;
	}
	// Old hints go once their code has lapsed.
	for (const { key, value } of store.kvPrefix(GIFT_PREFIX)) {
		try {
			if ((JSON.parse(value) as GiftState).validTo <= deps.now - 86_400_000)
				store.setKv(key, null);
		} catch {
			store.setKv(key, null);
		}
	}
	return run;

	/** One outbox gift; true when a message was tried (counts toward GIFTS_PER_RUN). */
	async function giftOne(
		item: CrmSchemas["WebBirthdayOutboxItem"],
		code: string,
	): Promise<boolean> {
		const from = Date.parse(item.validFrom);
		const to = Date.parse(item.validTo);
		if (
			!/^[A-Z0-9-]{3,32}$/.test(code) ||
			!Number.isFinite(from) ||
			!Number.isFinite(to) ||
			!Number.isSafeInteger(item.amount) ||
			!Number.isSafeInteger(item.minOrder)
		) {
			run.failed.push("OUTBOX bad item");
			return false;
		}
		if (to <= deps.now) return false;
		run.due++;
		const key = GIFT_PREFIX + code;
		const fresh = (): GiftState => ({
			amount: item.amount,
			minOrder: item.minOrder,
			validTo: to,
			zalo: null,
			mail: null,
			given: false,
		});
		let state: GiftState;
		try {
			state = JSON.parse(store.kv(key) ?? "null") ?? fresh();
		} catch {
			state = fresh();
		}
		const save = () => store.setKv(key, JSON.stringify(state));
		save();
		if (state.failPending) {
			// The last round's report got no answer: same key again (the CRM counts it once).
			const report = await reportFailed(state);
			// Counted just now → the CRM takes the gift out until retryAt. A stored answer (counted before, the
			// answer lost) with the gift listed again → it is back for its next round: go on.
			if (!report || report.answer.given || !report.replayed) return false;
		}
		let attempted = false;
		for (const channel of ["zalo", "mail"] as const) {
			if (state[channel] !== null) continue;
			const wanted = channel === "zalo" ? item.zalo : item.mail && !!item.email;
			if (!wanted) continue;
			const sender = senders[channel];
			if (!sender) {
				state[channel] = "off";
				save();
				continue;
			}
			attempted = true;
			// Marked before sending: a crash or a second run never sends twice (the gift then waits in "Cần nhắn").
			state[channel] = "sending";
			save();
			try {
				await sender(giftOf(item, code, from, to));
				state[channel] = "sent";
				run.sent[channel]++;
			} catch (e) {
				state[channel] = `failed:${errText(e)}`;
				run.failed.push(`${channel.toUpperCase()} ${code} ${errText(e)}`);
			}
			save();
		}
		const reached = state.zalo === "sent" || state.mail === "sent";
		// Cut off half way and nothing else reached the customer: may have arrived, so neither given nor reported.
		if (!reached && (state.zalo === "sending" || state.mail === "sending"))
			return attempted;
		if (!reached) {
			// No channel reached the customer this round: tell the CRM (the gift then leaves the outbox for a while).
			state.failPending = true;
			save();
			await reportFailed(state);
			return attempted;
		}
		if (state.given) return attempted;
		const given = await client.post<CrmSchemas["WebCouponGiven"]>(
			`/api/v1/web/coupons/${encodeURIComponent(code)}/given`,
			{},
			{ idempotencyKey: sha(`given:${code}`) },
		);
		if (given.ok) {
			state.given = true;
			save();
			run.given++;
		} else
			run.failed.push(
				`GIVEN ${code} ${given.kind === "unreachable" ? given.cause : given.error}`,
			);
		return attempted;

		/** webBirthdayGiftFailed for the pending round; on an answer the round is closed and its channels reset. */
		async function reportFailed(s: GiftState) {
			const round = (s.failures ?? 0) + 1;
			const res = await client.post<CrmSchemas["WebBirthdayGiftFailure"]>(
				`/api/v1/web/birthdays/gifts/${encodeURIComponent(code)}/failed`,
				{},
				{ idempotencyKey: sha(`gift-failed:${code}:${round}`) },
			);
			if (!res.ok) {
				run.failed.push(
					`GIFT_FAILED ${code} ${res.kind === "unreachable" ? res.cause : res.error}`,
				);
				// Not a birthday gift at the CRM (anymore): nothing to report.
				if (res.kind === "final" && res.error === "not_found") {
					s.failPending = false;
					save();
				}
				return undefined;
			}
			const answer = res.data ?? { code, failures: round, given: false };
			s.failPending = false;
			// The CRM's count wins (the next round's key follows it).
			s.failures = Number.isSafeInteger(answer.failures)
				? Math.max(answer.failures, round)
				: round;
			if (answer.given) s.given = true;
			// The next round (when the CRM brings the gift back) tries the channels that did not reach the customer.
			else
				for (const channel of ["zalo", "mail"] as const)
					if (retryable(s[channel])) s[channel] = null;
			save();
			run.reportedFailed = (run.reportedFailed ?? 0) + 1;
			return { answer, replayed: res.replayed };
		}
	}

	function giftOf(
		item: CrmSchemas["WebBirthdayOutboxItem"],
		code: string,
		from: number,
		to: number,
	) {
		return {
			name: item.fullName,
			phone: localPhone(item.phone),
			email: item.email ?? null,
			code,
			amount: item.amount,
			minOrder: item.minOrder,
			validFrom: vnDay(from),
			// validTo is 0:00 Vietnam time after the last day the code works.
			validTo: vnDay(to - 1),
			link: `${origin}/?qua=${encodeURIComponent(code)}`,
			stopLink: `${origin}/huy-nhan-tin?qua=${encodeURIComponent(item.stopToken)}`,
		};
	}
}
