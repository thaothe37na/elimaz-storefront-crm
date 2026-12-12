"use client";
// Flash sale through the CRM in the browser (Task 217, M5-34, mockup Task 216 direction A). The server answers
// flash/state the same for everyone (Cloudflare keeps it 2 s); a 404 means the feature is off (FLASH_SALE_ENABLED,
// COMMERCE_SOURCE=crm) and nothing is shown. Flash pieces never go into the cart (QĐ6).
import { useEffect, useState } from "react";
import { z } from "zod";
import { commerceRequest } from "../commerce/client";
import { PublicApiError } from "../commerce/contracts";

const amount = z.number().int().safe().nonnegative();
const itemSchema = z.object({
	id: z.string(),
	variantId: z.string(),
	productId: z.string(),
	salePrice: amount,
	regularPrice: amount,
	quantity: amount,
	remaining: amount,
	soldOut: z.boolean(),
	perCustomerLimit: amount,
	holdMinutes: amount,
});
const saleSchema = z.object({
	id: z.string(),
	name: z.string(),
	startsAt: z.iso.datetime({ offset: true }),
	endsAt: z.iso.datetime({ offset: true }),
	status: z.enum(["scheduled", "open"]),
	items: z.array(itemSchema),
});
export const flashStateSchema = z.union([
	z.object({
		paused: z.literal(false),
		serverTime: z.iso.datetime({ offset: true }),
		sales: z.array(saleSchema),
	}),
	z.object({
		paused: z.literal(true),
		serverTime: z.iso.datetime({ offset: true }),
	}),
]);
export type FlashItem = z.infer<typeof itemSchema>;
export type FlashSale = z.infer<typeof saleSchema>;
export type FlashState = z.infer<typeof flashStateSchema>;

export const flashBuySchema = z.discriminatedUnion("result", [
	z.object({
		result: z.literal("bought"),
		ref: z.string(),
		expiresAt: z.iso.datetime({ offset: true }),
	}),
	z.object({
		result: z.enum([
			"sold_out",
			"over_limit",
			"not_open",
			"phone_invalid",
			"not_found",
			"paused",
			"failed",
		]),
	}),
	z.object({
		result: z.enum(["busy", "too_fast"]),
		retryAfterMs: z.number().int().nonnegative(),
	}),
]);
export type FlashBuyAnswer = z.infer<typeof flashBuySchema>;

export const flashHoldSchema = z.object({
	ref: z.string(),
	saleName: z.string(),
	variantId: z.string(),
	productId: z.string(),
	salePrice: amount,
	regularPrice: amount,
	phone: z.string(),
	expiresAt: z.iso.datetime({ offset: true }),
	status: z.enum(["holding", "expired", "completed"]),
	code: z.string().optional(),
	grandTotal: amount.optional(),
});
export type FlashHold = z.infer<typeof flashHoldSchema>;
export const flashCompleteSchema = z.discriminatedUnion("result", [
	z.object({
		result: z.literal("completed"),
		code: z.string(),
		grandTotal: amount,
	}),
	z.object({ result: z.literal("expired") }),
]);

/** A sale is running for the shopper when the CRM opened it and its end is still ahead (server clock). */
export const running = (sale: FlashSale, now: number) =>
	sale.status === "open" &&
	Date.parse(sale.startsAt) <= now &&
	now < Date.parse(sale.endsAt);
/** Not running yet but not over: before the start, or past it while the CRM has not opened it (its tick is late). */
export const upcoming = (sale: FlashSale, now: number) =>
	!running(sale, now) && now < Date.parse(sale.endsAt);
export const percent = (it: Pick<FlashItem, "salePrice" | "regularPrice">) =>
	Math.round((1 - it.salePrice / it.regularPrice) * 100);

/** How the shop shows a sale at this moment (mockup 216 states). */
export type FlashPhase = "running" | "upcoming" | "ended";
export function phaseOf(sale: FlashSale, now: number): FlashPhase {
	if (running(sale, now)) return "running";
	if (upcoming(sale, now)) return "upcoming";
	return "ended";
}

const POLL_MS = 5000;
type Shared = {
	state: FlashState | null | "off";
	/** server time − browser time, so clocks follow the CRM (a wrong phone clock does not open a sale early). */
	skew: number;
	/** The last answer with the CRM up: while paused, only pieces that were on sale say so. */
	lastGood: FlashState | null;
};
let shared: Shared = { state: null, skew: 0, lastGood: null };
const listeners = new Set<(s: Shared) => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** One poll at a time: true while a request is on the way or the next one is scheduled. */
let polling = false;
function startPolling() {
	if (polling || shared.state === "off") return;
	polling = true;
	void load();
}
async function load() {
	timer = undefined;
	try {
		const state = await commerceRequest("flash/state", flashStateSchema, {
			method: "GET",
		});
		shared = {
			state,
			skew: Date.parse(state.serverTime) - Date.now(),
			lastGood: state.paused ? shared.lastGood : state,
		};
	} catch (e) {
		// 404: flash sale off (or not CRM mode) — nothing is shown and polling stops.
		if (e instanceof PublicApiError && e.code === "NOT_FOUND") {
			shared = { ...shared, state: "off" };
			polling = false;
			listeners.forEach((l) => l(shared));
			return;
		}
		// The website itself did not answer: show the sale as paused, the regular shop still works [FS11].
		shared = {
			...shared,
			state: { paused: true, serverTime: new Date().toISOString() },
		};
	}
	listeners.forEach((l) => l(shared));
	// Nobody shows it any more: stop; the next block that mounts starts again.
	if (listeners.size) timer = setTimeout(load, POLL_MS);
	else polling = false;
}
/** Tests only. */
export function resetFlashClient() {
	shared = { state: null, skew: 0, lastGood: null };
	listeners.clear();
	if (timer) clearTimeout(timer);
	timer = undefined;
	polling = false;
}

/**
 * The flash sale state, refreshed every 5 s while a page shows it (one poll for every block on the page), plus a
 * clock on the server's time that ticks each second. `state` null: not loaded yet; "off": nothing to show.
 */
export function useFlashState(enabled = true) {
	const [s, setS] = useState(shared);
	const [now, setNow] = useState(() => Date.now() + shared.skew);
	useEffect(() => {
		// Flash sale off for this page (FLASH_SALE_ENABLED, not CRM mode): no request at all.
		if (!enabled) return;
		const on = (next: Shared) => setS(next);
		listeners.add(on);
		setS(shared);
		startPolling();
		const tick = setInterval(() => setNow(Date.now() + shared.skew), 1000);
		return () => {
			listeners.delete(on);
			clearInterval(tick);
			if (!listeners.size && timer) {
				clearTimeout(timer);
				timer = undefined;
				polling = false;
			}
		};
	}, [enabled]);
	return { state: s.state, now, lastGood: s.lastGood };
}

/** A clock on the CRM's time (the skew seen by the last flash/state), ticking each second: the hold page. */
export function useFlashClock() {
	const [now, setNow] = useState(() => Date.now() + shared.skew);
	useEffect(() => {
		const tick = setInterval(() => setNow(Date.now() + shared.skew), 1000);
		return () => clearInterval(tick);
	}, []);
	return now;
}

/** The sale item for this variant shown now: a running sale first, else the next one. */
export function flashFor(
	state: FlashState | null | "off",
	variantId: string | undefined,
	now: number,
) {
	if (!variantId || !state || state === "off" || state.paused) return null;
	let next: { sale: FlashSale; item: FlashItem } | null = null;
	for (const sale of state.sales)
		for (const item of sale.items)
			if (item.variantId === variantId) {
				if (running(sale, now))
					return { sale, item, phase: "running" as const };
				if (upcoming(sale, now) && !next) next = { sale, item };
			}
	return next ? { ...next, phase: "upcoming" as const } : null;
}

/** hh:mm:ss cells and whole days left (mockup: "Kết thúc sau", "Bắt đầu sau"). */
export function clockParts(target: string, now: number) {
	const left = Math.max(0, Date.parse(target) - now);
	const pad = (n: number) => String(n).padStart(2, "0");
	return {
		left,
		days: Math.floor(left / 86_400_000),
		cells: [
			pad(Math.floor((left % 86_400_000) / 3_600_000)),
			pad(Math.floor((left % 3_600_000) / 60_000)),
			pad(Math.floor((left % 60_000) / 1000)),
		],
	};
}
/** "20:00" or "20:00 ngày 12/12" in Vietnam time. */
export function openTime(iso: string, now: number) {
	// Vietnam is UTC+7 all year (no daylight saving): plain arithmetic, the same on every browser.
	const vn = (t: number) => new Date(t + 7 * 3_600_000);
	const pad = (n: number) => String(n).padStart(2, "0");
	const at = vn(Date.parse(iso));
	const today = vn(now);
	const hm = `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}`;
	const day = `${pad(at.getUTCDate())}/${pad(at.getUTCMonth() + 1)}`;
	return day === `${pad(today.getUTCDate())}/${pad(today.getUTCMonth() + 1)}` &&
		at.getUTCFullYear() === today.getUTCFullYear()
		? `${hm} hôm nay`
		: `${hm} ngày ${day}`;
}

/** The short name of a sale for the title ("Flash sale 11.11" → "11.11"). */
export const shortName = (name: string) =>
	name.replace(/^flash\s*sale\s*/i, "").trim();

/** The browser's steps for one click on "Giữ suất" (mockup: "Đang đông, đang thử lại… n giây", "Lần thử n/5"). */
export type BuyProgress =
	| { kind: "trying"; attempt: number; waitMs: number }
	| { kind: "done"; answer: FlashBuyAnswer };
export const FLASH_MAX_TRIES = 5;

/**
 * One click: sends the buy, and while the CRM is busy waits Retry-After and sends the same click again, at most five
 * times in all (QĐ21). The server keeps the Idempotency-Key per shopper and item, so every resend is the same request
 * at the CRM and a lost "bought" comes back as the stored answer [FS04]. Never queued: after five busy answers the
 * shopper is told to try again [FS11].
 */
export async function buyWithRetries(
	body: { saleId: string; itemId: string; phone: string },
	onProgress: (p: BuyProgress) => void,
	wait = (ms: number) => new Promise((r) => setTimeout(r, ms)),
	request = (b: typeof body) =>
		commerceRequest("flash/buy", flashBuySchema, { body: b }),
): Promise<FlashBuyAnswer> {
	for (let attempt = 1; ; attempt++) {
		let answer: FlashBuyAnswer;
		try {
			answer = await request(body);
		} catch (e) {
			answer =
				e instanceof PublicApiError && e.code === "NOT_FOUND"
					? { result: "not_found" }
					: { result: "busy", retryAfterMs: 1000 };
		}
		if (answer.result !== "busy" || attempt >= FLASH_MAX_TRIES) {
			const last: FlashBuyAnswer =
				answer.result === "busy" ? { result: "failed" } : answer;
			onProgress({ kind: "done", answer: last });
			return last;
		}
		onProgress({
			kind: "trying",
			attempt: attempt + 1,
			waitMs: answer.retryAfterMs,
		});
		await wait(answer.retryAfterMs);
	}
}
