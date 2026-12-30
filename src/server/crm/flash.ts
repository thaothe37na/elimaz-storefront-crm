// Flash sale through the CRM (COMMERCE_SOURCE=crm and FLASH_SALE_ENABLED, Task 217, M5-34). The CRM decides
// everything: which sales run, their prices and slots (webFlashCurrent), whether a click gets a slot (webFlashBuy),
// and whether the held slot becomes an order (webFlashComplete). The website only shows the state, keeps one
// Idempotency-Key per shopper and item, and sends the same key again (X-Attempt rising) when the CRM is busy or the
// answer was lost (QĐ21, ADR-41). A flash buy is never queued on the website (FS11): no answer → the shopper is told
// to try again. Phone numbers and IPs go to the CRM in the body only and are never logged.
import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { CrmClient, CrmSchemas } from "./client";
import type { CrmFailure } from "./errors";
import { CRM_MODEL_PREFIX, CRM_VARIANT_PREFIX } from "./mapping";
import type { CrmStore, FlashRecord } from "./store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PRICE = 1_000_000_000;

/** One item of a sale as the browser gets it: website variant/product ids, no CRM-only field. */
export type FlashItem = {
	id: string;
	variantId: string;
	productId: string;
	salePrice: number;
	regularPrice: number;
	quantity: number;
	remaining: number;
	soldOut: boolean;
	perCustomerLimit: number;
	holdMinutes: number;
};
export type FlashSale = {
	id: string;
	name: string;
	startsAt: string;
	endsAt: string;
	status: "scheduled" | "open";
	items: FlashItem[];
};
/** flash/state: `paused` when the CRM does not answer (the rest of the shop works as usual) [FS11]. */
export type FlashState =
	| { paused: false; serverTime: string; sales: FlashSale[] }
	| { paused: true; serverTime: string };

const int = (n: unknown, min: number, max: number) =>
	typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
const time = (s: unknown) =>
	typeof s === "string" && !Number.isNaN(Date.parse(s));

/**
 * The CRM's answer → what the shop shows. An item that does not make sense (flash price not below the regular price,
 * slots out of range, ids not uuids) or whose variant is not in the website's copy of the catalogue is left out
 * rather than guessed; a sale left with no item is not shown.
 */
export function mapFlashState(
	raw: CrmSchemas["WebFlashCurrent"] | undefined,
	known: (webVariantId: string) => boolean,
): FlashState | null {
	if (!raw || !time(raw.serverTime) || !Array.isArray(raw.sales)) return null;
	const sales: FlashSale[] = [];
	let dropped = 0;
	for (const s of raw.sales) {
		if (
			!s ||
			!UUID.test(s.id ?? "") ||
			typeof s.name !== "string" ||
			!time(s.startsAt) ||
			!time(s.endsAt) ||
			Date.parse(s.endsAt) <= Date.parse(s.startsAt) ||
			(s.status !== "scheduled" && s.status !== "open") ||
			!Array.isArray(s.items)
		) {
			dropped++;
			continue;
		}
		const items: FlashItem[] = [];
		for (const it of s.items) {
			const ok =
				it &&
				UUID.test(it.id ?? "") &&
				UUID.test(it.variantId ?? "") &&
				UUID.test(it.productId ?? "") &&
				int(it.regularPrice, 1, MAX_PRICE) &&
				int(it.salePrice, 1, it.regularPrice - 1) &&
				int(it.quantity, 1, 1_000_000) &&
				int(it.remaining, 0, it.quantity) &&
				int(it.perCustomerLimit, 1, 10) &&
				int(it.holdMinutes, 1, 120);
			const variantId = ok ? CRM_VARIANT_PREFIX + it.variantId : "";
			if (!ok || !known(variantId)) {
				dropped++;
				continue;
			}
			items.push({
				id: it.id,
				variantId,
				productId: CRM_MODEL_PREFIX + it.productId,
				salePrice: it.salePrice,
				regularPrice: it.regularPrice,
				quantity: it.quantity,
				remaining: it.remaining,
				soldOut: it.soldOut === true || it.remaining === 0,
				perCustomerLimit: it.perCustomerLimit,
				holdMinutes: it.holdMinutes,
			});
		}
		if (items.length)
			sales.push({
				id: s.id,
				name: s.name.trim().slice(0, 120),
				startsAt: s.startsAt,
				endsAt: s.endsAt,
				status: s.status,
				items,
			});
	}
	if (dropped) console.error("[crm] flash items dropped", dropped);
	return { paused: false, serverTime: raw.serverTime, sales };
}

// One copy per CRM (base URL) for 2 s: the browser polls, Cloudflare keeps the answer 2 s too (s-maxage=2).
const STATE_TTL_MS = 2000;
const stateCache = new Map<string, { at: number; state: FlashState }>();
const stateLoads = new Map<string, Promise<FlashState>>();
/** Tests only. */
export function resetFlashState() {
	stateCache.clear();
	stateLoads.clear();
}

/** flash/state: the CRM's sales, kept 2 s; the CRM not answering → paused (also kept 2 s, so it is not hammered). */
export async function flashState(
	client: Pick<CrmClient, "get">,
	cacheKey: string,
	known: (webVariantId: string) => boolean,
	now = Date.now,
): Promise<FlashState> {
	const hit = stateCache.get(cacheKey);
	if (hit && now() - hit.at < STATE_TTL_MS) return hit.state;
	const running = stateLoads.get(cacheKey);
	if (running) return running;
	const load = (async (): Promise<FlashState> => {
		const r = await client
			.get<CrmSchemas["WebFlashCurrent"]>("/api/v1/web/flash-sales/current")
			.catch(() => null);
		const mapped = r?.ok ? mapFlashState(r.data, known) : null;
		if (mapped) return mapped;
		console.error(
			"[crm] flash state",
			r ? (r.ok ? "bad_response" : failureReason(r)) : "refused",
		);
		return { paused: true, serverTime: new Date(now()).toISOString() };
	})();
	stateLoads.set(cacheKey, load);
	try {
		const state = await load;
		stateCache.set(cacheKey, { at: now(), state });
		return state;
	} finally {
		stateLoads.delete(cacheKey);
	}
}

const failureReason = (r: CrmFailure) =>
	r.kind === "final"
		? `final:${r.status}:${r.error}`
		: r.kind === "retry"
			? `retry:${r.error}`
			: r.kind;

/** Website phone rule (checkout's /^0\d{9}$/), accepting the ways people type it: spaces, dots, dashes, +84/84. */
export function normalizePhone(raw: unknown): string | null {
	if (typeof raw !== "string" || raw.length > 32) return null;
	let d = raw.replace(/[\s.\-()]/g, "");
	if (/^\+84\d{9}$/.test(d)) d = "0" + d.slice(3);
	else if (/^84\d{9}$/.test(d)) d = "0" + d.slice(2);
	return /^0\d{9}$/.test(d) ? d : null;
}

/** The website retries a busy buy at most this many times per click (QĐ21; the CRM accepts X-Attempt 1–10). */
export const FLASH_MAX_TRIES = 5;
const CRM_MAX_ATTEMPT = 10;

export type FlashBuyAnswer =
	| { result: "bought"; ref: string; expiresAt: string }
	| { result: "sold_out" | "over_limit" | "not_open" }
	/** Not this time: the browser waits retryAfterMs and sends the same click again (same key on the server). */
	| { result: "busy"; retryAfterMs: number }
	/** 429 too_fast: "Thao tác quá nhanh". */
	| { result: "too_fast"; retryAfterMs: number }
	| { result: "phone_invalid" }
	| { result: "not_found" }
	| { result: "paused" }
	| { result: "failed" };

export type FlashDeps = {
	client: Pick<CrmClient, "post">;
	store: Pick<CrmStore, "flashGet" | "flashPut" | "flashByRef">;
	now?: () => number;
	/** New Idempotency-Key and externalRef (tests pin them). */
	newIds?: () => { key: string; externalRef: string };
};
const defaultIds = () => {
	const r = randomBytes(16).toString("hex");
	return { key: `fb_${r}`, externalRef: `WF-${r.slice(0, 20).toUpperCase()}` };
};
const clampWait = (ms: number) => Math.min(10_000, Math.max(500, ms));

/**
 * One click on "Giữ suất" (or the browser's automatic resend of it). The first click of a session on an item makes the
 * Idempotency-Key and externalRef and keeps them with the phone; every resend uses the same key with X-Attempt + 1, so
 * a lost "bought" comes back as the stored answer and never as a second order (ADR-41, QĐ21) [FS02][FS04]. A wrong or
 * missing phone never reaches the CRM [FS18]. clientIp is the address Cloudflare saw (Task 203 limits per IP).
 */
export async function flashBuy(
	deps: FlashDeps,
	input: {
		owner: string;
		phone: unknown;
		clientIp: string;
		/** The item as flash/state offers it now (null: not in a running sale). */
		item: (FlashItem & { saleId: string; saleName: string }) | null;
	},
): Promise<FlashBuyAnswer> {
	const now = deps.now ?? Date.now;
	const phone = normalizePhone(input.phone);
	if (!phone) return { result: "phone_invalid" };
	const item = input.item;
	if (!item) return { result: "not_found" };
	if (!isIP(input.clientIp)) return { result: "failed" };
	let record = deps.store.flashGet(input.owner, item.id);
	// A hold still running for this shopper and item: the same hold (one click, one order), whatever phone is typed
	// now — a new phone must not take a second slot while the first is still held (its page keeps working).
	if (
		record?.result === "bought" &&
		!record.completed &&
		!record.expired &&
		record.expiresAt &&
		Date.parse(record.expiresAt) > now()
	)
		return {
			result: "bought",
			ref: record.externalRef,
			expiresAt: record.expiresAt,
		};
	// "Hoàn tất" was sent and never answered, and the time is up: the CRM may have the order. Ask before a new buy.
	if (record && unanswered(record, now())) {
		const r = await flashRecover(deps, input.owner, record.externalRef);
		if (r?.result === "busy") return { result: "busy", retryAfterMs: 1000 };
		if (r?.result === "completed" && record.expiresAt)
			return {
				result: "bought",
				ref: record.externalRef,
				expiresAt: record.expiresAt,
			};
	}
	// A new buy when there is none, the last one ended (final answer, completed, expired), the phone changed, or the
	// key used up the CRM's attempts. A key whose answer never came keeps going while the phone is the same.
	if (
		!record ||
		record.result ||
		record.phone !== phone ||
		record.attempt >= CRM_MAX_ATTEMPT
	)
		record = {
			...(deps.newIds ?? defaultIds)(),
			itemId: item.id,
			saleId: item.saleId,
			phone,
			attempt: 0,
			variantId: item.variantId,
			productId: item.productId,
			salePrice: item.salePrice,
			regularPrice: item.regularPrice,
			saleName: item.saleName,
		};
	const attempt = record.attempt + 1;
	record = { ...record, attempt };
	deps.store.flashPut(input.owner, record, now());
	const r = await deps.client
		.post<CrmSchemas["WebFlashBuyResult"]>(
			`/api/v1/web/flash-sales/${encodeURIComponent(record.saleId)}/items/${encodeURIComponent(record.itemId)}/buy`,
			{
				externalRef: record.externalRef,
				phone,
				qty: 1,
				clientIp: input.clientIp,
			} satisfies CrmSchemas["WebFlashBuyRequest"],
			{ idempotencyKey: record.key, attempt },
		)
		.catch(() => null);
	if (!r) return { result: "failed" };
	if (r.ok) {
		const d = r.data;
		if (
			d?.result === "bought" &&
			time(d.expiresAt) &&
			(!d.externalRef || d.externalRef === record.externalRef)
		) {
			deps.store.flashPut(
				input.owner,
				{
					...record,
					result: "bought",
					expiresAt: d.expiresAt,
					...(d.code ? { code: d.code } : {}),
				},
				now(),
			);
			return {
				result: "bought",
				ref: record.externalRef,
				expiresAt: d.expiresAt!,
			};
		}
		if (
			d?.result === "sold_out" ||
			d?.result === "over_limit" ||
			d?.result === "not_open"
		) {
			deps.store.flashPut(input.owner, { ...record, result: d.result }, now());
			return { result: d.result };
		}
		// An answer the website cannot read: the key stays, the next click asks again.
		console.error("[crm] flash buy", "bad_response");
		return { result: "busy", retryAfterMs: 1000 };
	}
	if (r.kind === "retry")
		return r.error === "too_fast"
			? { result: "too_fast", retryAfterMs: clampWait(r.retryAfterMs) }
			: { result: "busy", retryAfterMs: clampWait(r.retryAfterMs) };
	// No answer: the CRM may have stored a result; the same key goes again [FS04].
	if (r.kind === "unreachable") return { result: "busy", retryAfterMs: 1000 };
	console.error("[crm] flash buy", failureReason(r));
	// Final refusals are not stored by the CRM: a new key on the next click.
	deps.store.flashPut(
		input.owner,
		{ ...record, attempt: CRM_MAX_ATTEMPT },
		now(),
	);
	if (r.error === "phone_required") return { result: "phone_invalid" };
	if (r.status === 404) return { result: "not_found" };
	return { result: "failed" };
}

/** What the hold page shows: the item, the hold's end, the phone it is tied to, and whether it is still open. */
export type FlashHold = {
	ref: string;
	saleName: string;
	variantId: string;
	productId: string;
	salePrice: number;
	regularPrice: number;
	phone: string;
	expiresAt: string;
	status: "holding" | "expired" | "completed";
	code?: string;
	grandTotal?: number;
};
export function flashHold(
	store: Pick<CrmStore, "flashByRef">,
	owner: string,
	ref: string,
	now = Date.now(),
): FlashHold | null {
	if (typeof ref !== "string" || !/^WF-[0-9A-F]{20}$/.test(ref)) return null;
	const r = store.flashByRef(owner, ref);
	if (!r || r.result !== "bought" || !r.expiresAt) return null;
	return {
		ref: r.externalRef,
		saleName: r.saleName,
		variantId: r.variantId,
		productId: r.productId,
		salePrice: r.salePrice,
		regularPrice: r.regularPrice,
		phone: r.phone,
		expiresAt: r.expiresAt,
		status: r.completed
			? "completed"
			: r.expired || Date.parse(r.expiresAt) <= now
				? "expired"
				: "holding",
		...(r.completed ? r.completed : {}),
	};
}

export type FlashCompleteAnswer =
	| { result: "completed"; code: string; grandTotal: number }
	| { result: "expired" }
	| { result: "not_found" }
	| { result: "busy" }
	| { result: "invalid" };

/**
 * "Hoàn tất đặt hàng" on the hold page: webFlashComplete with the address, the shipping fee the website computed from
 * webShippingQuote (shippingFee and shippingChoice, checked again by the CRM) and the note. The key follows the hold
 * and the exact body, so a resend after a lost answer gets the stored answer and a changed address is a new request
 * (the CRM answers an already completed order with its result) [FS15].
 */
export async function flashComplete(
	deps: FlashDeps,
	input: {
		owner: string;
		ref: string;
		shipAddress: CrmSchemas["ShipAddress"];
		shippingFee: number;
		shippingChoice?: CrmSchemas["WebShippingChoice"];
		note?: string;
		/** The website's own copy of the order, written once the CRM has it. */
		order: unknown;
	},
): Promise<FlashCompleteAnswer> {
	const now = deps.now ?? Date.now;
	const record = deps.store.flashByRef(input.owner, input.ref);
	if (!record || record.result !== "bought") return { result: "not_found" };
	if (record.completed) return { result: "completed", ...record.completed };
	if (record.expired) return { result: "expired" };
	const body: CrmSchemas["WebFlashCompleteRequest"] = {
		phone: record.phone,
		shipAddress: input.shipAddress,
		shippingFee: input.shippingFee,
		...(input.shippingChoice ? { shippingChoice: input.shippingChoice } : {}),
		...(input.note ? { note: input.note } : {}),
	};
	const key =
		"fc_" +
		createHash("sha256")
			.update(record.key + "\n" + JSON.stringify(body))
			.digest("hex")
			.slice(0, 48);
	const sent = { ...record, completing: { key, body, order: input.order } };
	deps.store.flashPut(input.owner, sent, now());
	return sendComplete(deps, input.owner, sent);
}

type Completing = FlashRecord & {
	completing: NonNullable<FlashRecord["completing"]>;
};
const unanswered = (r: FlashRecord, now: number): r is Completing =>
	r.result === "bought" &&
	!!r.completing &&
	!r.completed &&
	!r.expired &&
	!!r.expiresAt &&
	Date.parse(r.expiresAt) <= now;

/**
 * The time is up and the answer to "Hoàn tất" never came: the same request again, so the CRM gives back the order it
 * closed, or says the hold is over. Null when there is nothing to ask (never sent, answered, or the hold still runs:
 * opening the page must not order anything by itself).
 */
export async function flashRecover(
	deps: FlashDeps,
	owner: string,
	ref: string,
): Promise<FlashCompleteAnswer | null> {
	const record = deps.store.flashByRef(owner, ref);
	if (!record || !unanswered(record, (deps.now ?? Date.now)())) return null;
	return sendComplete(deps, owner, record);
}

async function sendComplete(
	deps: FlashDeps,
	owner: string,
	record: Completing,
): Promise<FlashCompleteAnswer> {
	const now = deps.now ?? Date.now;
	const r = await deps.client
		.post<CrmSchemas["WebFlashCompleted"]>(
			`/api/v1/web/flash-orders/${encodeURIComponent(record.externalRef)}/complete`,
			record.completing.body,
			{ idempotencyKey: record.completing.key },
		)
		.catch(() => null);
	if (!r || (!r.ok && r.kind !== "final")) return { result: "busy" };
	if (r.ok) {
		const d = r.data;
		if (
			!d ||
			typeof d.code !== "string" ||
			!int(d.grandTotal, 0, 2 * MAX_PRICE)
		) {
			console.error("[crm] flash complete", "bad_response");
			return { result: "busy" };
		}
		// The shop deleted the order (CRM contract 24/12/2026: 200, grandTotal 0): there is no order to thank for and
		// nothing to remember. "not_found" is the nearest answer until the owner picks the words for a deleted order.
		if (d.status === "deleted") {
			console.warn("[crm] flash complete", "order_deleted");
			return { result: "not_found" };
		}
		deps.store.flashPut(
			owner,
			{ ...record, completed: { code: d.code, grandTotal: d.grandTotal } },
			now(),
		);
		return { result: "completed", code: d.code, grandTotal: d.grandTotal };
	}
	console.error("[crm] flash complete", failureReason(r));
	if (r.status === 422 && r.error === "hold_expired") {
		deps.store.flashPut(owner, { ...record, expired: true }, now());
		return { result: "expired" };
	}
	if (r.status === 404) return { result: "not_found" };
	return { result: "invalid" };
}
