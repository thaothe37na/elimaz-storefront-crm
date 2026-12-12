// Birthday gifts with the CRM (Task 213 as changed by Task 450/468, QĐ40), against the fake CRM: the form goes to the
// CRM (queued while it is down), the stop link goes to the CRM, the CRM's gifts are sent once per channel and marked
// given, the website never picks customers or makes codes in crm mode, and the voucher box shows a gift it sent.
// Export/import of still-valid website codes (scripts) are at the end. [WB05]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	checkItems,
	importBirthdayCodes,
	type PostImport,
} from "../../../scripts/import-birthday-codes-to-crm";
import { exportBirthdayCodes } from "../../../scripts/export-birthday-codes";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { DEFAULT_GIFT_SETTINGS, vnDay } from "../birthday/rules";
import type { GiftToSend } from "../birthday/send";
import {
	birthdays,
	birthdayView,
	crmGiftHint,
	runGiftsNow,
	saveBirthday,
	stopBirthdayAny,
} from "../birthday/service";
import { openBirthdays } from "../birthday/store";
import {
	GIFT_PREFIX,
	pushBirthdays,
	queueRegistration,
	queueStop,
	STOP_QUEUE_MAX,
	sendCrmGifts,
} from "./birthdays";
import { type CrmSchemas, createCrmClient } from "./client";
import { LEGACY_SOURCE } from "../../features/checkout/legacy-source";

const PHONE = "0912345678";
const recipient = { name: "Nguyễn Thị Lan", mobile: PHONE };
const ENV = [
	"COMMERCE_SOURCE",
	"CRM_API_URL",
	"CRM_SERVICE_KEY",
	"COMMERCE_MODE",
];

function gift(
	o: Partial<CrmSchemas["WebBirthdayOutboxItem"]> = {},
): CrmSchemas["WebBirthdayOutboxItem"] {
	const now = Date.now();
	return {
		customerId: "c0570000-0000-4000-8000-000000000001",
		code: "SNAB12CD",
		fullName: "Nguyễn Thị Lan",
		phone: "+84912345678",
		email: "lan@example.com",
		day: 30,
		month: 11,
		zalo: true,
		mail: true,
		amount: 100_000,
		minOrder: 500_000,
		validFrom: new Date(now - 3_600_000).toISOString(),
		validTo: new Date(now + 10 * 86_400_000).toISOString(),
		birthdayIn: 5,
		stopToken: "St0pT0kenSt0pT0kenSt0pT0ken12",
		...o,
	};
}

describe("birthdays through the CRM", () => {
	let crm: FakeCrm;
	let dir: string;
	let saved: Record<string, string | undefined>;
	let logs: string[];
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-birthday-"));
		saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
		process.env.COMMERCE_SOURCE = "crm";
		process.env.CRM_API_URL = crm.url;
		process.env.CRM_SERVICE_KEY = crm.serviceKey;
		// An old environment may still carry the removed switch (Task 222): crm mode must not care.
		process.env.COMMERCE_MODE = LEGACY_SOURCE;
		birthdays(dir).saveSettings({ ...DEFAULT_GIFT_SETTINGS, enabled: true });
		// Task 213d: in crm mode the form goes by the CRM's settings (its default is off).
		crm.state.birthdaySettings.enabled = true;
		logs = [];
		for (const level of ["log", "warn", "error", "info"] as const)
			vi.spyOn(console, level).mockImplementation((...a: unknown[]) => {
				logs.push(a.map(String).join(" "));
			});
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		for (const [k, v] of Object.entries(saved))
			if (v === undefined) delete process.env[k];
			else process.env[k] = v;
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const client = () =>
		createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
			timeoutMs: 400,
		});
	const ops = (operation: string) =>
		crm.requests.filter((r) => r.operation === operation);
	/** The form's own send runs in the background: wait until the queue is empty (or 2 s). */
	const settle = async (ms = 2000) => {
		const until = Date.now() + ms;
		while (birthdays(dir).kvPrefix("crm-reg:").length && Date.now() < until)
			await new Promise((r) => setTimeout(r, 10));
	};

	describe("the birthday form → webRegisterBirthday", () => {
		it("a new birthday is sent to the CRM (one key per phone); one saved before the switch is not", async () => {
			const store = birthdays(dir);
			store.save({
				phone: "0987654321",
				name: "Khách cũ",
				email: null,
				day: 1,
				month: 2,
				zalo: true,
				mail: false,
				orderRef: "ELZ-0",
				now: Date.now() - 86_400_000,
			});
			await saveBirthday(
				{ name: "Khách cũ", mobile: "0987654321" },
				"ELZ-1",
				{ day: 1, month: 2, zalo: true, mail: false },
				dir,
			);
			await saveBirthday(
				recipient,
				"ELZ-2",
				{ day: 30, month: 11, zalo: true, mail: false },
				dir,
			);
			await settle();
			const sent = ops("webRegisterBirthday");
			expect(sent).toHaveLength(1);
			expect(sent[0].body).toEqual({
				phone: PHONE,
				fullName: "Nguyễn Thị Lan",
				day: 30,
				month: 11,
				zalo: true,
				mail: false,
			});
			expect(sent[0].headers["idempotency-key"]).toMatch(/^[0-9a-f]{64}$/);
			expect(crm.state.birthdays.get(PHONE)).toMatchObject({
				day: 30,
				month: 11,
			});
			expect(store.kvPrefix("crm-reg:")).toEqual([]);
			// The phone never reaches a log.
			expect(logs.join("\n")).not.toContain(PHONE);
		});

		it("CRM down → kept; the next gift run sends it once", async () => {
			// The card was shown (settings held) before the CRM stopped.
			await birthdayView(recipient, dir);
			crm.down();
			await saveBirthday(
				recipient,
				"ELZ-2",
				{ day: 30, month: 11, zalo: true, mail: false },
				dir,
			);
			await new Promise((r) => setTimeout(r, 200));
			expect(birthdays(dir).kvPrefix("crm-reg:")).toHaveLength(1);
			crm.up();
			const run = await runGiftsNow(dir);
			expect(run.failed).toEqual([]);
			expect(ops("webRegisterBirthday")).toHaveLength(1);
			expect(birthdays(dir).kvPrefix("crm-reg:")).toEqual([]);
			await runGiftsNow(dir);
			expect(ops("webRegisterBirthday")).toHaveLength(1);
		});

		it("a key or permission problem (401/403) keeps the registration and the stop for the next run", async () => {
			const store = birthdays(dir);
			queueRegistration(store, {
				phone: PHONE,
				name: "Lan",
				day: 1,
				month: 1,
				zalo: true,
				mail: false,
				email: null,
			});
			queueStop(store, "St0pT0kenSt0pT0kenSt0pT0ken12");
			crm.script("webRegisterBirthday", {
				kind: "error",
				status: 401,
				error: "unauthenticated",
			});
			crm.script("webBirthdayStop", {
				kind: "error",
				status: 403,
				error: "forbidden",
			});
			const r = await pushBirthdays(client(), store);
			expect(r.waiting).toBe(2);
			expect(store.kvPrefix("crm-reg:")).toHaveLength(1);
			expect(store.kvPrefix("crm-stop:")).toHaveLength(1);
			await pushBirthdays(client(), store);
			expect(crm.state.birthdays.has(PHONE)).toBe(true);
			expect(store.kvPrefix("crm-reg:")).toEqual([]);
			// The stop code is unknown to the fake CRM (404 not_found): dropped.
			expect(store.kvPrefix("crm-stop:")).toEqual([]);
		});

		it("the stop queue has a ceiling (the link needs no sign-in)", () => {
			const store = birthdays(dir);
			for (let i = 0; i < STOP_QUEUE_MAX; i++)
				expect(queueStop(store, `token-${String(i).padStart(20, "0")}`)).toBe(
					true,
				);
			expect(queueStop(store, "one-more-token-000000000")).toBe(false);
			expect(queueStop(store, `token-${"0".repeat(20)}`)).toBe(true);
		});

		it("refused for good (invalid_phone) → dropped, the CRM's code reported", async () => {
			const store = openBirthdays(dir);
			queueRegistration(store, {
				phone: "123",
				name: "x",
				day: 1,
				month: 1,
				zalo: true,
				mail: false,
				email: null,
			});
			const r = await pushBirthdays(client(), store);
			expect(r.refused).toEqual(["REGISTER invalid_phone"]);
			expect(store.kvPrefix("crm-reg:")).toEqual([]);
			store.close();
		});
	});

	describe("the gift run in crm mode", () => {
		it("never picks customers or makes codes on the website (no batch, no own codes), only the CRM's outbox", async () => {
			const store = birthdays(dir);
			store.save({
				phone: PHONE,
				name: "Lan",
				email: null,
				day: 30,
				month: 11,
				zalo: true,
				mail: false,
				orderRef: "ELZ-1",
				now: Date.now() - 200 * 86_400_000,
			});
			const run = await runGiftsNow(dir);
			expect(run.failed).toEqual([]);
			expect(run.given).toBe(0);
			expect(store.allSaved()).toHaveLength(1);
			expect(store.giftsBetween(0, 1e6)).toEqual([]);
			expect(ops("webBirthdayOutbox")).toHaveLength(1);
			expect(ops("webCreateBirthdayBatch")).toHaveLength(0);
		});

		it("crm mode without CRM settings: nothing given at all (fail closed)", async () => {
			delete process.env.CRM_SERVICE_KEY;
			const run = await runGiftsNow(dir);
			expect(run.failed).toEqual(["CRM_SETTINGS_MISSING"]);
			expect(crm.requests).toHaveLength(0);
		});

		it("sends each wanted channel once, then marks the code given; given leaves the outbox", async () => {
			crm.state.outbox = [gift()];
			const sent: { channel: string; g: GiftToSend }[] = [];
			const senders = {
				zalo: async (g: GiftToSend) => void sent.push({ channel: "zalo", g }),
				mail: async (g: GiftToSend) => void sent.push({ channel: "mail", g }),
			};
			const store = birthdays(dir);
			const deps = {
				client: client(),
				store,
				senders,
				origin: "https://elimaz.com.vn",
				now: Date.now(),
			};
			const run = await sendCrmGifts(deps);
			expect(run).toMatchObject({
				due: 1,
				given: 1,
				sent: { zalo: 1, mail: 1 },
			});
			expect(sent[0].g).toMatchObject({
				name: "Nguyễn Thị Lan",
				phone: PHONE,
				code: "SNAB12CD",
				amount: 100_000,
				minOrder: 500_000,
				validTo: vnDay(Date.parse(gift().validTo) - 1),
				link: "https://elimaz.com.vn/?qua=SNAB12CD",
				stopLink:
					"https://elimaz.com.vn/huy-nhan-tin?qua=St0pT0kenSt0pT0kenSt0pT0ken12",
			});
			expect(crm.state.given.has("SNAB12CD")).toBe(true);
			await sendCrmGifts(deps);
			expect(sent).toHaveLength(2);
			expect(ops("webMarkCouponGiven")).toHaveLength(1);
		});

		it("a send cut off half way (marked 'sending') is never sent again nor marked given", async () => {
			crm.state.outbox = [gift({ mail: false })];
			const store = birthdays(dir);
			store.setKv(
				`${GIFT_PREFIX}SNAB12CD`,
				JSON.stringify({
					amount: 100_000,
					minOrder: 500_000,
					validTo: Date.parse(gift().validTo),
					zalo: "sending",
					mail: null,
					given: false,
				}),
			);
			const sent: string[] = [];
			const run = await sendCrmGifts({
				client: client(),
				store,
				senders: { zalo: async (g: GiftToSend) => void sent.push(g.code) },
				origin: "https://elimaz.com.vn",
				now: Date.now(),
			});
			expect(sent).toEqual([]);
			expect(run.given).toBe(0);
		});

		it("a gift already past its end is not sent", async () => {
			crm.state.outbox = [
				gift({ validTo: new Date(Date.now() - 1000).toISOString() }),
			];
			const sent: string[] = [];
			const run = await sendCrmGifts({
				client: client(),
				store: birthdays(dir),
				senders: { zalo: async (g: GiftToSend) => void sent.push(g.code) },
				origin: "https://elimaz.com.vn",
				now: Date.now(),
			});
			expect(run.due).toBe(0);
			expect(sent).toEqual([]);
		});

		it("the 'given' answer lost → next run marks it again, never resends the message", async () => {
			crm.state.outbox = [gift()];
			const sent: string[] = [];
			const deps = {
				client: client(),
				store: birthdays(dir),
				senders: { zalo: async (g: GiftToSend) => void sent.push(g.code) },
				origin: "https://elimaz.com.vn",
				now: Date.now(),
			};
			crm.script("webMarkCouponGiven", {
				kind: "error",
				status: 503,
				error: "retry_later",
			});
			const first = await sendCrmGifts(deps);
			expect(first.given).toBe(0);
			expect(first.failed).toEqual(["GIVEN SNAB12CD retry_later"]);
			const second = await sendCrmGifts(deps);
			expect(second.given).toBe(1);
			expect(sent).toEqual(["SNAB12CD"]);
		});

		it("no channel reached the customer → not marked given, reported failed once, not retried while the CRM holds it back", async () => {
			crm.state.outbox = [gift({ mail: false })];
			let calls = 0;
			const deps = {
				client: client(),
				store: birthdays(dir),
				senders: {
					zalo: async () => {
						calls++;
						throw new Error("ZNS_DOWN");
					},
				},
				origin: "https://elimaz.com.vn",
				now: Date.now(),
			};
			const run = await sendCrmGifts(deps);
			expect(run.failed).toEqual(["ZALO SNAB12CD ZNS_DOWN"]);
			expect(run.reportedFailed).toBe(1);
			await sendCrmGifts(deps);
			expect(calls).toBe(1);
			expect(ops("webMarkCouponGiven")).toHaveLength(0);
			expect(ops("webBirthdayGiftFailed")).toHaveLength(1);
			expect(crm.state.giftFailures.get("SNAB12CD")?.failures).toBe(1);
		});

		it("an outbox the CRM did not answer is reported, nothing sent", async () => {
			crm.down();
			const run = await sendCrmGifts({
				client: client(),
				store: birthdays(dir),
				senders: {},
				origin: "https://elimaz.com.vn",
				now: Date.now(),
			});
			expect(run.failed[0]).toMatch(/^OUTBOX /);
		});
	});

	describe("the stop link → webBirthdayStop", () => {
		it("a CRM stop code stops at the CRM; down → queued and sent on the next run; unknown → false", async () => {
			crm.state.birthdays.set(PHONE, {
				phone: PHONE,
				fullName: "Lan",
				day: 1,
				month: 1,
				zalo: true,
				mail: false,
				stopToken: "St0pT0kenSt0pT0kenSt0pT0ken12",
			});
			expect(await stopBirthdayAny("St0pT0kenSt0pT0kenSt0pT0ken12", dir)).toBe(
				true,
			);
			expect(crm.state.birthdays.get(PHONE)?.stoppedAt).toBeTruthy();
			expect(await stopBirthdayAny("UnknownUnknownUnknown1", dir)).toBe(false);
			crm.state.birthdays.set("0911111111", {
				phone: "0911111111",
				fullName: "Hoa",
				day: 2,
				month: 2,
				zalo: true,
				mail: false,
				stopToken: "AnotherStopTokenAnother1",
			});
			crm.down();
			expect(await stopBirthdayAny("AnotherStopTokenAnother1", dir)).toBe(true);
			crm.up();
			await runGiftsNow(dir);
			expect(crm.state.birthdays.get("0911111111")?.stoppedAt).toBeTruthy();

			expect(birthdays(dir).kvPrefix("crm-stop:")).toEqual([]);
		});

		it("a website stop code from before the switch still stops the website's own row", async () => {
			const { row } = birthdays(dir).save({
				phone: PHONE,
				name: "Lan",
				email: null,
				day: 1,
				month: 1,
				zalo: true,
				mail: false,
				orderRef: "ELZ-1",
				now: Date.now(),
			});
			expect(await stopBirthdayAny(row.stop_token, dir)).toBe(true);
			expect(birthdays(dir).get(PHONE)?.stopped_at).toBeTruthy();
		});
	});

	it("the voucher box hint: only a code this website sent, only while it works", async () => {
		const store = birthdays(dir);
		const now = Date.now();
		store.setKv(
			`${GIFT_PREFIX}SNAB12CD`,
			JSON.stringify({
				amount: 100_000,
				minOrder: 500_000,
				validTo: now + 1000,
				zalo: "sent",
				mail: null,
				given: true,
			}),
		);
		expect(crmGiftHint("snab12cd", dir, now)).toEqual({
			amount: 100_000,
			minOrder: 500_000,
		});
		expect(crmGiftHint("SNAB12CD", dir, now + 1000)).toBeUndefined();
		expect(crmGiftHint("OTHER", dir, now)).toBeUndefined();
	});
});

describe("still-valid website birthday codes → CRM (scripts)", () => {
	const DAY = 86_400_000;
	it("export: 3 valid, 1 expired, 1 used → 4 (the used one with used: true), CRM shape", () => {
		const dir = mkdtempSync(join(tmpdir(), "crm-export-"));
		try {
			const store = openBirthdays(dir);
			const now = Date.UTC(2026, 10, 25, 5);
			const today = vnDay(now);
			store.saveBatch({
				key: "b1",
				batch_id: "77",
				name: "Quà sinh nhật web 20/11/2026 – hạn 30/11/2026",
				count: 5,
				amount: 100_000,
				min_order: 500_000,
				valid_from: today - 5,
				valid_to: today + 5,
				created_at: now - 5 * DAY,
			});
			const add = (phone: string, code: string, validTo: number) =>
				store.assign({
					phone,
					year: 2026,
					batchKey: "b1",
					amount: 100_000,
					minOrder: 500_000,
					validFrom: today - 5,
					validTo,
					now: now - 5 * DAY,
				});
			store.addCodes("b1", ["SN0001", "SN0002", "SN0003", "SN0004", "SN0005"]);
			add("0900000001", "SN0001", today + 5);
			add("0900000002", "SN0002", today);
			add("0900000003", "SN0003", today + 1);
			add("0900000004", "SN0004", today - 1);
			const used = add("0900000005", "SN0005", today + 5);
			if (!used) throw new Error("no code");
			store.markUsed(used.code, "ELZ-9", now - DAY);
			store.close();
			const items = exportBirthdayCodes(join(dir, "birthday.sqlite"), now);
			expect(items).toHaveLength(4);
			expect(items.filter((i) => i.used).map((i) => i.code)).toEqual([
				used.code,
			]);
			const one = items.find((i) => !i.used) as (typeof items)[number];
			expect(one).toMatchObject({
				discountKind: "fixed",
				value: 100_000,
				minSubtotal: 500_000,
				batchName: "Quà sinh nhật web 20/11/2026 – hạn 30/11/2026",
			});
			// Last usable day → the CRM's "stops working at 0:00 Vietnam time the day after".
			const last = items.find((i) => i.validTo.startsWith("2026-11-25T17"));
			expect(last).toBeTruthy();
			// Task 213b: each code goes bound to the phone it was given to (CRM Task 491); no name leaves.
			expect(
				Object.fromEntries(items.map((i) => [i.code, i.boundPhone])),
			).toEqual({
				SN0001: "0900000001",
				SN0002: "0900000002",
				SN0003: "0900000003",
				SN0005: "0900000005",
			});
			expect(Object.keys(one).sort()).not.toContain("name");
			expect(checkItems({ items })).toHaveLength(4);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	const item = (n: number) => ({
		code: `SN${String(n).padStart(5, "0")}`,
		discountKind: "fixed" as const,
		value: 100_000,
		validFrom: "2026-11-20T00:00:00+07:00",
		validTo: "2026-12-01T00:00:00+07:00",
		boundPhone: `09${String(n).padStart(8, "0")}`,
	});

	it("dry run sends nothing; apply sends batches of 500 with a stable key; a rerun skips", async () => {
		const crm = await startFakeCrm();
		try {
			const post: PostImport = async (body, key) => {
				const r = await createCrmClient({
					baseUrl: crm.url,
					serviceKey: crm.serviceKey,
				}).post<CrmSchemas["WebCouponImportReport"]>(
					"/api/v1/web/coupons/import",
					body,
					{ idempotencyKey: key },
				);
				return r.ok && r.data
					? { ok: true, data: r.data }
					: {
							ok: false,
							status: !r.ok && r.kind === "final" ? r.status : 0,
							error: r.ok
								? "empty"
								: r.kind === "unreachable"
									? r.cause
									: r.error,
						};
			};
			const items = Array.from({ length: 501 }, (_, i) => item(i));
			const lines: string[] = [];
			const dry = await importBirthdayCodes(items, {
				apply: false,
				post,
				log: (l) => lines.push(l),
			});
			expect(dry).toMatchObject({ batches: 2, sent: 0, inserted: 0 });
			expect(crm.requests).toHaveLength(0);
			expect(lines).toEqual([
				"Batch 1/2: 500 codes (dry run, not sent)",
				"Batch 2/2: 1 codes (dry run, not sent)",
			]);
			const applied = await importBirthdayCodes(items, { apply: true, post });
			expect(applied).toMatchObject({ batches: 2, sent: 2, inserted: 501 });
			const sizes = crm.requests.map(
				(r) => (r.body as { items: unknown[] }).items.length,
			);
			expect(sizes).toEqual([500, 1]);
			// One code already at the CRM with other terms → reported, not changed.
			crm.state.imported.set("SN00000", { ...item(0), value: 50_000 });
			const again = await importBirthdayCodes(items, { apply: true, post });
			expect(again.conflicts).toEqual(["SN00000"]);
			expect(again.skipped).toBe(500);
		} finally {
			await crm.close();
		}
	});

	it("a bad file is refused before anything is sent; busy → same batch, same key", async () => {
		expect(() => checkItems({ items: [item(1), item(1)] })).toThrow("twice");
		expect(() => checkItems({ items: [{ ...item(1), value: 0 }] })).toThrow(
			"value",
		);
		const keys: string[] = [];
		let n = 0;
		const post: PostImport = async (_b, key) => {
			keys.push(key);
			return n++ === 0
				? { ok: false, status: 503, error: "retry_later", retryAfterMs: 1 }
				: { ok: true, data: { inserted: 1, skipped: 0, conflicts: [] } };
		};
		const r = await importBirthdayCodes([item(1)], {
			apply: true,
			post,
			sleep: async () => {},
		});
		expect(r.inserted).toBe(1);
		expect(keys[0]).toBe(keys[1]);
		await expect(
			importBirthdayCodes([item(1)], {
				apply: true,
				post: async () => ({ ok: false, status: 400, error: "invalid_input" }),
			}),
		).rejects.toThrow("not imported: 400 invalid_input");
	});
});
