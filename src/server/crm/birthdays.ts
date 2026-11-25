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
};

const errText = (e: unknown) =>
	(e instanceof Error ? e.message : String(e)).slice(0, 80);
/** "+84912345678" → "0912345678" (the senders and the gift text use the local form). */
const localPhone = (p: string) => p.replace(/^\+84(?=\d{9}$)/, "0");

/**
 * Sends the CRM's gifts (outbox): each wanted channel once (sent, off or failed is remembered per code, so a crash
 * or a lost "given" never sends twice), then marks the code given at the CRM when at least one channel reached the
 * customer. A gift no channel reached stays in the CRM's "Cần nhắn" list for staff.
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
	};
	const push = await pushBirthdays(client, store);
	run.failed.push(...push.refused);
	const res = await client.get<CrmSchemas["WebBirthdayOutbox"]>(
		"/api/v1/web/birthdays/outbox",
		// The CRM lists the oldest gifts not given yet; ones no channel reached stay there, so read the most it allows.
		{ limit: "500" },
	);
	if (!res.ok || !Array.isArray(res.data?.items)) {
		run.failed.push(
			`OUTBOX ${res.ok ? "empty" : res.kind === "unreachable" ? res.cause : res.error}`,
		);
		return run;
	}
	for (const item of res.data.items) {
		const code = String(item.code ?? "").toUpperCase();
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
			continue;
		}
		if (to <= deps.now) continue;
		run.due++;
		const key = GIFT_PREFIX + code;
		let state: GiftState;
		try {
			state = JSON.parse(store.kv(key) ?? "null") ?? {
				amount: item.amount,
				minOrder: item.minOrder,
				validTo: to,
				zalo: null,
				mail: null,
				given: false,
			};
		} catch {
			state = {
				amount: item.amount,
				minOrder: item.minOrder,
				validTo: to,
				zalo: null,
				mail: null,
				given: false,
			};
		}
		const save = () => store.setKv(key, JSON.stringify(state));
		save();
		const phone = localPhone(item.phone);
		const gift = {
			name: item.fullName,
			phone,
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
			// Marked before sending: a crash or a second run never sends twice (the gift then waits in "Cần nhắn").
			state[channel] = "sending";
			save();
			try {
				await sender(gift);
				state[channel] = "sent";
				run.sent[channel]++;
			} catch (e) {
				state[channel] = `failed:${errText(e)}`;
				run.failed.push(`${channel.toUpperCase()} ${code} ${errText(e)}`);
			}
			save();
		}
		if (state.given || (state.zalo !== "sent" && state.mail !== "sent"))
			continue;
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
}
