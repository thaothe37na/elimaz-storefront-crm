import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST, POST as route } from "../src/app/api/engagement/[...path]/route";
import { createCrmClient } from "../src/server/crm/client";
import { readFeedback, stopFeedbackResend } from "../src/server/feedback/store";
import { resetRateLimits } from "../src/server/security/rate-limit";
import { type FakeCrm, startFakeCrm } from "./support/fake-crm";

const origin = "http://127.0.0.1:4175";
const preview = (body: string, ip = "203.0.113.20") =>
	POST(
		new Request(`${origin}/api/engagement/promotions/preview`, {
			method: "POST",
			headers: {
				Origin: origin,
				"Content-Type": "application/json",
				"cf-connecting-ip": ip,
			},
			body,
		}),
		{ params: Promise.resolve({ path: ["promotions", "preview"] }) },
	);
const valid = JSON.stringify({
	couponCode: "WEB50",
	lines: [{ variantId: "test-shirt-pink-m", quantity: 1 }],
});

describe("voucher preview endpoint", () => {
	beforeEach(async () => {
		resetRateLimits();
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		vi.stubEnv(
			"FIXTURE_DATA_DIR",
			await mkdtemp(join(tmpdir(), "elimaz-eng-route-")),
		);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		resetRateLimits();
	});
	it("allows 10 previews a minute per client in crm mode, then 429 RATE_LIMITED", async () => {
		// No CRM settings here, so each allowed preview answers 503; the limit is checked before any lookup.
		vi.stubEnv("COMMERCE_SOURCE", "crm");
		vi.stubEnv("CRM_API_URL", "");
		vi.stubEnv("CRM_SERVICE_KEY", "");
		for (let i = 0; i < 10; i++)
			expect((await preview(valid)).status).toBe(503);
		const refused = await preview(valid);
		expect(refused.status).toBe(429);
		expect(await refused.json()).toEqual({ error: { code: "RATE_LIMITED" } });
		expect((await preview(valid, "203.0.113.21")).status).toBe(503);
	});
	it("streams the body with a cap and keeps the 8000-character limit", async () => {
		expect((await preview("x".repeat(40000))).status).toBe(413);
		expect(
			(await preview(JSON.stringify({ couponCode: "é".repeat(8001) }))).status,
		).toBe(413);
		const ok = await preview(valid);
		expect(ok.status).toBe(200);
		expect((await ok.json()).data.couponError).toBe("NOT_FOUND");
	});
});

// 06/11 audit: every page reads the wishlist once; a guest is a normal answer (no 401 in the console), saving
// still needs a sign-in.
describe("wishlist endpoint for guests", () => {
	beforeEach(async () => {
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv(
			"FIXTURE_DATA_DIR",
			await mkdtemp(join(tmpdir(), "elimaz-eng-wish-")),
		);
	});
	afterEach(() => vi.unstubAllEnvs());
	const call = (method: string, path: string[], body?: string) =>
		route(
			new Request(`${origin}/api/engagement/${path.join("/")}`, {
				method,
				headers: { Origin: origin, "Content-Type": "application/json" },
				body,
			}),
			{ params: Promise.resolve({ path }) },
		);
	it("reading the list answers 200 with no data", async () => {
		const res = await call("GET", ["wishlist"]);
		expect(res.status).toBe(200);
		expect((await res.json()).data).toBeNull();
	});
	it("saving or removing still needs a sign-in", async () => {
		const item = JSON.stringify({
			slug: "chan-vay-chu-a-xoe",
			variantId: "v1",
		});
		expect((await call("POST", ["wishlist"], item)).status).toBe(401);
		expect(
			(await call("DELETE", ["wishlist", "chan-vay-chu-a-xoe"])).status,
		).toBe(401);
	});
});

// Task 465: COMMERCE_SOURCE=crm → the /gop-y form goes to the CRM (fake CRM here); the CRM down is not the shopper's
// problem (201, sent again later with the same key).
describe("feedback endpoint with the CRM as source", () => {
	let crm: FakeCrm;
	let dataDir: string;
	beforeEach(async () => {
		crm = await startFakeCrm();
		dataDir = await mkdtemp(join(tmpdir(), "elimaz-eng-fb-crm-"));
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("FIXTURE_DATA_DIR", dataDir);
		vi.stubEnv("COMMERCE_SOURCE", "crm");
		vi.stubEnv("CRM_API_URL", crm.url);
		vi.stubEnv("CRM_SERVICE_KEY", crm.serviceKey);
	});
	afterEach(async () => {
		vi.unstubAllEnvs();
		stopFeedbackResend();
		await crm.close();
	});
	const send = (body: unknown) =>
		route(
			new Request(`${origin}/api/engagement/feedback`, {
				method: "POST",
				headers: { Origin: origin, "Content-Type": "application/json" },
				body: JSON.stringify(body),
			}),
			{ params: Promise.resolve({ path: ["feedback"] }) },
		);
	const valid = {
		topic: "delivery",
		body: "Giao hàng nhanh, đóng gói rất cẩn thận.",
		consent: true,
	};
	it("201 and one row at the CRM; nothing in the website's own list", async () => {
		const res = await send(valid);
		expect(res.status).toBe(201);
		expect(crm.state.feedback).toHaveLength(1);
		expect(readFeedback().list().items).toHaveLength(0);
	});
	it("CRM down → still 201; queued and sent once it is back", async () => {
		crm.down();
		expect((await send(valid)).status).toBe(201);
		expect(readFeedback().waitingForCrm()).toBe(1);
		crm.up();
		const client = createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
		});
		await readFeedback().resendToCrm(client);
		expect(crm.state.feedback).toHaveLength(1);
	});
	it("a short text is refused as before (400), nothing sent", async () => {
		expect((await send({ ...valid, body: "ngắn" })).status).toBe(400);
		expect(crm.requests).toHaveLength(0);
	});
});
