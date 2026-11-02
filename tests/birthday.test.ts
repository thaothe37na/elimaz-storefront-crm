import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { deliveredPhones } from "../src/server/birthday/delivered";
import {
	fixtureIssuer,
	type Issuer,
	nhanhIssuer,
} from "../src/server/birthday/issuer";
import { runBirthdayGifts } from "../src/server/birthday/job";
import {
	DEFAULT_GIFT_SETTINGS,
	dayOf,
	dueGift,
	firstGift,
	giftMessage,
	maskEmail,
	maskPhone,
	validDayMonth,
	vnDay,
} from "../src/server/birthday/rules";
import { createSenders, renderGiftMail } from "../src/server/birthday/send";
import {
	adminBirthdays,
	adminCustomers,
	adminOverview,
	adminTodo,
	birthdays,
} from "../src/server/birthday/service";
import { openBirthdays } from "../src/server/birthday/store";
import { ALLOWED_PATHS, createNhanhClient } from "../src/server/nhanh/client";
import {
	readNhanhSettings,
	writeStoredToken,
} from "../src/server/nhanh/config";

const s = DEFAULT_GIFT_SETTINGS;
const at = (y: number, m: number, d: number, h = 10) =>
	Date.UTC(y, m - 1, d, h - 7); // h o'clock in Vietnam
const tmp = () => mkdtemp(join(tmpdir(), "elimaz-birthday-"));

// Every phone counts as having a delivered order, except in the test of that rule.
const everyone = (phones: string[]) => new Set(phones);

describe("birthday dates", () => {
	it("is due from 7 days before the birthday until the birthday, for 14 days", () => {
		const saved = dayOf(2026, 1, 1);
		const b = { day: 12, month: 3, savedDay: saved };
		expect(dueGift(b, dayOf(2026, 3, 4), s)).toBeUndefined();
		expect(dueGift(b, dayOf(2026, 3, 5), s)).toEqual({
			year: 2026,
			birthday: dayOf(2026, 3, 12),
			validFrom: dayOf(2026, 3, 5),
			validTo: dayOf(2026, 3, 18),
		});
		// A late run still gives the gift, with the same last day.
		expect(dueGift(b, dayOf(2026, 3, 12), s)?.validTo).toBe(dayOf(2026, 3, 18));
		expect(dueGift(b, dayOf(2026, 3, 13), s)).toBeUndefined();
	});
	it("waits a year when the birthday was saved less than 30 days before it", () => {
		const b = { day: 20, month: 11, savedDay: dayOf(2026, 11, 1) };
		expect(dueGift(b, dayOf(2026, 11, 13), s)).toBeUndefined();
		expect(firstGift(b, s)).toMatchObject({
			year: 2027,
			sendOn: dayOf(2027, 11, 13),
		});
		const early = { day: 20, month: 12, savedDay: dayOf(2026, 11, 1) };
		expect(firstGift(early, s).year).toBe(2026);
	});
	it("crosses the new year and keeps 29/2 on 28/2 in other years", () => {
		const jan = { day: 3, month: 1, savedDay: dayOf(2026, 6, 1) };
		expect(dueGift(jan, dayOf(2026, 12, 28), s)).toMatchObject({
			year: 2027,
			birthday: dayOf(2027, 1, 3),
		});
		const leap = { day: 29, month: 2, savedDay: dayOf(2026, 6, 1) };
		expect(dueGift(leap, dayOf(2027, 2, 21), s)?.birthday).toBe(
			dayOf(2027, 2, 28),
		);
		expect(dueGift(leap, dayOf(2028, 2, 22), s)?.birthday).toBe(
			dayOf(2028, 2, 29),
		);
	});
	it("uses the Vietnam calendar day", () => {
		expect(vnDay(Date.UTC(2026, 2, 4, 17, 30))).toBe(dayOf(2026, 3, 5));
		expect(vnDay(Date.UTC(2026, 2, 4, 16, 59))).toBe(dayOf(2026, 3, 4));
	});
	it("checks day and month, masks contact details and writes one message", () => {
		expect(validDayMonth(31, 4)).toBe(false);
		expect(validDayMonth(29, 2)).toBe(true);
		expect(maskPhone("0912345489")).toBe("0912 ••• 489");
		expect(maskEmail("lan.nguyen@gmail.com")).toBe("lan•••@gmail.com");
		expect(maskEmail("a@b.vn")).toBe("a•••@b.vn");
		const text = giftMessage({
			name: "Nguyễn Thị Lan",
			phone: "0912345489",
			code: "SN7K2Q",
			amount: 50000,
			validFrom: dayOf(2026, 3, 5),
			validTo: dayOf(2026, 3, 18),
			minOrder: 0,
			link: "https://elimaz.com.vn/?qua=SN7K2Q",
		});
		expect(text).toContain("Mừng sinh nhật Lan!");
		expect(text).toContain("SN7K2Q giảm 50.000 ₫.");
		expect(text).toContain(
			"Dùng từ 5/3 đến 18/3, cho đơn giao tới số 0912 ••• 489.",
		);
	});
});

describe("birthday store", () => {
	it("keeps the first birthday, lets a 'no thanks' become one, and hands each code out once", async () => {
		const store = openBirthdays(await tmp());
		const base = {
			name: "Lan",
			email: null,
			zalo: true,
			mail: false,
			orderRef: "ELZ-1",
			now: at(2026, 1, 1),
		};
		store.decline("0900000001", "ELZ-0", at(2026, 1, 1));
		expect(store.get("0900000001")?.state).toBe("declined");
		store.save({ ...base, phone: "0900000001", day: 12, month: 3 });
		expect(store.get("0900000001")).toMatchObject({ state: "saved", day: 12 });
		const again = store.save({
			...base,
			phone: "0900000001",
			day: 1,
			month: 1,
		});
		expect(again.created).toBe(false);
		expect(store.get("0900000001")?.day).toBe(12);
		store.decline("0900000001", "ELZ-9", at(2026, 2, 1));
		expect(store.get("0900000001")?.state).toBe("saved");

		store.saveBatch({
			key: "k",
			batch_id: "1",
			name: "n",
			count: 1,
			amount: 50000,
			min_order: 0,
			valid_from: 1,
			valid_to: 2,
			created_at: 0,
		});
		store.addCodes("k", ["sna1"]);
		const g = {
			batchKey: "k",
			amount: 50000,
			minOrder: 0,
			validFrom: 1,
			validTo: 2,
			now: 0,
		};
		expect(store.assign({ ...g, phone: "0900000001", year: 2026 })?.code).toBe(
			"SNA1",
		);
		// Same birthday year again: the same gift, not a second code.
		expect(store.assign({ ...g, phone: "0900000001", year: 2026 })?.code).toBe(
			"SNA1",
		);
		expect(
			store.assign({ ...g, phone: "0900000002", year: 2026 }),
		).toBeUndefined();
		expect(store.markUsed("sna1", "ELZ-5", 1)).toBe(true);
		expect(store.markUsed("SNA1", "ELZ-6", 2)).toBe(false);
		expect(store.lock("gifts", 0, 1000)).toBe(true);
		expect(store.lock("gifts", 500, 1000)).toBe(false);
		expect(store.lock("gifts", 1500, 1000)).toBe(true);
	});
});

function fakeIssuer() {
	const calls: string[] = [];
	let n = 0;
	const campaigns = new Map<string, string[]>();
	const issuer: Issuer = {
		kind: "fixture",
		async campaign(req) {
			calls.push(
				`campaign ${req.name} ${req.count} ${req.startDate}..${req.endDate}`,
			);
			const had = campaigns.get(req.name);
			if (had) return { id: req.name, codes: had };
			const codes = Array.from({ length: req.count }, () => `SN${++n}AAAA`);
			campaigns.set(req.name, codes);
			return { id: req.name, codes };
		},
		async markGiven(code) {
			calls.push(`given ${code}`);
		},
		async markUsed(code) {
			calls.push(`used ${code}`);
		},
	};
	return { issuer, calls };
}

describe("birthday gift run", () => {
	it("makes one campaign per day, gives each due birthday one code, sends it and marks website use in Nhanh", async () => {
		const store = openBirthdays(await tmp());
		const saved = at(2026, 1, 1);
		const save = (
			phone: string,
			day: number,
			zalo: boolean,
			email: string | null,
		) =>
			store.save({
				phone,
				name: "Nguyễn Thị Lan",
				email,
				day,
				month: 3,
				zalo,
				mail: !!email,
				orderRef: "ELZ-1",
				now: saved,
			});
		save("0900000001", 12, true, "lan@example.com");
		save("0900000002", 12, true, null);
		save("0900000003", 25, true, null); // not due yet
		const { issuer, calls } = fakeIssuer();
		const sent: string[] = [];
		const run = () =>
			runBirthdayGifts({
				store,
				issuer: () => issuer,
				senders: {
					zalo: async (g) => {
						if (g.phone === "0900000002")
							throw new Error("ZALO_SEND_FAILED_-124");
						sent.push(`zalo ${g.phone} ${g.code} ${g.link}`);
					},
				},
				origin: "https://elimaz.com.vn",
				delivered: everyone,
				now: at(2026, 3, 5),
			});
		const first = await run();
		expect(first).toMatchObject({
			due: 2,
			given: 2,
			sent: { zalo: 1, mail: 0 },
		});
		expect(calls[0]).toBe(
			"campaign Quà sinh nhật web 5/3/2026 – hạn 18/3/2026 2 2026-03-05..2026-03-19",
		);
		expect(calls.filter((c) => c.startsWith("given"))).toHaveLength(2);
		const g1 = store.gift("0900000001", 2026);
		expect(g1).toMatchObject({ zalo: "sent", mail: "off" });
		expect(sent[0]).toBe(
			`zalo 0900000001 ${g1?.code} https://elimaz.com.vn/?qua=${g1?.code}`,
		);
		expect(store.gift("0900000002", 2026)?.zalo).toMatch(
			/^failed:ZALO_SEND_FAILED/,
		);
		expect(store.gift("0900000003", 2026)).toBeUndefined();

		// A second run the same day: nothing new, nothing sent twice.
		const second = await run();
		expect(second).toMatchObject({
			due: 0,
			given: 0,
			sent: { zalo: 0, mail: 0 },
		});
		expect(calls.filter((c) => c.startsWith("campaign"))).toHaveLength(1);

		store.markUsed(g1?.code as string, "ELZ-9", at(2026, 3, 6));
		await run();
		expect(calls).toContain(`used ${g1?.code}`);
		expect(store.gift("0900000001", 2026)?.nhanh_used).not.toBeNull();
	});
	it("gives nothing while switched off, and nothing to a phone that stopped the gifts", async () => {
		const store = openBirthdays(await tmp());
		const row = store.save({
			phone: "0900000001",
			name: "Lan",
			email: null,
			day: 12,
			month: 3,
			zalo: true,
			mail: false,
			orderRef: "ELZ-1",
			now: at(2026, 1, 1),
		}).row;
		store.saveSettings({ ...s, enabled: false });
		const { issuer } = fakeIssuer();
		const deps = {
			store,
			issuer: () => issuer,
			senders: {},
			origin: "https://elimaz.com.vn",
			delivered: everyone,
			now: at(2026, 3, 5),
		};
		expect((await runBirthdayGifts(deps)).given).toBe(0);
		store.saveSettings(s);
		expect(store.stop(row.stop_token, 1)).toBe(true);
		expect((await runBirthdayGifts(deps)).due).toBe(0);
	});
});

describe("staff list", () => {
	it("lists every saved birthday with where its gift stands, most urgent first", async () => {
		const dir = await tmp();
		const store = birthdays(dir);
		const save = (
			phone: string,
			name: string,
			day: number,
			month: number,
			savedAt = at(2026, 1, 1),
		) =>
			store.save({
				phone,
				name,
				email: null,
				day,
				month,
				zalo: true,
				mail: false,
				orderRef: "ELZ-1",
				now: savedAt,
			});
		save("0900000001", "Lan", 12, 3); // due 5/3 → given, nobody could send it
		save("0900000002", "Mai", 10, 3); // given 5/3 with Lan, then used
		save("0900000003", "Hoa", 20, 4); // waiting: sends 13/4
		save("0900000004", "Thu", 8, 3, at(2026, 3, 1)); // saved 7 days before: next year
		save("0900000005", "Ngọc", 1, 6);
		store.stop(store.get("0900000005")!.stop_token, at(2026, 2, 1));
		const { issuer } = fakeIssuer();
		await runBirthdayGifts({
			store,
			issuer: () => issuer,
			senders: {},
			origin: "https://elimaz.com.vn",
			delivered: everyone,
			now: at(2026, 3, 5),
		});
		store.markUsed(
			store.gift("0900000002", 2026)!.code,
			"ELZ-7",
			at(2026, 3, 5, 12),
		);
		const v = adminBirthdays("week", dir, at(2026, 3, 6));
		expect(
			v.customers.map((c) => [c.name, c.state, c.sendOn, c.birthdayIn]),
		).toEqual([
			["Lan", "manual", "5/3", 6],
			["Hoa", "waiting", "13/4", 45],
			["Thu", "waiting", "1/3/2027", 367],
			["Mai", "used", "5/3", 4],
			["Ngọc", "stopped", "25/5", 87],
		]);
		expect(v.customers[0]).toMatchObject({
			phone: "0900 ••• 001",
			code: expect.stringMatching(/^SN/),
		});
		expect(v.manual.map((m) => [m.name, m.birthdayIn])).toEqual([["Lan", 6]]);
		expect(v.manual[0].message).toContain("/?qua=");
		expect(v.summary).toMatchObject({
			year: 2026,
			given: 2,
			givenAmount: 100000,
			used: 1,
			sendSoon: 0,
			nextSend: "13/4",
		});
	});
});

describe("only customers who received an order", () => {
	it("counts a website order Nhanh reports delivered, never a cancelled or deleted one", async () => {
		const dir = await tmp();
		const commerce = new Database(join(dir, "commerce.sqlite"));
		commerce.exec(
			"CREATE TABLE orders(id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL)",
		);
		const order = (ref: string, mobile: string, status: string) =>
			commerce
				.prepare("INSERT INTO orders VALUES(?,?,?)")
				.run(
					ref,
					"o",
					JSON.stringify({
						order: { publicRef: ref, status, recipient: { mobile } },
					}),
				);
		order("ELIMAZ-a", "0900000001", "AwaitingConfirmation"); // Nhanh: delivered
		order("ELIMAZ-b", "0900000002", "Delivered"); // fixture order, no Nhanh projection
		order("ELIMAZ-c", "0900000003", "AwaitingConfirmation"); // Nhanh: cancelled
		order("ELIMAZ-d", "0900000004", "AwaitingConfirmation"); // Nhanh: delivered, then deleted
		order("ELIMAZ-e1", "0900000005", "AwaitingConfirmation"); // cancelled, then a second order delivered
		order("ELIMAZ-e2", "0900000005", "AwaitingConfirmation");
		commerce.close();
		const nhanh = new Database(join(dir, "nhanh.sqlite"));
		nhanh.exec(
			"CREATE TABLE nhanh_state(key TEXT PRIMARY KEY, value TEXT NOT NULL)",
		);
		const projection = (ref: string, p: object) =>
			nhanh
				.prepare("INSERT INTO nhanh_state VALUES(?,?)")
				.run(`order:${ref}`, JSON.stringify(p));
		projection("ELIMAZ-a", { status: "Delivered" });
		projection("ELIMAZ-c", { status: "Cancelled" });
		projection("ELIMAZ-d", { status: "Delivered", deletedAt: 1 });
		projection("ELIMAZ-e1", { status: "Cancelled" });
		projection("ELIMAZ-e2", { status: "Delivered" });
		nhanh.close();
		const phones = [
			"0900000001",
			"0900000002",
			"0900000003",
			"0900000004",
			"0900000005",
			"0900000006",
		];
		expect([...deliveredPhones(phones, dir, dir)].sort()).toEqual([
			"0900000001",
			"0900000002",
			"0900000005",
		]);
		expect(deliveredPhones(phones, await tmp()).size, "no orders yet").toBe(0);
	});

	it("gives the gift only once an order arrived, and staff see who is waiting for one", async () => {
		const dir = await tmp();
		const store = birthdays(dir);
		for (const [phone, name] of [
			["0900000001", "Lan"],
			["0900000002", "Mai"],
		])
			store.save({
				phone,
				name,
				email: null,
				day: 10,
				month: 3,
				zalo: true,
				mail: false,
				orderRef: "ELZ-1",
				now: at(2026, 1, 1),
			});
		const { issuer } = fakeIssuer();
		const delivered = new Set(["0900000001"]);
		const run = await runBirthdayGifts({
			store,
			issuer: () => issuer,
			senders: {},
			origin: "https://elimaz.com.vn",
			delivered: (phones) => new Set(phones.filter((p) => delivered.has(p))),
			now: at(2026, 3, 5),
		});
		expect(run).toMatchObject({ due: 1, given: 1, waitingDelivery: 1 });
		expect(store.gift("0900000002", 2026)).toBeUndefined();
		// No commerce data in this folder: Mai has no delivered order, so the list says she waits for one.
		const list = adminCustomers(
			{ q: "", state: "all", month: 0, page: 1, pageSize: 50 },
			dir,
			at(2026, 3, 5),
		);
		expect(list.rows.map((r) => [r.name, r.state])).toEqual([
			["Lan", "manual"],
			["Mai", "unconfirmed"],
		]);
		expect(list.states.unconfirmed).toBe(1);
		// Her order arrives before the birthday: the next run gives her gift.
		delivered.add("0900000002");
		const later = await runBirthdayGifts({
			store,
			issuer: () => issuer,
			senders: {},
			origin: "https://elimaz.com.vn",
			delivered: (phones) => new Set(phones.filter((p) => delivered.has(p))),
			now: at(2026, 3, 7),
		});
		expect(later).toMatchObject({ due: 1, given: 1, waitingDelivery: 0 });
	});
});

describe("staff tabs (paged)", () => {
	it("pages, searches and filters on the server, with counts that match each filter", async () => {
		const dir = await tmp();
		const store = birthdays(dir);
		// 120 customers: 30 per month from March to June, saved long before.
		for (let i = 0; i < 120; i++)
			store.save({
				phone: `09100${String(i).padStart(5, "0")}`,
				name: i === 7 ? "Đỗ Hoàng Bảo Ngọc" : `Khách ${i}`,
				email: i % 4 ? null : `k${i}@example.com`,
				day: 1 + (i % 28),
				month: 3 + Math.floor(i / 30),
				zalo: true,
				mail: i % 4 === 0,
				orderRef: `ELZ-${i}`,
				now: at(2025, 1, 1),
			});
		const { issuer } = fakeIssuer();
		await runBirthdayGifts({
			store,
			issuer: () => issuer,
			senders: {},
			origin: "https://elimaz.com.vn",
			delivered: everyone,
			now: at(2026, 3, 5),
		});
		const base = {
			q: "",
			state: "all" as const,
			month: 0,
			page: 1,
			pageSize: 50,
		};
		const first = adminCustomers(base, dir, at(2026, 3, 6));
		expect(first).toMatchObject({ total: 120, page: 1, pageSize: 50 });
		expect(first.rows).toHaveLength(50);
		expect(first.months.slice(2, 6)).toEqual([30, 30, 30, 30]);
		const last = adminCustomers({ ...base, page: 9 }, dir, at(2026, 3, 6));
		expect(last).toMatchObject({ page: 3, total: 120 });
		expect(last.rows).toHaveLength(20);
		// Accents and case do not matter; three digits of the phone find it too.
		expect(
			adminCustomers({ ...base, q: "do hoang" }, dir, at(2026, 3, 6)).rows.map(
				(r) => r.name,
			),
		).toEqual(["Đỗ Hoàng Bảo Ngọc"]);
		expect(
			adminCustomers({ ...base, q: "0000117" }, dir, at(2026, 3, 6)).total,
		).toBe(1);
		// The state count is the one the month filter shows, and the other way round.
		const manual = first.states.manual;
		expect(manual).toBeGreaterThan(0);
		const april = adminCustomers({ ...base, month: 4 }, dir, at(2026, 3, 6));
		expect(april.total).toBe(30);
		expect(april.states.manual).toBe(0);
		const onlyManual = adminCustomers(
			{ ...base, state: "manual" },
			dir,
			at(2026, 3, 6),
		);
		expect(onlyManual.total).toBe(manual);
		expect(onlyManual.months[2]).toBe(manual);
		expect(onlyManual.rows.every((r) => r.state === "manual")).toBe(true);
		const everything = adminCustomers(
			{ ...base, all: true },
			dir,
			at(2026, 3, 6),
		);
		expect(everything.rows).toHaveLength(120);

		// To message by hand: the same gifts, paged, sorted by birthday; several marked at once.
		const todo = adminTodo(
			{ q: "", sort: "birthday", page: 1, pageSize: 20 },
			dir,
			at(2026, 3, 6),
		);
		expect(todo.total).toBe(manual);
		expect(todo.rows[0].message).toContain(`/?qua=${todo.rows[0].code}`);
		const days = todo.rows.map((r) => r.birthdayIn);
		expect(days).toEqual([...days].sort((a, b) => a - b));
		const head = adminOverview(dir, at(2026, 3, 6));
		expect(head.summary).toMatchObject({
			saved: 120,
			todo: manual,
			given: manual,
		});
		const codes = todo.rows.slice(0, 3).map((r) => r.code);
		expect(store.markManualMany([...codes, "SNNOPE1"], at(2026, 3, 6, 9))).toBe(
			3,
		);
		expect(
			store.markManualMany(codes, at(2026, 3, 6, 10)),
			"already marked",
		).toBe(0);
		expect(
			adminTodo(
				{ q: "", sort: "birthday", page: 1, pageSize: 20 },
				dir,
				at(2026, 3, 6),
			).total,
		).toBe(manual - 3);
		expect(adminOverview(dir, at(2026, 3, 6)).summary.todo).toBe(manual - 3);
	});
});

describe("Nhanh gift campaign", () => {
	it("is allowed to write only these two coupon paths, never in read-only mode", async () => {
		expect(ALLOWED_PATHS).toContain("promotion/batchadd");
		expect(ALLOWED_PATHS).toContain("promotion/couponupdate");
		const calls: string[] = [];
		const api = createNhanhClient({
			appId: 1,
			businessId: 2,
			accessToken: "t".repeat(64),
			readOnly: true,
			fetch: async (url) => {
				calls.push(url);
				return new Response("{}");
			},
		});
		await expect(
			api.call("promotion/couponupdate", { act: "used", code: "X" }),
		).rejects.toThrow(/NHANH_READ_ONLY/);
		expect(calls).toHaveLength(0);
	});
	it("finds the campaign by name before creating it, then reads its codes", async () => {
		const dir = await tmp();
		const read = readNhanhSettings({
			NHANH_APP_ID: "78607",
			NHANH_BUSINESS_ID: "220244",
			NHANH_SECRET_KEY: "secret-key",
			NHANH_DEPOT_ID: "228219",
			NHANH_SHIP_CONNECTION: "2",
			NHANH_DATA_DIR: dir,
		});
		if (!read.ok) throw new Error("settings");
		writeStoredToken(dir, {
			accessToken: "a".repeat(64),
			expiredAt: Math.floor(Date.now() / 1000) + 86400,
			businessId: 220244,
			depotIds: [],
			permissions: [],
		});
		const bodies: { path: string; body: Record<string, unknown> }[] = [];
		let created = false;
		const fetchImpl = (async (url: string, init: RequestInit) => {
			const path = new URL(url).pathname.replace("/v3.0/", "");
			const body = JSON.parse(String(init.body));
			bodies.push({ path, body });
			const reply = (data: unknown) =>
				new Response(JSON.stringify({ code: 1, data }));
			if (path === "promotion/batch")
				return reply(created ? [{ id: 77, name: body.filters.name }] : []);
			if (path === "promotion/batchadd") {
				created = true;
				return reply({ id: 77 });
			}
			if (path === "promotion/couponcode")
				return reply([
					{ code: "snab12", status: 1 },
					{ code: "SNCD34", status: 1 },
				]);
			return reply({});
		}) as typeof fetch;
		const issuer = nhanhIssuer(read.settings, fetchImpl);
		const req = {
			name: "Quà sinh nhật web 5/3/2026 – hạn 18/3/2026",
			count: 2,
			amount: 50000,
			minOrder: 0,
			startDate: "2026-03-05",
			endDate: "2026-03-19",
		};
		expect(await issuer.campaign(req)).toEqual({
			id: "77",
			codes: ["SNAB12", "SNCD34"],
		});
		const add = bodies.find((b) => b.path === "promotion/batchadd")?.body;
		expect(add).toEqual({
			name: req.name,
			status: 1,
			startDate: "2026-03-05",
			endDate: "2026-03-19",
			codeLength: 6,
			prefix: "SN",
			numberOfCodes: 2,
			canUsedTimes: 1,
			valueType: 1,
			value: 50000,
			description: "Quà sinh nhật khách mua trên website (web tự tạo)",
		});
		await issuer.campaign(req);
		expect(bodies.filter((b) => b.path === "promotion/batchadd")).toHaveLength(
			1,
		);
		await issuer.markGiven("SNAB12");
		expect(bodies.at(-1)).toEqual({
			path: "promotion/couponupdate",
			body: { act: "giveaway", code: "SNAB12" },
		});
	});
	it("fixture codes are kept for the local voucher source", async () => {
		const store = openBirthdays(await tmp());
		const made = await fixtureIssuer(store).campaign({
			name: "x",
			count: 2,
			amount: 50000,
			minOrder: 0,
			startDate: "2026-03-05",
			endDate: "2026-03-19",
		});
		expect(made.codes).toHaveLength(2);
		expect(store.kv(`fixture-code:${made.codes[0]}`)).toContain("2026-03-19");
	});
});

describe("sending", () => {
	const gift = {
		name: "Nguyễn Thị Lan",
		phone: "0912345489",
		email: "lan@example.com",
		code: "SN7K2Q",
		amount: 50000,
		minOrder: 0,
		validFrom: dayOf(2026, 3, 5),
		validTo: dayOf(2026, 3, 18),
		link: "https://elimaz.com.vn/?qua=SN7K2Q",
		stopLink: "https://elimaz.com.vn/huy-nhan-tin?qua=tok",
	};
	it("sends nothing without settings", async () => {
		const store = openBirthdays(await tmp());
		expect(createSenders(store, {})).toEqual({});
	});
	it("email carries the code, the link and the way out", () => {
		const m = renderGiftMail(gift);
		expect(m.subject).toBe("Quà sinh nhật cho Lan: giảm 50.000 ₫");
		expect(m.html).toContain("SN7K2Q");
		expect(m.html).toContain("https://elimaz.com.vn/?qua=SN7K2Q");
		expect(m.text).toContain("https://elimaz.com.vn/huy-nhan-tin?qua=tok");
	});
	it("Zalo ZNS refreshes the token, keeps the new pair and sends the template to 84…", async () => {
		const store = openBirthdays(await tmp());
		const seen: { url: string; init: RequestInit }[] = [];
		const senders = createSenders(
			store,
			{
				ZALO_APP_ID: "1234567890",
				ZALO_APP_SECRET: "app-secret-value",
				ZALO_ZNS_TEMPLATE_ID: "345678",
				ZALO_OA_REFRESH_TOKEN: "first-refresh-token",
			},
			async (url, init) => {
				seen.push({ url, init });
				return new Response(
					JSON.stringify(
						url.includes("oauth")
							? {
									access_token: "access-token-1",
									refresh_token: "second-refresh-token",
									expires_in: 90000,
								}
							: { error: 0, data: { msg_id: "1" } },
					),
				);
			},
			() => 1000,
		);
		await senders.zalo?.(gift);
		expect(String(seen[0].init.body)).toContain(
			"refresh_token=first-refresh-token",
		);
		expect(JSON.parse(String(seen[1].init.body))).toMatchObject({
			phone: "84912345489",
			template_id: "345678",
			template_data: { voucher_code: "SN7K2Q", customer_name: "Lan" },
		});
		expect(JSON.parse(store.kv("zalo:tokens") as string).refresh).toBe(
			"second-refresh-token",
		);
		await senders.zalo?.(gift);
		expect(seen.filter((c) => c.url.includes("oauth"))).toHaveLength(1);
	});
});
