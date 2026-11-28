import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import {
	type FakeCrm,
	startFakeCrm,
	TEST_SERVICE_KEY,
	times,
} from "../../../tests/support/fake-crm";
import { siteConfig } from "../site/config";
import { crmSettings } from "./settings";
import {
	type CrmResult,
	createCrmClient,
	DEFAULT_CRM_TIMEOUT_MS,
} from "./client";
import { classifyFailure, retryAfterMs } from "./errors";
import { LEGACY_SOURCE } from "../../features/checkout/legacy-source";

// Everything the client returns or throws, and everything printed during the file, is checked for the key at the end.
const seen: unknown[] = [];
const printed: string[] = [];
const consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map(
	(m) =>
		vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
			printed.push(
				args
					.map((a) =>
						a instanceof Error ? `${a.message} ${a.stack}` : String(a),
					)
					.join(" "),
			);
		}),
);
const keep = <T>(r: CrmResult<T>) => {
	seen.push(r);
	return r;
};

let crm: FakeCrm;
beforeAll(async () => {
	crm = await startFakeCrm();
});
afterAll(async () => {
	await crm.close();
	for (const s of consoleSpies) s.mockRestore();
	// [ADR-18] the service key never leaves in a result, an error or a log line.
	const everything = JSON.stringify(seen) + printed.join("\n");
	expect(everything).not.toContain(TEST_SERVICE_KEY);
	expect(everything).not.toContain(TEST_SERVICE_KEY.slice(16));
});
afterEach(() => {
	crm.up();
	crm.requests.length = 0;
	vi.useRealTimers();
});

const client = (o: { timeoutMs?: number } = {}) =>
	createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey, ...o });
const order = (externalRef: string) => ({
	externalRef,
	customer: { phone: "0900000000", name: "Khách thử" },
	shipAddress: {},
	lines: [],
	shippingFee: 30000,
	quoted: { fingerprint: "f", grandTotal: 330000 },
	submittedVia: "sync",
});

describe("CRM client: answers", () => {
	it("200 returns the data, the ETag and the service key as a Bearer header", async () => {
		crm.state.products = [];
		const r = keep(
			await client().get("/api/v1/web/catalog/products", { limit: "10" }),
		);
		expect(r).toMatchObject({
			ok: true,
			status: 200,
			data: { items: [] },
			replayed: false,
		});
		expect(r.ok && r.etag).toMatch(/^"[0-9a-f]{64}"$/);
		expect(crm.requests[0].headers.authorization).toBe(
			`Bearer ${TEST_SERVICE_KEY}`,
		);
		expect(crm.requests[0].query).toEqual({ limit: "10" });
	});

	it("a matching ETag gives notModified (304) with no data", async () => {
		const first = keep(await client().get("/api/v1/web/catalog/products"));
		const etag = first.ok ? first.etag : undefined;
		const r = keep(
			await client().get("/api/v1/web/catalog/products", undefined, etag),
		);
		expect(crm.requests[1].headers["if-none-match"]).toBe(etag);
		expect(r).toEqual({
			ok: true,
			status: 304,
			data: undefined,
			replayed: false,
			etag,
			notModified: true,
		});
	});

	it("503 with Retry-After: 2 → retry after 2000 ms", async () => {
		crm.script("webCreateOrder", {
			kind: "error",
			status: 503,
			error: "retry_later",
			retryAfter: 2,
		});
		const r = keep(
			await client().post("/api/v1/web/orders", order("w-503"), {
				idempotencyKey: "w-503",
			}),
		);
		expect(r).toEqual({
			ok: false,
			kind: "retry",
			retryAfterMs: 2000,
			error: "retry_later",
		});
	});

	it("503 without Retry-After → retry after the 1 s default", async () => {
		crm.script("webCreateOrder", {
			kind: "error",
			status: 503,
			error: "web_orders_paused",
		});
		const r = keep(
			await client().post("/api/v1/web/orders", order("w-paused"), {
				idempotencyKey: "w-paused",
			}),
		);
		expect(r).toEqual({
			ok: false,
			kind: "retry",
			retryAfterMs: 1000,
			error: "web_orders_paused",
		});
	});

	it("409 request_in_progress → retry; 409 out_of_stock → final with its body", async () => {
		crm.script("webCreateOrder", {
			kind: "error",
			status: 409,
			error: "request_in_progress",
		});
		const busy = keep(
			await client().post("/api/v1/web/orders", order("w-409"), {
				idempotencyKey: "w-409",
			}),
		);
		expect(busy).toEqual({
			ok: false,
			kind: "retry",
			retryAfterMs: 1000,
			error: "request_in_progress",
		});

		crm.script("webCreateOrder", {
			kind: "out_of_stock",
			variantId: "v-1",
			available: 0,
		});
		const gone = keep(
			await client().post("/api/v1/web/orders", order("w-oos"), {
				idempotencyKey: "w-oos",
			}),
		);
		expect(gone).toMatchObject({
			ok: false,
			kind: "final",
			status: 409,
			error: "out_of_stock",
			body: { variantId: "v-1", available: 0 },
		});
	});

	it("422 → final with the error code (quote_changed carries the new quote)", async () => {
		crm.script("webCreateOrder", {
			kind: "quote_changed",
			quote: { grandTotal: 350000 },
		});
		const r = keep(
			await client().post("/api/v1/web/orders", order("w-422"), {
				idempotencyKey: "w-422",
			}),
		);
		expect(r).toMatchObject({
			ok: false,
			kind: "final",
			status: 422,
			error: "quote_changed",
			body: { quote: { grandTotal: 350000 } },
		});
	});

	it("429 → retry with its Retry-After", async () => {
		crm.script("webCreateOrder", {
			kind: "error",
			status: 429,
			error: "too_fast",
			retryAfter: 30,
		});
		const r = keep(
			await client().post("/api/v1/web/orders", order("w-429"), {
				idempotencyKey: "w-429",
			}),
		);
		expect(r).toEqual({
			ok: false,
			kind: "retry",
			retryAfterMs: 30000,
			error: "too_fast",
		});
	});

	it("other 5xx, an HTML error page and an unreadable 200 → unreachable", async () => {
		crm.script("webCatalogTaxonomy", {
			kind: "error",
			status: 500,
			error: "internal",
		});
		expect(keep(await client().get("/api/v1/web/catalog/taxonomy"))).toEqual({
			ok: false,
			kind: "unreachable",
			cause: "http_500",
		});
		crm.script("webCatalogTaxonomy", {
			kind: "reply",
			reply: { status: 502, headers: { "Content-Type": "text/html" } },
		});
		expect(keep(await client().get("/api/v1/web/catalog/taxonomy"))).toEqual({
			ok: false,
			kind: "unreachable",
			cause: "http_502",
		});
		// The fake always sends valid JSON, so the broken body comes from a stub fetch.
		const broken = createCrmClient({
			baseUrl: crm.url,
			serviceKey: TEST_SERVICE_KEY,
			fetchImpl: async () => new Response("{oops", { status: 200 }),
		});
		expect(keep(await broken.get("/api/v1/web/catalog/taxonomy"))).toEqual({
			ok: false,
			kind: "unreachable",
			cause: "bad_response",
		});
	});

	it("an unknown 4xx without a body → final http_<status>", async () => {
		crm.script("webCatalogTaxonomy", { kind: "reply", reply: { status: 403 } });
		expect(
			keep(await client().get("/api/v1/web/catalog/taxonomy")),
		).toMatchObject({
			ok: false,
			kind: "final",
			status: 403,
			error: "http_403",
		});
	});

	it("wrong key → 401 final unauthenticated (the fake checks the Bearer key)", async () => {
		const other = createCrmClient({
			baseUrl: crm.url,
			serviceKey: `ek_${"c".repeat(12)}_${"d".repeat(52)}`,
		});
		expect(keep(await other.get("/api/v1/web/catalog/taxonomy"))).toMatchObject(
			{ ok: false, kind: "final", status: 401, error: "unauthenticated" },
		);
	});
});

describe("CRM client: no answer", () => {
	it("hangs 5 s with the default timeoutMs 4000 → unreachable timeout at 4 s", async () => {
		vi.useFakeTimers();
		let aborted = -1;
		const hanging: typeof fetch = (_input, init) =>
			new Promise((resolve, reject) => {
				const t = setTimeout(() => resolve(new Response("{}")), 5000);
				init?.signal?.addEventListener("abort", () => {
					aborted = Date.now();
					clearTimeout(t);
					reject(new DOMException("The operation was aborted.", "AbortError"));
				});
			});
		const started = Date.now();
		const pending = createCrmClient({
			baseUrl: crm.url,
			serviceKey: TEST_SERVICE_KEY,
			fetchImpl: hanging,
		}).get("/api/v1/web/catalog/taxonomy");
		await vi.advanceTimersByTimeAsync(DEFAULT_CRM_TIMEOUT_MS);
		expect(keep(await pending)).toEqual({
			ok: false,
			kind: "unreachable",
			cause: "timeout",
		});
		expect(aborted - started).toBe(4000);
	});

	it("headers arrive but the body stalls → unreachable timeout (the timeout covers reading the body)", async () => {
		crm.script("webCatalogTaxonomy", { kind: "stall-body" });
		const t0 = Date.now();
		expect(
			keep(
				await client({ timeoutMs: 200 }).get("/api/v1/web/catalog/taxonomy"),
			),
		).toEqual({
			ok: false,
			kind: "unreachable",
			cause: "timeout",
		});
		expect(Date.now() - t0).toBeLessThan(2000);
	});

	it("a real hung CRM is cut at timeoutMs", async () => {
		crm.script("webCatalogTaxonomy", { kind: "hang" });
		const t0 = Date.now();
		expect(
			keep(
				await client({ timeoutMs: 200 }).get("/api/v1/web/catalog/taxonomy"),
			),
		).toEqual({
			ok: false,
			kind: "unreachable",
			cause: "timeout",
		});
		expect(Date.now() - t0).toBeLessThan(2000);
	});

	it("CRM down → unreachable network error, then fine again when it is back", async () => {
		crm.down();
		const r = keep(await client().get("/api/v1/web/catalog/taxonomy"));
		expect(r.ok === false && r.kind === "unreachable" && r.cause).toMatch(
			/^network:/,
		);
		crm.up();
		crm.handle("webCatalogTaxonomy", () => ({
			status: 200,
			body: { categories: [], attributes: [], tags: [] },
		}));
		expect(
			keep(await client().get("/api/v1/web/catalog/taxonomy")),
		).toMatchObject({ ok: true, status: 200 });
	});

	it("nothing listening → unreachable network error", async () => {
		const dead = createCrmClient({
			baseUrl: "http://127.0.0.1:9",
			serviceKey: TEST_SERVICE_KEY,
		});
		const r = keep(await dead.get("/api/v1/web/catalog/taxonomy"));
		expect(r.ok === false && r.kind === "unreachable" && r.cause).toMatch(
			/^network:/,
		);
	});
});

describe("CRM client: idempotency", () => {
	it("sends the Idempotency-Key it was given, the same on every attempt, and X-Attempt", async () => {
		crm.script(
			"webCreateOrder",
			...times(2, {
				kind: "error",
				status: 503,
				error: "retry_later",
				retryAfter: 1,
			}),
		);
		const c = client();
		const results = [];
		for (let attempt = 1; attempt <= 3; attempt++)
			results.push(
				keep(
					await c.post("/api/v1/web/orders", order("app-123"), {
						idempotencyKey: "app-123",
						attempt,
					}),
				),
			);
		expect(results.map((r) => (r.ok ? "ok" : r.kind))).toEqual([
			"retry",
			"retry",
			"ok",
		]);
		expect(crm.requests.map((r) => r.headers["idempotency-key"])).toEqual([
			"app-123",
			"app-123",
			"app-123",
		]);
		expect(crm.requests.map((r) => r.headers["x-attempt"])).toEqual([
			"1",
			"2",
			"3",
		]);
		expect(crm.state.orders.has("app-123")).toBe(true);
	});

	it("answer lost after the CRM wrote → unreachable; resend with the same key → stored answer, one order", async () => {
		crm.script("webCreateOrder", { kind: "lose-answer" });
		const c = client();
		const lost = keep(
			await c.post("/api/v1/web/orders", order("app-lost"), {
				idempotencyKey: "app-lost",
			}),
		);
		expect(lost.ok === false && lost.kind).toBe("unreachable");
		const again = keep(
			await c.post("/api/v1/web/orders", order("app-lost"), {
				idempotencyKey: "app-lost",
			}),
		);
		expect(again).toMatchObject({ ok: true, status: 201, replayed: true });
		const ordersForRef = [...crm.state.orders.keys()].filter(
			(k) => k === "app-lost",
		);
		expect(ordersForRef).toHaveLength(1);
		expect(again.ok && (again.data as { orderId: string }).orderId).toBe(
			crm.state.orders.get("app-lost")?.orderId,
		);
	});

	it("never invents a key: no Idempotency-Key header when none is passed (the CRM then refuses, final)", async () => {
		const r = keep(
			await client().post("/api/v1/web/orders", order("app-nokey")),
		);
		expect(crm.requests[0].headers["idempotency-key"]).toBeUndefined();
		expect(r).toMatchObject({
			ok: false,
			kind: "final",
			status: 400,
			error: "idempotency_key_required",
		});
		expect(crm.state.orders.has("app-nokey")).toBe(false);
	});

	it("same key with another body → final idempotency_key_reused, nothing created (as the CRM, ADR-41)", async () => {
		const c = client();
		expect(
			keep(
				await c.post("/api/v1/web/orders", order("app-reuse"), {
					idempotencyKey: "app-reuse",
				}),
			),
		).toMatchObject({ ok: true });
		const changed = { ...order("app-reuse"), shippingFee: 0 };
		expect(
			keep(
				await c.post("/api/v1/web/orders", changed, {
					idempotencyKey: "app-reuse",
				}),
			),
		).toMatchObject({
			ok: false,
			kind: "final",
			status: 422,
			error: "idempotency_key_reused",
		});
		expect(crm.state.orders.get("app-reuse")?.request).toMatchObject({
			shippingFee: 30000,
		});
	});

	it("queued order the CRM would re-price is created with priceReview (QĐ15); sync gets quote_changed", async () => {
		crm.script(
			"webCreateOrder",
			{ kind: "quote_changed" },
			{ kind: "quote_changed" },
		);
		const sync = keep(
			await client().post("/api/v1/web/orders", order("app-q1"), {
				idempotencyKey: "app-q1",
			}),
		);
		expect(sync).toMatchObject({
			ok: false,
			kind: "final",
			error: "quote_changed",
		});
		const queued = keep(
			await client().post(
				"/api/v1/web/orders",
				{ ...order("app-q2"), submittedVia: "queued" },
				{ idempotencyKey: "app-q2" },
			),
		);
		expect(queued).toMatchObject({
			ok: true,
			status: 201,
			data: { priceReview: true },
		});
		expect(crm.state.orders.get("app-q2")?.priceReview).toBe(true);
	});

	it("refuses a key the CRM would reject, before sending", async () => {
		await expect(
			client().post("/api/v1/web/orders", {}, { idempotencyKey: "has space" }),
		).rejects.toThrow(/Idempotency-Key/);
		expect(crm.requests).toHaveLength(0);
	});
});

describe("CRM client: the key only goes to web paths", () => {
	it.each([
		"/api/v1/orders",
		"/api/v1/web",
		"/api/v1/web/../orders",
		"/api/v1/web/%2e%2e/orders",
		"/api/v1/web/.%2E/orders",
		"/api/v1/web/%2E./%2e%2E/orders",
		"//evil.example/api/v1/web/x",
		"https://evil.example/api/v1/web/x",
		"/api/v1/web/orders?x=1",
	])("refuses %s without sending", async (path) => {
		const error = await client()
			.get(path)
			.then(
				() => "",
				(e: Error) => e.message,
			);
		seen.push(error);
		expect(error).toMatch(/not a web API path/);
		expect(crm.requests).toHaveLength(0);
	});

	it("refuses %2e paths even under a base path (the key stays under <base>/api/v1/web/)", async () => {
		const calls: string[] = [];
		const spy: typeof fetch = async (input) => {
			calls.push(String(input));
			return new Response("{}");
		};
		const c = createCrmClient({
			baseUrl: "https://web-api.example/crm",
			serviceKey: TEST_SERVICE_KEY,
			fetchImpl: spy,
		});
		await expect(
			c.post("/api/v1/web/%2e%2e/%2e%2e/%2e%2e/x", {}),
		).rejects.toThrow(/not a web API path/);
		expect(calls).toEqual([]);
	});

	it("does not follow redirects (the key would go with them)", async () => {
		crm.script("webCatalogTaxonomy", {
			kind: "reply",
			reply: {
				status: 302,
				headers: { Location: `${crm.url}/api/v1/web/catalog/products` },
			},
		});
		const r = keep(await client().get("/api/v1/web/catalog/taxonomy"));
		expect(r.ok === false && r.kind === "unreachable" && r.cause).toMatch(
			/^network:/,
		);
	});

	it("keeps a base path in CRM_API_URL", async () => {
		const calls: string[] = [];
		const spy: typeof fetch = async (input) => {
			calls.push(String(input));
			return new Response("{}", { status: 200 });
		};
		await createCrmClient({
			baseUrl: "https://web-api.example/crm/",
			serviceKey: TEST_SERVICE_KEY,
			fetchImpl: spy,
		}).get("/api/v1/web/availability", { variantIds: "a,b" });
		expect(calls).toEqual([
			"https://web-api.example/crm/api/v1/web/availability?variantIds=a%2Cb",
		]);
	});

	it("an empty key is refused at creation", () => {
		expect(() => createCrmClient({ baseUrl: crm.url, serviceKey: "" })).toThrow(
			/empty/,
		);
	});
});

describe("classification helpers", () => {
	it("Retry-After as an HTTP date and garbage", () => {
		const now = Date.parse("2026-11-25T00:00:00Z");
		expect(retryAfterMs("Wed, 25 Nov 2026 00:00:05 GMT", now)).toBe(5000);
		expect(retryAfterMs("Wed, 24 Nov 2026 00:00:05 GMT", now)).toBe(0);
		expect(retryAfterMs("soon", now)).toBe(1000);
		expect(retryAfterMs(null, now)).toBe(1000);
	});
	it("a 409 that is not request_in_progress is final", () => {
		expect(classifyFailure(409, null, { error: "conflict" })).toMatchObject({
			kind: "final",
			error: "conflict",
		});
	});
});

describe("CRM settings (src/server/site/config.ts)", () => {
	const KEY = `ek_${"abcdefghijkl"}_${"m".repeat(52)}`;
	it("COMMERCE_SOURCE unset → fixture; the removed COMMERCE_MODE and the old source name are not honoured (Task 222)", () => {
		expect(crmSettings({})).toEqual({
			commerceSource: "fixture",
			flashSaleEnabled: false,
			crm: undefined,
			problems: [],
		});
		expect(crmSettings({ COMMERCE_MODE: LEGACY_SOURCE })).toEqual({
			commerceSource: "fixture",
			flashSaleEnabled: false,
			crm: undefined,
			problems: [],
		});
		for (const raw of [LEGACY_SOURCE, "bogus"])
			expect(
				crmSettings({ COMMERCE_MODE: LEGACY_SOURCE, COMMERCE_SOURCE: raw }),
			).toMatchObject({
				commerceSource: "fixture",
				crm: undefined,
				problems: ["COMMERCE_SOURCE is not crm or fixture"],
			});
	});
	it("crm with a valid URL and key", () => {
		expect(
			crmSettings({
				COMMERCE_SOURCE: "crm",
				CRM_API_URL: "https://web-api.example/",
				CRM_SERVICE_KEY: KEY,
				FLASH_SALE_ENABLED: "1",
			}),
		).toEqual({
			commerceSource: "crm",
			flashSaleEnabled: true,
			crm: { apiUrl: "https://web-api.example", serviceKey: KEY },
			problems: [],
		});
	});
	it("crm with missing or bad values names the problem, never the value", () => {
		const bad = crmSettings({
			COMMERCE_SOURCE: "crm",
			DEPLOYMENT_STAGE: "live",
			CRM_API_URL: "http://web-api.example",
			CRM_SERVICE_KEY: "ek_short_secretvalue",
		});
		expect(bad.crm).toBeUndefined();
		expect(bad.problems).toEqual([
			"CRM_API_URL must be an https:// URL",
			"CRM_SERVICE_KEY is missing or not an ek_… key",
		]);
		expect(JSON.stringify(bad.problems)).not.toContain("secretvalue");
		expect(
			crmSettings({
				COMMERCE_SOURCE: "crm",
				CRM_API_URL: "https://u:p@web-api.example",
				CRM_SERVICE_KEY: KEY,
			}).crm,
		).toBeUndefined();
		expect(
			crmSettings({
				COMMERCE_SOURCE: "crm",
				CRM_API_URL: "http://127.0.0.1:4190",
				CRM_SERVICE_KEY: KEY,
			}).crm,
		).toBeDefined();
	});
	it("FLASH_SALE_ENABLED is off by default and only works with the CRM", () => {
		expect(crmSettings({ COMMERCE_SOURCE: "crm" }).flashSaleEnabled).toBe(
			false,
		);
		expect(
			crmSettings({ COMMERCE_SOURCE: "crm", FLASH_SALE_ENABLED: "yes" })
				.flashSaleEnabled,
		).toBe(false);
		expect(
			crmSettings({ COMMERCE_SOURCE: "fixture", FLASH_SALE_ENABLED: "true" })
				.flashSaleEnabled,
		).toBe(false);
	});
	it("siteConfig (whose type the footer uses in the browser) never carries CRM values", () => {
		const site = siteConfig({
			COMMERCE_SOURCE: "crm",
			CRM_API_URL: "https://web-api.example",
			CRM_SERVICE_KEY: KEY,
		});
		expect(JSON.stringify(site)).not.toContain(KEY);
		expect(JSON.stringify(site)).not.toContain("web-api.example");
	});
});
