// Task 213b (website side of CRM Task 491): the opening-night import of the website's birthday sign-ups
// (webImportBirthdays) keeps stop codes and the stopped state, is a dry run unless --apply, sends 500 per call with
// one key per batch, and prints counts and positions only. The still-valid code import sends boundPhone.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openBirthdays } from "../src/server/birthday/store";
import { type CrmSchemas, createCrmClient } from "../src/server/crm/client";
import { type FakeCrm, startFakeCrm } from "../tests/support/fake-crm";
import { checkItems, importBirthdayCodes, type PostImport } from "./import-birthday-codes-to-crm";
import {
	type BirthdayImportItem,
	type BirthdayRow,
	buildBirthdayImport,
	crmPostBirthdays,
	importBirthdays,
	type PostBirthdays,
	readBirthdays,
	rejectedByReason,
} from "./import-birthdays-to-crm";

const SCRIPT_URL = "./import-birthdays-to-crm.ts";
const SCRIPT = fileURLToPath(new URL(SCRIPT_URL, import.meta.url));
const T0 = Date.UTC(2026, 5, 1, 3);

function row(n: number, o: Partial<BirthdayRow> = {}): BirthdayRow {
	return {
		phone: `090${String(n).padStart(7, "0")}`,
		name: `Khách Số ${n}`,
		email: `khach${n}@example.com`,
		day: 1 + (n % 28),
		month: 1 + (n % 12),
		zalo: 1,
		mail: 1,
		state: "saved",
		created_at: T0 + n * 1000,
		stop_token: `WebStopToken${String(n).padStart(10, "0")}`,
		stopped_at: null,
		...o,
	};
}

/** The website's CRM client as the post function (the script's own crmPostBirthdays has its own test). */
function postTo(crm: FakeCrm): PostBirthdays {
	const client = createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey });
	return async (body, key) => {
		const r = await client.post<CrmSchemas["WebBirthdayImportReport"]>("/api/v1/web/birthdays/import", body, {
			idempotencyKey: key,
		});
		if (r.ok && r.data) return { ok: true, data: r.data };
		if (!r.ok && r.kind === "retry") return { ok: false, status: 503, error: r.error, retryAfterMs: 1 };
		return {
			ok: false,
			status: !r.ok && r.kind === "final" ? r.status : 0,
			error: r.ok ? "empty" : r.kind === "unreachable" ? r.cause : r.error,
		};
	};
}

describe("birthday sign-ups → CRM (import-birthdays-to-crm, Task 213b)", () => {
	let crm: FakeCrm;
	beforeEach(async () => {
		crm = await startFakeCrm();
	});
	afterEach(async () => {
		await crm.close();
	});

	it("builds CRM items: stop code, savedAt, stoppedAt and delivered kept; declined counted; bad rows left out by position", () => {
		const rows = [
			row(1),
			row(2, { stopped_at: T0 + 86_400_000, mail: 0, email: null }),
			row(3, { state: "declined", day: null, month: null, name: "" }),
			row(4, { day: 31, month: 4 }),
			row(5, { day: 29, month: 2, mail: 1, email: null }),
			row(6, { phone: "12345" }),
			row(7, { name: "" }),
			// The CRM's own checks (customer.NormalizePhone, mail.ParseAddress): refused here, not by the whole batch.
			row(8, { phone: "0012345678" }),
			row(9, { email: "a..b@example.com" }),
			row(10, { phone: "+84 90.000-0010" }),
			row(11, { phone: "84900000001" }),
		];
		const built = buildBirthdayImport(rows, new Set([row(1).phone]));
		expect(built.declined).toBe(1);
		expect(built.leftOut).toEqual(["row 3: day or month", "row 5: phone", "row 7: phone", "row 10: phone appears twice"]);
		expect(built.items.map((i) => i.phone)).toEqual([
			row(1).phone,
			row(2).phone,
			row(5).phone,
			row(7).phone,
			row(9).phone,
			"+84 90.000-0010",
		]);
		expect(built.rowOf).toEqual([1, 2, 4, 6, 8, 9]);
		// An address the CRM would refuse is not sent (mail consent goes with it).
		expect(built.items[4]).toMatchObject({ mail: false });
		expect(built.items[4]).not.toHaveProperty("email");
		expect(built.items[0]).toEqual({
			phone: row(1).phone,
			fullName: "Khách Số 1",
			day: row(1).day,
			month: row(1).month,
			zalo: true,
			mail: true,
			email: "khach1@example.com",
			stopToken: row(1).stop_token,
			savedAt: new Date(T0 + 1000).toISOString(),
			legacyDelivered: true,
		});
		expect(built.items[1]).toMatchObject({
			mail: false,
			stoppedAt: new Date(T0 + 86_400_000).toISOString(),
			legacyDelivered: false,
		});
		expect(built.items[1]).not.toHaveProperty("email");
		// 29/02 is a birthday; mail consent without an address goes as Zalo only (the CRM refuses mail without email).
		expect(built.items[2]).toMatchObject({ day: 29, month: 2, mail: false });
		expect(built.items[3]).not.toHaveProperty("fullName");
		// Positions only: nothing personal in what is printed.
		expect(built.leftOut.join(" ")).not.toMatch(/090|Khách|example/);
	});

	it("dry run sends nothing; --apply sends 500 + 1 with one key per batch; a rerun skips; stop codes keep working", async () => {
		const items = buildBirthdayImport(
			Array.from({ length: 501 }, (_, i) => row(i, i === 7 ? { stopped_at: T0 } : {})),
			new Set(),
		).items;
		const lines: string[] = [];
		const dry = await importBirthdays(items, { apply: false, post: postTo(crm), log: (l) => lines.push(l) });
		expect(dry).toMatchObject({ batches: 2, sent: 0, inserted: 0 });
		expect(crm.requests).toHaveLength(0);
		expect(lines).toEqual([
			"Batch 1/2: 500 profiles (dry run, not sent)",
			"Batch 2/2: 1 profiles (dry run, not sent)",
		]);
		const applied = await importBirthdays(items, { apply: true, post: postTo(crm), log: (l) => lines.push(l) });
		expect(applied).toMatchObject({
			batches: 2,
			sent: 2,
			inserted: 501,
			skipped: 0,
			stopped: 1,
			conflicts: [],
			rejected: [],
		});
		const calls = crm.requests.filter((r) => r.operation === "webImportBirthdays");
		expect(calls.map((r) => (r.body as { items: unknown[] }).items.length)).toEqual([500, 1]);
		const keys = calls.map((r) => r.headers["idempotency-key"]);
		expect(new Set(keys).size).toBe(2);
		// The key says nothing of the batch (random run id, hashed).
		for (const k of keys) expect(k).toMatch(/^bimp-[0-9a-f]{60}$/);
		// The imported stop code is the website's: an old "Hủy nhận tin" link stops at the CRM.
		const imported = crm.state.importedBirthdays.get(row(3).phone);
		expect(imported?.stopToken).toBe(row(3).stop_token);
		expect(crm.state.importedBirthdays.get(row(7).phone)?.stoppedAt).toBe(new Date(T0).toISOString());
		const rerun = await importBirthdays(items, { apply: true, post: postTo(crm) });
		expect(rerun).toMatchObject({ inserted: 0, skipped: 501, conflicts: [] });
		expect(lines.join("\n")).not.toMatch(/090\d|Khách|example|WebStopToken/);
	});

	it("a profile the CRM has with another stop code → conflict by position; a stop on the website still stops it", async () => {
		crm.state.importedBirthdays.set(row(2).phone, {
			phone: row(2).phone,
			day: 1,
			month: 1,
			zalo: true,
			mail: false,
			stopToken: "CrmOwnStopToken0000001",
			savedAt: new Date(T0).toISOString(),
		});
		const items: BirthdayImportItem[] = buildBirthdayImport(
			[row(1), row(2, { stopped_at: T0 + 5000 })],
			new Set(),
		).items;
		const r = await importBirthdays(items, { apply: true, post: postTo(crm), batchSize: 1 });
		expect(r).toMatchObject({ inserted: 1, stopped: 1, conflicts: [2] });
		expect(crm.state.importedBirthdays.get(row(2).phone)?.stopToken).toBe("CrmOwnStopToken0000001");
	});

	it("a profile registered through the form after the switch (CRM stop code) → conflict; the phone is matched normalised", async () => {
		crm.state.birthdays.set("+84900000001", {
			phone: "+84900000001",
			fullName: "Khách",
			day: 1,
			month: 1,
			zalo: true,
			mail: false,
			stopToken: "CrmOwnStopToken0000002",
		});
		const items = buildBirthdayImport([row(1, { stopped_at: T0 })], new Set()).items;
		const r = await importBirthdays(items, { apply: true, post: postTo(crm) });
		expect(r).toMatchObject({ inserted: 0, conflicts: [1], stopped: 1 });
		expect(crm.state.birthdays.get("+84900000001")?.stoppedAt).toBe(new Date(T0).toISOString());
	});

	it("the script's own CRM call: answer, Retry-After, no answer, and a refusal that names only the CRM's code", async () => {
		const post = crmPostBirthdays(crm.url, crm.serviceKey);
		const items = buildBirthdayImport([row(1)], new Set()).items;
		const ok = await post({ items }, "bimp-a");
		expect(ok).toEqual({ ok: true, data: { inserted: 1, skipped: 0, stopped: 0, conflicts: [], rejected: [] } });
		expect(crm.requests[0].headers.authorization).toBe(`Bearer ${crm.serviceKey}`);
		expect(crm.requests[0].headers["idempotency-key"]).toBe("bimp-a");
		crm.script("webImportBirthdays", { kind: "error", status: 503, error: "retry_later", retryAfter: 2 });
		expect(await post({ items }, "bimp-b")).toMatchObject({ ok: false, status: 503, retryAfterMs: 2000 });
		crm.script("webImportBirthdays", {
			kind: "error",
			status: 422,
			error: "invalid_phone",
			extra: { detail: row(1).phone },
		});
		const refused = await post({ items }, "bimp-c");
		expect(refused).toEqual({ ok: false, status: 422, error: "invalid_phone" });
		expect(JSON.stringify(refused)).not.toContain(row(1).phone);
		crm.down();
		expect(await post({ items }, "bimp-d")).toMatchObject({ ok: false, status: 0, retryAfterMs: 5000 });
		crm.up();
	});

	it("busy → same batch, same key; refused → stops with the CRM's code only", async () => {
		const items = buildBirthdayImport([row(1)], new Set()).items;
		crm.script("webImportBirthdays", { kind: "error", status: 503, error: "retry_later", retryAfter: 1 });
		const r = await importBirthdays(items, { apply: true, post: postTo(crm), sleep: async () => {} });
		expect(r.inserted).toBe(1);
		const keys = crm.requests.map((x) => x.headers["idempotency-key"]);
		expect(keys).toHaveLength(2);
		expect(keys[0]).toBe(keys[1]);
		crm.script("webImportBirthdays", { kind: "error", status: 422, error: "invalid_phone" });
		await expect(importBirthdays(items, { apply: true, post: postTo(crm) })).rejects.toThrow(
			"not imported: 422 invalid_phone",
		);
	});

	it("reads birthday.sqlite from a private copy: the data folder gets no file", async () => {
		const dir = mkdtempSync(join(tmpdir(), "bday-src-"));
		try {
			const store = openBirthdays(dir);
			store.save({
				phone: "0912345678",
				name: "Lan",
				email: null,
				day: 3,
				month: 4,
				zalo: true,
				mail: false,
				orderRef: "ELZ-1",
				now: T0,
			});
			store.decline("0987654321", "ELZ-2", T0);
			store.close();
			const before = readdirSync(dir).sort();
			const { rows, delivered } = await readBirthdays(dir, dir);
			expect(rows.map((r) => r.state).sort()).toEqual(["declined", "saved"]);
			expect(delivered.size).toBe(0);
			expect(readdirSync(dir).sort()).toEqual(before);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("the command: dry run by default (no CRM settings needed, nothing sent), counts only on stdout", () => {
		const dir = mkdtempSync(join(tmpdir(), "bday-cli-"));
		try {
			const store = openBirthdays(dir);
			store.save({
				phone: "0912345678",
				name: "Nguyễn Văn Bình",
				email: "binh@example.com",
				day: 3,
				month: 4,
				zalo: true,
				mail: true,
				orderRef: "ELZ-1",
				now: T0,
			});
			store.close();
			const env = { ...process.env, CRM_API_URL: crm.url, CRM_SERVICE_KEY: crm.serviceKey };
			const out = execFileSync(process.execPath, [SCRIPT, "--data-dir", dir], { env, encoding: "utf8" });
			expect(out).toContain("Read 1 rows: 1 to send");
			expect(out).toContain("Dry run, nothing sent: 1 profiles in 1 batches");
			expect(out).toContain("--apply only on the opening night");
			expect(out).not.toMatch(/0912345678|Bình|binh@|serviceKey/);
			expect(out).not.toContain(crm.serviceKey);
			expect(crm.requests).toHaveLength(0);
			expect(existsSync(join(dir, "birthday.sqlite-shm"))).toBe(false);
			// --apply without CRM settings refuses before reading or sending anything.
			const { CRM_SERVICE_KEY: _k, ...noKey } = env;
			expect(() =>
				execFileSync(process.execPath, [SCRIPT, "--apply", "--data-dir", dir], {
					env: noKey,
					encoding: "utf8",
					stdio: "pipe",
				}),
			).toThrow(/CRM_API_URL and CRM_SERVICE_KEY/);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("still-valid codes go bound to their phone (webImportCoupons boundPhone, Task 213b)", () => {
	const item = (n: number, boundPhone = `090000000${n}`) => ({
		code: `SN${String(n).padStart(5, "0")}`,
		discountKind: "fixed" as const,
		value: 100_000,
		validFrom: "2026-11-20T00:00:00+07:00",
		validTo: "2026-12-01T00:00:00+07:00",
		boundPhone,
	});

	it("sends boundPhone; the same code with another phone is a conflict (never changed); a bad phone is refused here", async () => {
		const crm = await startFakeCrm();
		try {
			const client = createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey });
			const post: PostImport = async (body, key) => {
				const r = await client.post<CrmSchemas["WebCouponImportReport"]>("/api/v1/web/coupons/import", body, {
					idempotencyKey: key,
				});
				return r.ok && r.data
					? { ok: true, data: r.data }
					: { ok: false, status: !r.ok && r.kind === "final" ? r.status : 0, error: "x" };
			};
			const lines: string[] = [];
			const items = checkItems({ items: [item(1), item(2)] });
			await importBirthdayCodes(items, { apply: true, post, log: (l) => lines.push(l) });
			const sent = (crm.requests[0].body as { items: { boundPhone?: string }[] }).items;
			expect(sent.map((i) => i.boundPhone)).toEqual(["0900000001", "0900000002"]);
			expect(crm.state.imported.get("SN00001")?.boundPhone).toBe("0900000001");
			const again = await importBirthdayCodes([item(1), item(2, "0911111111")], { apply: true, post });
			expect(again).toMatchObject({ skipped: 1, conflicts: ["SN00002"] });
			expect(crm.state.imported.get("SN00002")?.boundPhone).toBe("0900000002");
			expect(lines.join("\n")).not.toContain("090000000");
			expect(() => checkItems({ items: [item(3, "12345")] })).toThrow("item 1: boundPhone");
			// Required: a file from before boundPhone (or edited by hand) would bring codes anyone could use.
			const { boundPhone: _p, ...unbound } = item(3);
			expect(() => checkItems({ items: [unbound] })).toThrow("item 1: boundPhone");
			// The CRM compares phones normalised: the same code and phone as +84… is the same terms.
			const same = await importBirthdayCodes([item(1, "+84900000001")], { apply: true, post });
			expect(same).toMatchObject({ skipped: 1, conflicts: [] });
			expect(checkItems({ items: [item(4, "+84900000004")] })).toHaveLength(1);
		} finally {
			await crm.close();
		}
	});
});

describe("profiles the CRM rejects (webImportBirthdays rejected, CRM Task 510 → Task 213c)", () => {
	let crm: FakeCrm;
	beforeEach(async () => {
		crm = await startFakeCrm();
	});
	afterEach(async () => {
		await crm.close();
	});
	/** Another customer's profile already holds `token` (imported earlier). */
	const takenBy = (phone: string, token: string) =>
		crm.state.importedBirthdays.set(phone, {
			phone,
			day: 1,
			month: 1,
			zalo: true,
			mail: false,
			stopToken: token,
			savedAt: new Date(T0).toISOString(),
		});

	it("a stop code another customer holds → rejected by position and reason across batches, nothing written, not a conflict", async () => {
		takenBy("0911111111", row(2).stop_token);
		// A form registration (CRM stop code) can hold the code too.
		crm.state.birthdays.set("+84922222222", {
			phone: "+84922222222",
			fullName: "Khách",
			day: 1,
			month: 1,
			zalo: true,
			mail: false,
			stopToken: row(5).stop_token,
		});
		const built = buildBirthdayImport(
			[row(1), row(2, { stopped_at: T0 }), row(3, { state: "declined" }), row(4), row(5), row(6)],
			new Set(),
		);
		const lines: string[] = [];
		const r = await importBirthdays(built.items, {
			apply: true,
			post: postTo(crm),
			batchSize: 2,
			log: (l) => lines.push(l),
		});
		// Items 2 (row 2) and 4 (row 5, after the declined row) are the CRM's index 1 of batches 1 and 2.
		expect(r).toMatchObject({
			sent: 3,
			inserted: 3,
			skipped: 0,
			stopped: 0,
			conflicts: [],
			rejected: [
				{ at: 2, reason: "stop_token_taken" },
				{ at: 4, reason: "stop_token_taken" },
			],
		});
		expect(crm.state.importedBirthdays.has(row(2).phone)).toBe(false);
		expect(crm.state.importedBirthdays.has(row(5).phone)).toBe(false);
		// The holder's profile is not stopped by the rejected item's stop.
		expect(crm.state.importedBirthdays.get("0911111111")?.stoppedAt).toBeUndefined();
		expect(lines).toEqual([
			"Batch 1/3: Inserted 1, Skipped 0, Stopped 0, Conflicts 0, Rejected 1",
			"Batch 2/3: Inserted 1, Skipped 0, Stopped 0, Conflicts 0, Rejected 1",
			"Batch 3/3: Inserted 1, Skipped 0, Stopped 0, Conflicts 0, Rejected 0",
		]);
		// Printed by row (the declined row is not counted among rows, as in "Left out").
		expect(rejectedByReason(r.rejected, built.rowOf)).toBe("stop_token_taken 2: rows 2, 4");
		// A rerun: imported ones skip, the rejected ones are rejected again (same answer, nothing written).
		const again = await importBirthdays(built.items, { apply: true, post: postTo(crm) });
		expect(again).toMatchObject({ inserted: 0, skipped: 3, rejected: [{ at: 2 }, { at: 4 }] });
	});

	it("a phone that already has a profile stays a conflict (or skipped), never rejected, whoever holds the code", async () => {
		takenBy("0911111111", row(1).stop_token);
		takenBy(row(2).phone, "CrmOwnStopToken0000009");
		// row 2's phone has a profile and its code is a third customer's: still a conflict (the CRM looks at the phone).
		takenBy("0933333333", row(2).stop_token);
		const items = buildBirthdayImport([row(1), row(2)], new Set()).items;
		const r = await importBirthdays(items, { apply: true, post: postTo(crm) });
		expect(r).toMatchObject({ inserted: 0, conflicts: [2], rejected: [{ at: 1, reason: "stop_token_taken" }] });
	});

	it("the script's own CRM call reads rejected; a reason it does not know prints as unknown; a CRM before 510 means none", async () => {
		const post = crmPostBirthdays(crm.url, crm.serviceKey);
		takenBy("0911111111", row(1).stop_token);
		const items = buildBirthdayImport([row(1), row(2)], new Set()).items;
		expect(await post({ items }, "bimp-r1")).toEqual({
			ok: true,
			data: {
				inserted: 1,
				skipped: 0,
				stopped: 0,
				conflicts: [],
				rejected: [{ index: 0, reason: "stop_token_taken" }],
			},
		});
		const reply = (body: unknown) =>
			crm.script("webImportBirthdays", { kind: "reply", reply: { status: 200, body } });
		reply({
			inserted: 0,
			skipped: 0,
			stopped: 0,
			conflicts: [],
			rejected: [
				{ index: 1, reason: "0909 Lan <b>" },
				{ index: 2, reason: "stop_token_taken" },
				{ index: -1, reason: "stop_token_taken" },
			],
		});
		expect(await post({ items }, "bimp-r2")).toMatchObject({
			ok: true,
			data: { rejected: [{ index: 1, reason: "unknown" }] },
		});
		reply({ inserted: 2, skipped: 0, stopped: 0, conflicts: [] });
		expect(await post({ items }, "bimp-r3")).toMatchObject({ ok: true, data: { inserted: 2, rejected: [] } });
	});

	it("rejectedByReason groups by reason and names rows", () => {
		expect(rejectedByReason([], [])).toBe("");
		expect(
			rejectedByReason(
				[
					{ at: 1, reason: "stop_token_taken" },
					{ at: 2, reason: "unknown" },
					{ at: 3, reason: "stop_token_taken" },
				],
				[4, 6, 9],
			),
		).toBe("stop_token_taken 2: rows 4, 9; unknown 1: row 6");
	});

	it("the command with --apply: counts rejected by reason with row positions only, exit code 1; none rejected → exit 0", async () => {
		const run = promisify(execFile);
		const dir = mkdtempSync(join(tmpdir(), "bday-rej-"));
		try {
			const store = openBirthdays(dir);
			for (const [phone, name] of [
				["0912345678", "Nguyễn Văn Bình"],
				["0987654321", "Trần Thị Lan"],
			] as const)
				store.save({ phone, name, email: null, day: 3, month: 4, zalo: true, mail: false, orderRef: "ELZ-1", now: T0 });
			store.close();
			const env = { ...process.env, CRM_API_URL: crm.url, CRM_SERVICE_KEY: crm.serviceKey };
			// Another customer already holds the second row's code at the CRM: that row is rejected.
			const { rows } = await readBirthdays(dir, dir);
			const second = buildBirthdayImport(rows, new Set());
			takenBy("0911111111", second.items[1].stopToken);
			const failed = await run(process.execPath, [SCRIPT, "--apply", "--data-dir", dir], { env }).then(
				() => null,
				(e: { code: number; stdout: string; stderr: string }) => e,
			);
			// 3, not 1 ("failed, run again"): the rest is in, these rows need a person.
			expect(failed?.code).toBe(3);
			expect(failed?.stdout).toContain("Inserted 1, Skipped 0, Stopped 0, Conflicts 0, Rejected 1 (stop_token_taken 1: row 2)");
			expect(failed?.stderr).toContain("1 profiles rejected by the CRM, nothing written for them");
			const all = `${failed?.stdout}${failed?.stderr}`;
			expect(all).not.toMatch(/0912345678|0987654321|\+8491|\+8498|Bình|Lan|WebStop/);
			expect(all).not.toContain(second.items[1].stopToken);
			expect(all).not.toContain(crm.serviceKey);
			// The holder lets go (another CRM): a clean run ends with 0.
			crm.state.importedBirthdays.delete("0911111111");
			const ok = await run(process.execPath, [SCRIPT, "--apply", "--data-dir", dir], { env });
			expect(ok.stdout).toContain("Inserted 1, Skipped 1, Stopped 0, Conflicts 0, Rejected 0");
			expect(ok.stderr).not.toContain("rejected");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
