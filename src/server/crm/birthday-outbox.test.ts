// Task 213b (website side of CRM Task 491), against the fake CRM: the gift outbox is read page by page with its
// cursor (capped per run), a gift no channel reached is reported with webBirthdayGiftFailed once per round (same key
// on a resend, so the CRM counts it once) and no longer holds back newer gifts, and no phone, name or email reaches a
// log or the run's report.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import type { GiftToSend, Senders } from "../birthday/send";
import { type BirthdayStore, openBirthdays } from "../birthday/store";
import {
	GIFT_PREFIX,
	GIFTS_PER_RUN,
	OUTBOX_PAGE,
	sendCrmGifts,
} from "./birthdays";
import { type CrmSchemas, createCrmClient } from "./client";

const NAME = "Trần Thị Bích Ngọc";
const EMAIL = "ngoc.tran@example.com";

function gift(
	n: number,
	o: Partial<CrmSchemas["WebBirthdayOutboxItem"]> = {},
): CrmSchemas["WebBirthdayOutboxItem"] {
	const now = Date.now();
	return {
		customerId: `c0570000-0000-4000-8000-${String(n).padStart(12, "0")}`,
		code: `SN${String(n).padStart(6, "0")}`,
		fullName: NAME,
		phone: `+8491${String(n).padStart(7, "0")}`,
		email: EMAIL,
		day: 30,
		month: 11,
		zalo: true,
		mail: false,
		amount: 100_000,
		minOrder: 500_000,
		validFrom: new Date(now - 3_600_000).toISOString(),
		validTo: new Date(now + 10 * 86_400_000).toISOString(),
		birthdayIn: 5,
		stopToken: `St0pT0ken${String(n).padStart(12, "0")}`,
		...o,
	};
}

describe("gift outbox through the CRM (Task 213b)", () => {
	let crm: FakeCrm;
	let dir: string;
	let store: BirthdayStore;
	let logs: string[];
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-outbox-"));
		store = openBirthdays(dir);
		logs = [];
		for (const level of ["log", "warn", "error", "info"] as const)
			vi.spyOn(console, level).mockImplementation((...a: unknown[]) => {
				logs.push(a.map(String).join(" "));
			});
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		store.close();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const ops = (operation: string) =>
		crm.requests.filter((r) => r.operation === operation);
	const deps = (senders: Senders) => ({
		client: createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
			timeoutMs: 400,
		}),
		store,
		senders,
		origin: "https://elimaz.com.vn",
		now: Date.now(),
	});
	/** No phone (either form), name or email in the logs or in the run's report. */
	const noPersonalData = (run: unknown) => {
		const text = `${logs.join("\n")}\n${JSON.stringify(run)}`;
		for (const g of crm.state.outbox) {
			expect(text).not.toContain(g.phone);
			expect(text).not.toContain(g.phone.replace("+84", "0"));
			expect(text).not.toContain(g.stopToken);
		}
		expect(text).not.toContain(NAME);
		expect(text).not.toContain(EMAIL);
	};

	it("reads every page with the CRM's cursor: 450 gifts → 3 pages, each sent once and given", async () => {
		crm.state.outbox = Array.from({ length: 450 }, (_, i) => gift(i));
		const sent: string[] = [];
		const run = await sendCrmGifts(
			deps({ zalo: async (g: GiftToSend) => void sent.push(g.code) }),
		);
		const pages = ops("webBirthdayOutbox");
		expect(pages.map((p) => p.query.limit)).toEqual([
			String(OUTBOX_PAGE),
			String(OUTBOX_PAGE),
			String(OUTBOX_PAGE),
		]);
		expect(pages[0].query.cursor).toBeUndefined();
		// The cursor goes back exactly as the CRM gave it.
		expect(pages[1].query.cursor).toBe(`c:${gift(199).code}`);
		expect(pages[2].query.cursor).toBe(`c:${gift(399).code}`);
		expect(new Set(sent).size).toBe(450);
		expect(sent).toHaveLength(450);
		expect(run).toMatchObject({ due: 450, given: 450, failed: [] });
		expect(crm.state.given.size).toBe(450);
		noPersonalData(run);
	});

	it("caps one run (the gifts lock): past GIFTS_PER_RUN the rest waits for the next run, none twice", async () => {
		const total = GIFTS_PER_RUN + 200;
		crm.state.outbox = Array.from({ length: total }, (_, i) => gift(i));
		const sent: string[] = [];
		const d = deps({ zalo: async (g: GiftToSend) => void sent.push(g.code) });
		const first = await sendCrmGifts(d);
		expect(first.failed).toEqual(["OUTBOX more next run"]);
		expect(sent).toHaveLength(GIFTS_PER_RUN);
		const second = await sendCrmGifts(d);
		expect(second.failed).toEqual([]);
		expect(sent).toHaveLength(total);
		expect(new Set(sent).size).toBe(total);
	});

	it("a cursor that never moves on stops the run (no endless loop)", async () => {
		crm.state.outbox = [gift(1), gift(2)];
		crm.handle("webBirthdayOutbox", (req) => ({
			status: 200,
			body: { items: [gift(1)], nextCursor: req.query.cursor ?? "same" },
		}));
		const run = await sendCrmGifts(deps({ zalo: async () => {} }));
		expect(ops("webBirthdayOutbox").length).toBeLessThanOrEqual(2);
		expect(run.due).toBe(1);
	});

	it("a failed gift does not hold back a newer one; reported once; back after retryAt → sent again, new round", async () => {
		crm.state.outbox = [gift(1), gift(2)];
		const tries: string[] = [];
		const d = deps({
			zalo: async (g: GiftToSend) => {
				tries.push(g.code);
				if (g.code === gift(1).code) throw new Error("ZNS_DOWN");
			},
		});
		const first = await sendCrmGifts(d);
		expect(first).toMatchObject({ given: 1, reportedFailed: 1 });
		expect(first.failed).toEqual([`ZALO ${gift(1).code} ZNS_DOWN`]);
		expect(crm.state.given.has(gift(2).code)).toBe(true);
		expect(crm.state.giftFailures.get(gift(1).code)?.failures).toBe(1);
		// The CRM holds it back for 6 hours: the next run neither sends nor reports it.
		const second = await sendCrmGifts(d);
		expect(second.due).toBe(0);
		expect(ops("webBirthdayGiftFailed")).toHaveLength(1);
		// Six hours later it is back: a new round sends it again and, failing, reports with a new key.
		const f = crm.state.giftFailures.get(gift(1).code);
		if (f) f.retryAt = new Date(Date.now() - 1000).toISOString();
		await sendCrmGifts(d);
		expect(tries.filter((c) => c === gift(1).code)).toHaveLength(2);
		const reports = ops("webBirthdayGiftFailed");
		expect(reports).toHaveLength(2);
		expect(reports[0].headers["idempotency-key"]).not.toBe(
			reports[1].headers["idempotency-key"],
		);
		expect(crm.state.giftFailures.get(gift(1).code)?.failures).toBe(2);
		noPersonalData(first);
	});

	it("third round: the CRM stops listing it (staff's 'Cần nhắn'); the website sends nothing more", async () => {
		crm.state.outbox = [gift(1)];
		let calls = 0;
		const d = deps({
			zalo: async () => {
				calls++;
				throw new Error("ZNS_DOWN");
			},
		});
		for (let round = 0; round < 4; round++) {
			await sendCrmGifts(d);
			const f = crm.state.giftFailures.get(gift(1).code);
			if (f?.retryAt) f.retryAt = new Date(Date.now() - 1000).toISOString();
		}
		expect(calls).toBe(3);
		expect(crm.state.giftFailures.get(gift(1).code)).toEqual({
			failures: 3,
			retryAt: undefined,
		});
		expect(ops("webMarkCouponGiven")).toHaveLength(0);
	});

	it("report not answered → resent with the same key on the next run, counted once, message not resent", async () => {
		crm.state.outbox = [gift(1)];
		let calls = 0;
		const d = deps({
			zalo: async () => {
				calls++;
				throw new Error("ZNS_DOWN");
			},
		});
		crm.script("webBirthdayGiftFailed", {
			kind: "error",
			status: 503,
			error: "retry_later",
		});
		const first = await sendCrmGifts(d);
		expect(first.failed).toContain(`GIFT_FAILED ${gift(1).code} retry_later`);
		expect(first.reportedFailed).toBe(0);
		const second = await sendCrmGifts(d);
		expect(second.reportedFailed).toBe(1);
		expect(calls).toBe(1);
		const reports = ops("webBirthdayGiftFailed");
		expect(reports).toHaveLength(2);
		expect(reports[0].headers["idempotency-key"]).toBe(
			reports[1].headers["idempotency-key"],
		);
		expect(crm.state.giftFailures.get(gift(1).code)?.failures).toBe(1);
	});

	it("CRM counted it but the answer was lost → the same key gets the stored answer; back in the list → next round", async () => {
		crm.state.outbox = [gift(1)];
		let calls = 0;
		const d = deps({
			zalo: async () => {
				calls++;
				throw new Error("ZNS_DOWN");
			},
		});
		crm.script("webBirthdayGiftFailed", { kind: "lose-answer" });
		await sendCrmGifts(d);
		expect(crm.state.giftFailures.get(gift(1).code)?.failures).toBe(1);
		// Held back: nothing happens meanwhile.
		await sendCrmGifts(d);
		expect(ops("webBirthdayGiftFailed")).toHaveLength(1);
		const f = crm.state.giftFailures.get(gift(1).code);
		if (f) f.retryAt = new Date(Date.now() - 1000).toISOString();
		await sendCrmGifts(d);
		const reports = ops("webBirthdayGiftFailed");
		// Resend of round 1 (stored answer, not counted again), then round 2 after the new try failed.
		expect(reports).toHaveLength(3);
		expect(reports[1].headers["idempotency-key"]).toBe(
			reports[0].headers["idempotency-key"],
		);
		expect(reports[2].headers["idempotency-key"]).not.toBe(
			reports[0].headers["idempotency-key"],
		);
		expect(calls).toBe(2);
		expect(crm.state.giftFailures.get(gift(1).code)?.failures).toBe(2);
	});

	it("no sender configured (off) counts as not reached; a send cut off half way is never reported", async () => {
		crm.state.outbox = [gift(1), gift(2)];
		store.setKv(
			`${GIFT_PREFIX}${gift(2).code}`,
			JSON.stringify({
				amount: 100_000,
				minOrder: 500_000,
				validTo: Date.parse(gift(2).validTo),
				zalo: "sending",
				mail: null,
				given: false,
			}),
		);
		const run = await sendCrmGifts(deps({}));
		expect(run.reportedFailed).toBe(1);
		expect(ops("webBirthdayGiftFailed").map((r) => r.params.code)).toEqual([
			gift(1).code,
		]);
	});

	it("a code the CRM does not know (404): the report is no longer pending (not resent with its key)", async () => {
		crm.state.outbox = [gift(1)];
		crm.script("webBirthdayGiftFailed", {
			kind: "error",
			status: 404,
			error: "not_found",
		});
		const run = await sendCrmGifts(
			deps({
				zalo: async () => {
					throw new Error("ZNS_DOWN");
				},
			}),
		);
		expect(run.failed).toContain(`GIFT_FAILED ${gift(1).code} not_found`);
		const state = JSON.parse(store.kv(`${GIFT_PREFIX}${gift(1).code}`) ?? "{}");
		expect(state.failPending).toBe(false);
	});

	it("given already (staff gave it): the failure answer says so and the website stops", async () => {
		crm.state.outbox = [gift(1)];
		crm.script("webBirthdayGiftFailed", {
			kind: "reply",
			reply: {
				status: 200,
				body: { code: gift(1).code, failures: 0, given: true },
			},
		});
		await sendCrmGifts(
			deps({
				zalo: async () => {
					throw new Error("ZNS_DOWN");
				},
			}),
		);
		const state = JSON.parse(store.kv(`${GIFT_PREFIX}${gift(1).code}`) ?? "{}");
		expect(state.given).toBe(true);
		// Given: the failed channel is not opened for another round.
		expect(state.zalo).toBe("failed:ZNS_DOWN");
	});

	it("Zalo sent, email cut off half way → still marked given (the customer has the gift), never reported", async () => {
		crm.state.outbox = [gift(1, { mail: true })];
		store.setKv(
			`${GIFT_PREFIX}${gift(1).code}`,
			JSON.stringify({
				amount: 100_000,
				minOrder: 500_000,
				validTo: Date.parse(gift(1).validTo),
				zalo: "sent",
				mail: "sending",
				given: false,
			}),
		);
		const sent: string[] = [];
		const run = await sendCrmGifts(
			deps({
				zalo: async (g: GiftToSend) => void sent.push(g.code),
				mail: async (g: GiftToSend) => void sent.push(g.code),
			}),
		);
		expect(sent).toEqual([]);
		expect(run.given).toBe(1);
		expect(crm.state.given.has(gift(1).code)).toBe(true);
		expect(ops("webBirthdayGiftFailed")).toHaveLength(0);
	});

	it("the next round's key follows the CRM's count", async () => {
		crm.state.outbox = [gift(1)];
		crm.state.giftFailures.set(gift(1).code, {
			failures: 1,
			retryAt: new Date(Date.now() - 1000).toISOString(),
		});
		await sendCrmGifts(
			deps({
				zalo: async () => {
					throw new Error("ZNS_DOWN");
				},
			}),
		);
		const state = JSON.parse(store.kv(`${GIFT_PREFIX}${gift(1).code}`) ?? "{}");
		expect(state.failures).toBe(2);
	});
});
