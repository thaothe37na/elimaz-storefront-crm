// Task 213d (CRM Task 512): in crm mode the birthday gift card goes by the CRM's settings (webBirthdaySettings), not
// the website's. Against the fake CRM: the CRM's numbers, 304 keeps the copy, CRM failing with/without a copy, off,
// fields the website does not know. The fixture path keeps the website's settings.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { DEFAULT_GIFT_SETTINGS } from "../birthday/rules";
import {
	BirthdayError,
	birthdays,
	birthdayView,
	declineBirthday,
	saveBirthday,
} from "../birthday/service";
import {
	BIRTHDAY_SETTINGS_RETRY_MS,
	BIRTHDAY_SETTINGS_TTL_MS,
	createCrmBirthdaySettings,
} from "./birthday-settings";
import { createCrmClient } from "./client";
import { LEGACY_SOURCE } from "../../features/checkout/legacy-source";

const PHONE = "0912345678";
const recipient = { name: "Nguyễn Thị Lan", mobile: PHONE };
const ENV = [
	"COMMERCE_SOURCE",
	"CRM_API_URL",
	"CRM_SERVICE_KEY",
	"COMMERCE_MODE",
];
const CRM_ON = {
	enabled: true,
	amount: 120_000,
	minOrder: 400_000,
	daysBefore: 5,
	validDays: 21,
	minLeadDays: 10,
};

describe("birthday gift settings from the CRM", () => {
	let crm: FakeCrm;
	let dir: string;
	let saved: Record<string, string | undefined>;
	let t: number;
	const ops = () =>
		crm.requests.filter((r) => r.operation === "webBirthdaySettings");
	const reader = () =>
		createCrmBirthdaySettings({
			client: createCrmClient({
				baseUrl: crm.url,
				serviceKey: crm.serviceKey,
				timeoutMs: 300,
			}),
			now: () => t,
		});

	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-gift-settings-"));
		saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
		t = 1_800_000_000_000;
		crm.state.birthdaySettings = { ...CRM_ON };
		// The website's own settings differ on every number: a card showing them would fail the checks below.
		birthdays(dir).saveSettings({ ...DEFAULT_GIFT_SETTINGS, enabled: true });
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		for (const [k, v] of Object.entries(saved))
			if (v === undefined) delete process.env[k];
			else process.env[k] = v;
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});

	describe("reader (createCrmBirthdaySettings)", () => {
		it("the CRM's numbers; kept 60 s; then If-None-Match, a 304 keeps the copy", async () => {
			const r = reader();
			expect(await r.get()).toEqual(CRM_ON);
			expect(await r.get()).toEqual(CRM_ON);
			expect(ops()).toHaveLength(1);
			expect(ops()[0].headers["if-none-match"]).toBeUndefined();
			t += BIRTHDAY_SETTINGS_TTL_MS;
			expect(await r.get()).toEqual(CRM_ON);
			expect(ops()).toHaveLength(2);
			expect(ops()[1].headers["if-none-match"]).toMatch(/^"[0-9a-f]{64}"$/);
			// Staff change the settings in the CRM: the next ask (after 60 s) gets the new numbers.
			crm.state.birthdaySettings = { ...CRM_ON, amount: 200_000 };
			t += BIRTHDAY_SETTINGS_TTL_MS;
			expect((await r.get())?.amount).toBe(200_000);
		});

		it("a 304 answer really keeps the held copy (not a re-read)", async () => {
			const r = reader();
			await r.get();
			crm.script("webBirthdaySettings", {
				kind: "reply",
				reply: { status: 304 },
			});
			t += BIRTHDAY_SETTINGS_TTL_MS;
			expect(await r.get()).toEqual(CRM_ON);
		});

		it("CRM failing with a copy held → the copy; not asked again for 15 s", async () => {
			const r = reader();
			await r.get();
			crm.down();
			t += BIRTHDAY_SETTINGS_TTL_MS;
			expect(await r.get()).toEqual(CRM_ON);
			crm.up();
			crm.script("webBirthdaySettings", {
				kind: "error",
				status: 503,
				error: "retry_later",
			});
			t += BIRTHDAY_SETTINGS_RETRY_MS;
			const before = ops().length;
			expect(await r.get()).toEqual(CRM_ON);
			expect(ops()).toHaveLength(before + 1);
			t += BIRTHDAY_SETTINGS_RETRY_MS - 1;
			expect(await r.get()).toEqual(CRM_ON);
			expect(ops()).toHaveLength(before + 1);
			t += 1;
			crm.state.birthdaySettings = { ...CRM_ON, amount: 90_000 };
			expect((await r.get())?.amount).toBe(90_000);
		});

		it("CRM failing with nothing held → null (down, 500, timeout, unusable answer)", async () => {
			crm.down();
			const r = reader();
			expect(await r.get()).toBeNull();
			crm.up();
			for (const step of [
				{ kind: "error", status: 500, error: "internal" },
				{ kind: "hang" },
				{ kind: "reply", reply: { status: 200, body: { enabled: true } } },
				{
					kind: "reply",
					reply: { status: 200, body: { ...CRM_ON, amount: "120000" } },
				},
				{
					kind: "reply",
					reply: { status: 200, body: { ...CRM_ON, amount: 5 } },
				},
				// 304 to a request without If-None-Match: nothing to keep.
				{ kind: "reply", reply: { status: 304 } },
			] as const) {
				crm.script("webBirthdaySettings", step);
				t += BIRTHDAY_SETTINGS_RETRY_MS;
				expect(await r.get()).toBeNull();
			}
		});

		it("an unusable answer after a good one keeps the good copy", async () => {
			const r = reader();
			await r.get();
			crm.script("webBirthdaySettings", {
				kind: "reply",
				reply: { status: 200, body: { ...CRM_ON, validDays: 0 } },
			});
			t += BIRTHDAY_SETTINGS_TTL_MS;
			expect(await r.get()).toEqual(CRM_ON);
		});

		it("fields the website does not know are ignored, not refused", async () => {
			crm.state.birthdaySettings = {
				...CRM_ON,
				version: 3,
				updatedBy: "c0570000-0000-4000-8000-000000000009",
				updatedByName: "Nhân viên",
				channels: { zalo: true },
			};
			const got = await reader().get();
			expect(got).toEqual(CRM_ON);
			expect(Object.keys(got ?? {}).sort()).toEqual(Object.keys(CRM_ON).sort());
		});

		it("requests at the same moment share one ask", async () => {
			const r = reader();
			const all = await Promise.all([r.get(), r.get(), r.get()]);
			expect(all).toEqual([CRM_ON, CRM_ON, CRM_ON]);
			expect(ops()).toHaveLength(1);
		});
	});

	describe("order result card in crm mode (birthdayView, saveBirthday)", () => {
		const crmMode = () => {
			process.env.COMMERCE_SOURCE = "crm";
			process.env.CRM_API_URL = crm.url;
			process.env.CRM_SERVICE_KEY = crm.serviceKey;
			// An old environment may still carry the removed switch (Task 222): it changes nothing.
			process.env.COMMERCE_MODE = LEGACY_SOURCE;
		};

		it("the card shows the CRM's amount, minimum order and days, not the website's", async () => {
			crmMode();
			const logs: string[] = [];
			for (const level of ["log", "warn", "error", "info"] as const)
				vi.spyOn(console, level).mockImplementation((...a: unknown[]) => {
					logs.push(a.map(String).join(" "));
				});
			expect(await birthdayView(recipient, dir)).toMatchObject({
				state: "ask",
				amount: 120_000,
				minOrder: 400_000,
				daysBefore: 5,
				validDays: 21,
			});
			// The "saved" line uses the CRM's daysBefore/minLeadDays as well. Saved 27/11/2026 for 30/12 (33 days on):
			// CRM 5 days before, lead 10 → "25/12" this year; the website's 7/30 would say "23/12".
			const view = await saveBirthday(
				recipient,
				"ELZ-1",
				{ day: 30, month: 12, zalo: true, mail: false },
				dir,
				Date.UTC(2026, 10, 27, 5),
			);
			expect(view).toMatchObject({
				state: "saved",
				amount: 120_000,
				firstSend: "25/12",
				nextYear: false,
			});
			// minLeadDays from the CRM too: 20 days ahead is enough for the CRM's 10 (the website's 30 would wait a year).
			const late = await saveBirthday(
				{ name: "Trần Văn Minh", mobile: "0987654321" },
				"ELZ-2",
				{ day: 17, month: 12, zalo: true, mail: false },
				dir,
				Date.UTC(2026, 10, 27, 5),
			);
			expect(late).toMatchObject({ state: "saved", nextYear: false });
			expect(logs.join("\n")).not.toContain(crm.serviceKey);
		});

		// Seen on the test site 29/12/2026: the year is that of the sending day, not of the birthday.
		it.each([
			// Lead 30, sent 7 days before: 26/12 of this very year.
			[{ minLeadDays: 30, daysBefore: 7 }, "2026-12-01", "26/12", false],
			// Lead 0: the usual sending day (26/12) has passed, the CRM gives it on the day of saving.
			[{ minLeadDays: 0, daysBefore: 7 }, "2026-12-29", "29/12", false],
			[{ minLeadDays: 0, daysBefore: 7 }, "2027-01-02", "2/1", false],
			// Too late for this birthday: the gift of the next one goes out on 26/12/2027.
			[{ minLeadDays: 30, daysBefore: 7 }, "2026-12-29", "26/12/2027", true],
			// Sent in January itself.
			[{ minLeadDays: 0, daysBefore: 0 }, "2026-12-29", "2/1/2027", true],
		])(
			"born 2/1, %o, saved %s → sent %s",
			async (days, saved, firstSend, nextYear) => {
				crmMode();
				crm.state.birthdaySettings = { ...CRM_ON, ...days };
				expect(
					await saveBirthday(
						recipient,
						"ELZ-1",
						{ day: 2, month: 1, zalo: true, mail: false },
						dir,
						Date.parse(`${saved}T10:00:00+07:00`),
					),
				).toMatchObject({ state: "saved", firstSend, nextYear });
			},
		);

		it("CRM off (enabled false, its default) → no card, the form refuses", async () => {
			crmMode();
			crm.state.birthdaySettings = { ...CRM_ON, enabled: false };
			expect(await birthdayView(recipient, dir)).toEqual({ state: "off" });
			await expect(
				saveBirthday(
					recipient,
					"ELZ-1",
					{ day: 30, month: 12, zalo: true, mail: false },
					dir,
				),
			).rejects.toMatchObject({ code: "BIRTHDAY_OFF", status: 409 });
			expect(await declineBirthday(recipient, "ELZ-1", dir)).toEqual({
				state: "off",
			});
		});

		it("CRM never answered → no card (the website's own settings are not shown instead)", async () => {
			crmMode();
			// Each test's fake CRM has its own port, so the process holds no copy for this one yet.
			crm.down();
			expect(await birthdayView(recipient, dir)).toEqual({ state: "off" });
			await expect(
				saveBirthday(
					recipient,
					"ELZ-1",
					{ day: 30, month: 12, zalo: true, mail: false },
					dir,
				),
			).rejects.toBeInstanceOf(BirthdayError);
		});

		it("crm mode without usable CRM settings → no card", async () => {
			crmMode();
			process.env.CRM_SERVICE_KEY = "not-a-key";
			expect(await birthdayView(recipient, dir)).toEqual({ state: "off" });
			expect(ops()).toHaveLength(0);
		});
	});

	it("not crm mode (the old COMMERCE_MODE switch included): the website's settings, the CRM is never asked", async () => {
		delete process.env.COMMERCE_SOURCE;
		process.env.COMMERCE_MODE = LEGACY_SOURCE;
		process.env.CRM_API_URL = crm.url;
		process.env.CRM_SERVICE_KEY = crm.serviceKey;
		expect(await birthdayView(recipient, dir)).toMatchObject({
			state: "ask",
			amount: DEFAULT_GIFT_SETTINGS.amount,
			validDays: DEFAULT_GIFT_SETTINGS.validDays,
		});
		birthdays(dir).saveSettings({ ...DEFAULT_GIFT_SETTINGS, enabled: false });
		expect(await birthdayView(recipient, dir)).toEqual({ state: "off" });
		expect(ops()).toHaveLength(0);
	});
});
