// Browser side of the CRM flash sale (Task 217): the retry loop of one click (QĐ21, FS04, FS11) and what the shop
// shows for a sale at a given moment (mockup 216 states).
import { describe, expect, it, vi } from "vitest";
import { PublicApiError } from "../commerce/contracts";
import {
	type BuyProgress,
	buyWithRetries,
	clockParts,
	FLASH_MAX_TRIES,
	type FlashBuyAnswer,
	type FlashSale,
	type FlashState,
	flashBuySchema,
	flashFor,
	flashStateSchema,
	openTime,
	percent,
	phaseOf,
	shortName,
} from "./client";

const body = {
	saleId: "11111111-1111-4111-8111-111111111111",
	itemId: "22222222-2222-4222-8222-222222222222",
	phone: "0912345678",
};
const noWait = () => Promise.resolve();

describe("buyWithRetries", () => {
	it("busy three times then bought: four sends of the same click, waits follow Retry-After [FS04]", async () => {
		const answers: FlashBuyAnswer[] = [
			{ result: "busy", retryAfterMs: 2000 },
			{ result: "busy", retryAfterMs: 1000 },
			{ result: "busy", retryAfterMs: 3000 },
			{ result: "bought", ref: "WF-ABC", expiresAt: "2026-11-28T10:10:00Z" },
		];
		const sent: unknown[] = [];
		const waits: number[] = [];
		const progress: BuyProgress[] = [];
		const out = await buyWithRetries(
			body,
			(p) => progress.push(p),
			async (ms) => {
				waits.push(ms);
			},
			async (b) => {
				sent.push(b);
				return answers.shift()!;
			},
		);
		expect(out).toEqual({
			result: "bought",
			ref: "WF-ABC",
			expiresAt: "2026-11-28T10:10:00Z",
		});
		expect(sent).toEqual([body, body, body, body]);
		expect(waits).toEqual([2000, 1000, 3000]);
		expect(
			progress.map((p) => (p.kind === "trying" ? p.attempt : "done")),
		).toEqual([2, 3, 4, "done"]);
	});
	it("stops after five tries and says 'failed' — the click is never queued [FS11]", async () => {
		const request = vi.fn(
			async () => ({ result: "busy", retryAfterMs: 500 }) as FlashBuyAnswer,
		);
		const out = await buyWithRetries(body, () => {}, noWait, request);
		expect(out).toEqual({ result: "failed" });
		expect(request).toHaveBeenCalledTimes(FLASH_MAX_TRIES);
	});
	it("a lost answer (network error) is resent with the same body; the server keeps the key", async () => {
		const request = vi
			.fn<(b: typeof body) => Promise<FlashBuyAnswer>>()
			.mockRejectedValueOnce(new PublicApiError("INVALID_RESPONSE"))
			.mockResolvedValueOnce({ result: "sold_out" });
		const out = await buyWithRetries(body, () => {}, noWait, request);
		expect(out).toEqual({ result: "sold_out" });
		expect(request.mock.calls).toEqual([[body], [body]]);
	});
	it("final answers end at once: sold_out, over_limit, too_fast, phone_invalid, 404", async () => {
		for (const a of [
			{ result: "sold_out" },
			{ result: "over_limit" },
			{ result: "too_fast", retryAfterMs: 3000 },
			{ result: "phone_invalid" },
		] as FlashBuyAnswer[]) {
			const request = vi.fn(async () => a);
			expect(await buyWithRetries(body, () => {}, noWait, request)).toEqual(a);
			expect(request).toHaveBeenCalledTimes(1);
		}
		const gone = vi.fn(async () => {
			throw new PublicApiError("NOT_FOUND");
		});
		expect(await buyWithRetries(body, () => {}, noWait, gone)).toEqual({
			result: "not_found",
		});
		expect(gone).toHaveBeenCalledTimes(1);
	});
});

const T0 = Date.parse("2026-11-28T13:00:00Z"); // 20:00 in Vietnam
const sale = (over: Partial<FlashSale> = {}): FlashSale => ({
	id: "s1",
	name: "Flash sale 11.11",
	startsAt: new Date(T0).toISOString(),
	endsAt: new Date(T0 + 3_600_000).toISOString(),
	status: "open",
	items: [
		{
			id: "i1",
			variantId: "crm:v1",
			productId: "crm:p1",
			salePrice: 299000,
			regularPrice: 499000,
			quantity: 30,
			remaining: 12,
			soldOut: false,
			perCustomerLimit: 1,
			holdMinutes: 10,
		},
	],
	...over,
});

describe("what the shop shows", () => {
	it("phases: upcoming before the start, running while open, ended at the end", () => {
		const s = sale();
		expect(phaseOf({ ...s, status: "scheduled" }, T0 - 1000)).toBe("upcoming");
		expect(phaseOf(s, T0 + 1000)).toBe("running");
		expect(phaseOf(s, T0 + 3_600_000)).toBe("ended");
		// The CRM has not opened it yet although the start passed: still waiting, never "ended" early.
		expect(phaseOf({ ...s, status: "scheduled" }, T0 + 5000)).toBe("upcoming");
	});
	it("flashFor: the variant's running sale first, then the next one; nothing when paused or off", () => {
		const running = sale();
		const next = sale({
			id: "s2",
			status: "scheduled",
			startsAt: new Date(T0 + 7_200_000).toISOString(),
			endsAt: new Date(T0 + 9_000_000).toISOString(),
		});
		const state: FlashState = {
			paused: false,
			serverTime: new Date(T0).toISOString(),
			sales: [next, running],
		};
		expect(flashFor(state, "crm:v1", T0 + 1000)).toMatchObject({
			phase: "running",
			sale: { id: "s1" },
		});
		expect(flashFor(state, "crm:v1", T0 + 3_700_000)).toMatchObject({
			phase: "upcoming",
			sale: { id: "s2" },
		});
		expect(flashFor(state, "crm:other", T0 + 1000)).toBeNull();
		expect(
			flashFor({ paused: true, serverTime: state.serverTime }, "crm:v1", T0),
		).toBeNull();
		expect(flashFor("off", "crm:v1", T0)).toBeNull();
	});
	it("clock cells hh:mm:ss with whole days apart; never negative", () => {
		const end = new Date(
			T0 + 86_400_000 * 2 + 5 * 3_600_000 + 12 * 60_000 + 40_000,
		).toISOString();
		expect(clockParts(end, T0)).toMatchObject({
			days: 2,
			cells: ["05", "12", "40"],
		});
		expect(clockParts(end, Date.parse(end) + 5000)).toMatchObject({
			left: 0,
			days: 0,
			cells: ["00", "00", "00"],
		});
	});
	it("open time in Vietnam time, today or with the date", () => {
		expect(openTime(new Date(T0).toISOString(), T0 - 3_600_000)).toBe(
			"20:00 hôm nay",
		);
		expect(openTime("2026-12-11T17:00:00Z", T0)).toBe("00:00 ngày 12/12");
	});
	it("percent and short name", () => {
		expect(percent({ salePrice: 299000, regularPrice: 499000 })).toBe(40);
		expect(shortName("Flash sale 11.11")).toBe("11.11");
		expect(shortName("Giờ vàng")).toBe("Giờ vàng");
	});
	it("schemas read the server's answers (state, paused, buy)", () => {
		expect(
			flashStateSchema.parse({
				paused: true,
				serverTime: "2026-11-28T13:00:00.000Z",
			}).paused,
		).toBe(true);
		expect(
			flashStateSchema.parse({
				paused: false,
				serverTime: "2026-11-28T13:00:00Z",
				sales: [sale()],
			}),
		).toMatchObject({ sales: [{ id: "s1" }] });
		expect(
			flashBuySchema.parse({ result: "busy", retryAfterMs: 1000 }),
		).toEqual({
			result: "busy",
			retryAfterMs: 1000,
		});
		expect(flashBuySchema.safeParse({ result: "bought" }).success).toBe(false);
	});
});
