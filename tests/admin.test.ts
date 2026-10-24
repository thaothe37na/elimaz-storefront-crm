import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
) {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-admin-"));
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
		mode: "fixture",
		products: () => commerce().catalog({ size: 100 }).items,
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
			path.split("/"),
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
	it("hides a model from the web without touching the source catalog", async () => {
		const { call, login, commerce } = await setup();
		const cookie = await login();
		const slug = "chan-vay-chu-a-xoe";
		expect(
			(await call("product-visibility", { slug, hidden: true }, cookie)).status,
		).toBe(400);
		expect(
			(
				await call(
					"product-visibility",
					{ slug, hidden: true, reason: "Ảnh chưa đúng màu" },
					cookie,
				)
			).status,
		).toBe(200);
		const api = commerce();
		expect(api.catalog({ size: 100 }).items.some((p) => p.slug === slug)).toBe(
			false,
		);
		expect(() => api.product(slug)).toThrow(/NOT_FOUND/);
		expect(() => api.inventory("test-skirt-navy-xl")).toThrow(
			/VARIANT_UNAVAILABLE/,
		);
		const listed = (await (await call("products", undefined, cookie)).json())
			.data;
		expect(listed.find((p: { slug: string }) => p.slug === slug)).toMatchObject(
			{ hidden: true, reason: "Ảnh chưa đúng màu", by: "staff@elimaz.vn" },
		);
		await call("product-visibility", { slug, hidden: false }, cookie);
		expect(commerce().product(slug).slug).toBe(slug);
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
});
