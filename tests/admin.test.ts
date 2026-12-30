import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	ADMIN_COOKIE,
	hashPassword,
	issueSession,
	readSession,
} from "../src/server/admin/auth";
import { createAdminHandler } from "../src/server/admin/http";
import { createCommerce } from "../src/server/commerce/service";

const origin = "http://127.0.0.1:4175";
const recipient = {
	name: "Khách thử",
	mobile: "0900000000",
	address: "Địa chỉ thử nghiệm",
	cityId: 101,
	wardId: 10101,
	locationVersion: "v2" as const,
};
afterEach(() => vi.unstubAllEnvs());

async function setup(
	extra: Partial<Parameters<typeof createCommerce>[0]> = {},
	adminMode: "fixture" | "crm" = "fixture",
	folder?: string,
) {
	const dataDir = folder ?? (await mkdtemp(join(tmpdir(), "elimaz-admin-")));
	vi.stubEnv(
		"ADMIN_ACCOUNTS",
		`staff@elimaz.vn:${hashPassword("mat-khau-du-dai-1")}`,
	);
	const commerce = () =>
		createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin,
			dataDir,
			...extra,
		});
	const handle = createAdminHandler({
		dataDir,
		origin,
		mode: adminMode,
	});
	const call = (path: string, body?: unknown, cookie = "", from = origin) =>
		handle(
			new Request(`${origin}/api/admin/${path}`, {
				method: body === undefined ? "GET" : "POST",
				headers: {
					Origin: from,
					Cookie: cookie,
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
			path.split("?")[0].split("/"),
		);
	const login = async () => {
		const r = await call("login", {
			email: "Staff@Elimaz.vn",
			password: "mat-khau-du-dai-1",
		});
		expect(r.status).toBe(200);
		return r.headers.get("set-cookie")!.split(";")[0];
	};
	return { dataDir, commerce, call, login };
}
async function order(api: ReturnType<typeof createCommerce>, key: string) {
	const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
	const o = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: o.options[0].ref,
	});
	return api.checkout("a", {
		quoteId: q.id,
		quoteVersion: 1,
		idempotencyKey: key,
	});
}

describe("operator area", () => {
	it("requires a configured staff account, throttles guessing and rejects cross-origin posts", async () => {
		const { call, login } = await setup();
		expect((await call("status")).status).toBe(401);
		expect(
			(
				await call(
					"login",
					{ email: "staff@elimaz.vn", password: "x" },
					"",
					"https://evil.test",
				)
			).status,
		).toBe(403);
		for (let i = 0; i < 5; i++)
			expect(
				(
					await call("login", {
						email: "staff@elimaz.vn",
						password: "sai-mat-khau",
					})
				).status,
			).toBe(401);
		expect(
			(
				await call("login", {
					email: "staff@elimaz.vn",
					password: "mat-khau-du-dai-1",
				})
			).status,
		).toBe(429);
		const other = await setup();
		const cookie = await other.login();
		expect((await other.call("me", undefined, cookie)).status).toBe(200);
		expect(cookie).not.toContain("mat-khau");
		vi.stubEnv("ADMIN_ACCOUNTS", "");
		expect((await other.call("me", undefined, cookie)).status).toBe(401); // removed staff lose access at once
	});
	it("ends a staff session after 8 hours and refuses a tampered cookie", async () => {
		const { dataDir } = await setup();
		const now = Date.now();
		const value = issueSession(dataDir, "staff@elimaz.vn", now);
		const as = (v: string) => `${ADMIN_COOKIE}=${v}`;
		expect(readSession(dataDir, as(value), now + 3600_000)?.email).toBe(
			"staff@elimaz.vn",
		);
		expect(readSession(dataDir, as(value), now + 8 * 3600_000 + 1)).toBeNull();
		const sig = value.split(".")[1];
		const forged =
			Buffer.from(
				JSON.stringify({ email: "staff@elimaz.vn", exp: now + 99 * 3600_000 }),
			).toString("base64url") +
			"." +
			sig;
		expect(readSession(dataDir, as(forged), now)).toBeNull();
	});
	it("limits one client trying many staff emails, not only each email", async () => {
		const { call } = await setup();
		for (let i = 0; i < 20; i++)
			expect(
				(
					await call("login", {
						email: `doan-${i}@elimaz.vn`,
						password: "sai-mat-khau",
					})
				).status,
			).toBe(401);
		expect(
			(
				await call("login", {
					email: "staff@elimaz.vn",
					password: "mat-khau-du-dai-1",
				})
			).status,
		).toBe(429);
	});
	it("pauses new checkouts with a reason, keeps recovery, and audits the change", async () => {
		const { call, login, commerce } = await setup();
		const cookie = await login();
		expect(
			(await call("checkout-pause", { paused: true }, cookie)).status,
		).toBe(400);
		expect(
			(
				await call(
					"checkout-pause",
					{ paused: true, reason: "Kiểm kê kho" },
					cookie,
				)
			).status,
		).toBe(200);
		await expect(order(commerce(), "paused-checkout-key-1")).rejects.toThrow(
			/CHECKOUT_PAUSED/,
		);
		expect(
			(await call("checkout-pause", { paused: false }, cookie)).status,
		).toBe(200);
		expect((await order(commerce(), "paused-checkout-key-2")).status).toBe(
			"ACCEPTED",
		);
		const audit = (
			await (await call("audit", undefined, cookie)).json()
		).data.map((a: { action: string }) => a.action);
		expect(audit).toEqual(
			expect.arrayContaining(["login", "checkout.pause", "checkout.resume"]),
		);
	});
	it("pages the operator log, newest first, filtered by action and text", async () => {
		const { call, login } = await setup();
		const cookie = await login();
		for (let i = 0; i < 12; i++) {
			await call(
				"checkout-pause",
				{ paused: true, reason: `Kiểm kho ${i}` },
				cookie,
			);
			await call("checkout-pause", { paused: false }, cookie);
		}
		const page = async (query: string) =>
			(await (await call(`audit-list?${query}`, undefined, cookie)).json())
				.data;
		const first = await page("pageSize=10");
		expect(first).toMatchObject({ total: 25, page: 1, pageSize: 10 });
		expect(first.items).toHaveLength(10);
		expect(first.items[0].action).toBe("checkout.resume");
		expect(first.actions).toEqual([
			"checkout.pause",
			"checkout.resume",
			"login",
		]);
		expect((await page("pageSize=10&page=3")).items).toHaveLength(5);
		expect(
			(await page("action=checkout.pause&q=kiem%20kho%2011")).items,
		).toMatchObject([{ detail: { reason: "Kiểm kho 11" } }]);
		for (const bad of ["pageSize=15", "page=0", "action=DROP", "x=1"])
			expect((await call(`audit-list?${bad}`, undefined, cookie)).status).toBe(
				400,
			);
		expect((await call("audit-list")).status).toBe(401);
	});
	it("has no web-only hide switch: what is on sale comes from the shop source (owner 28/10)", async () => {
		const { call, login, commerce } = await setup();
		const cookie = await login();
		for (const route of ["products", "product-list"])
			expect((await call(route, undefined, cookie)).status).toBe(404);
		expect(
			(
				await call(
					"product-visibility",
					{ slug: "chan-vay-chu-a-xoe", hidden: true, reason: "x" },
					cookie,
				)
			).status,
		).toBe(404);
		expect(commerce().product("chan-vay-chu-a-xoe").slug).toBe(
			"chan-vay-chu-a-xoe",
		);
	});
	it("lists orders whose source result is still unknown for staff review", async () => {
		const { call, login, commerce } = await setup({
			fixtureCreateOutcome: "unknown-after-create",
		});
		const cookie = await login();
		const r = await order(commerce(), "review-queue-key-1");
		expect(r.status).toBe("PROCESSING");
		const status = (await (await call("status", undefined, cookie)).json())
			.data;
		expect(status.integration).toMatchObject({
			mode: "fixture",
			connected: false,
		});
		expect(status.checkout).toEqual({ paused: false });
		expect(status.reviewQueue).toEqual([
			expect.objectContaining({ intentRef: r.intentRef, status: "PROCESSING" }),
		]);
		expect(JSON.stringify(status)).not.toMatch(/0900000000|Khách thử/);
	});
	it("tells an order the CRM refused from one still waiting and one given up, and an alert that did not go out (29/12/2026)", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-admin-"));
		const { call, login } = await setup({ dataDir }, "crm", dataDir);
		const db = new Database(join(dataDir, "commerce.sqlite"));
		db.exec(
			"CREATE TABLE IF NOT EXISTS intents(id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL)",
		);
		const add = (ref: string, crm: object, status = "PROCESSING") =>
			db.prepare("INSERT INTO intents(id,owner,payload) VALUES(?,?,?)").run(
				ref,
				"o",
				JSON.stringify({
					sourceOrderRef: ref,
					result: { status, intentRef: "INTENT-" + ref, source: "crm" },
					crm: { createdAt: Date.now(), ...crm },
				}),
			);
		add("A-wait", {});
		add("B-refused", { failed: "out_of_stock", tell: "x" });
		add("C-expired", { failed: "expired" });
		add("D-done", {}, "ACCEPTED");
		db.close();
		const cookie = await login();
		const { reviewQueue } = (
			await (await call("status", undefined, cookie)).json()
		).data as {
			reviewQueue: { orderRef: string; outcome: string; untold: boolean }[];
		};
		expect(
			reviewQueue
				.map((r) => [r.orderRef, r.outcome, r.untold])
				.sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
		).toEqual([
			["A-wait", "waiting", false],
			["B-refused", "refused", true],
			["C-expired", "gave_up", false],
		]);
	});
	it("crm mode (Task 222): the source is the CRM, missing settings are named, the key never shows; no trial orders", async () => {
		const { call, login } = await setup({}, "crm");
		const cookie = await login();
		vi.stubEnv("COMMERCE_SOURCE", "crm");
		vi.stubEnv("CRM_API_URL", "");
		vi.stubEnv("CRM_SERVICE_KEY", "");
		const missing = (await (await call("status", undefined, cookie)).json())
			.data.integration;
		expect(missing).toMatchObject({ mode: "crm", connected: false });
		expect(missing.missingSettings.length).toBeGreaterThan(0);
		const key = `ek_${"abcdefghijkl"}_${"m".repeat(52)}`;
		vi.stubEnv("CRM_API_URL", "https://crm.example.test");
		vi.stubEnv("CRM_SERVICE_KEY", key);
		const body = await (await call("status", undefined, cookie)).text();
		expect(JSON.parse(body).data.integration).toEqual({
			mode: "crm",
			connected: true,
			note: "Sản phẩm, giá, tồn kho và đơn hàng do CRM quản lý.",
		});
		expect(body).not.toContain(key);
		expect(body).not.toContain("crm.example.test");
		expect(
			(await (await call("dry-run-orders", undefined, cookie)).json()).data,
		).toEqual([]);
	});
});
