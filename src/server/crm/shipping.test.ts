// Shipping through the CRM (Task 214, M5-31) [WB01]: checkout's options and fees come from webShippingQuote (the CRM's
// carriers, its preferred one first, its fallback fee), carriers from webShippingCarriers, delivery days from
// webDeliveryEstimates; saving carrier settings on the website is refused in crm mode. The fake CRM is a real HTTP
// server (tests/support/fake-crm.ts).
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	crmProduct,
	crmVariant,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import {
	quoteSchema,
	shippingOptionsSchema,
} from "../../features/checkout/contracts";
import { ADMIN_COOKIE, hashPassword } from "../admin/auth";
import { createAdminHandler } from "../admin/http";
import {
	type Config,
	createCommerce,
	stopCrmOrderTimers,
} from "../commerce/service";
import {
	crmCarrierSettings,
	readCarrierSettings,
	saveCarrierSettings,
} from "../shipping/carrier-settings";
import { createCatalogSync } from "./catalog-sync";
import { type CrmSchemas, createCrmClient } from "./client";
import { CRM_VARIANT_PREFIX } from "./mapping";
import {
	carrierNumber,
	ESTIMATED_CARRIER,
	ESTIMATED_SERVICE,
	mapEstimates,
	requestShippingQuote,
} from "./shipping";
import { createCrmSource, resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

const OWNER = "b".repeat(64);
const W1 = CRM_VARIANT_PREFIX + variantId(1, 0);
const W2 = CRM_VARIANT_PREFIX + variantId(2, 0);
const HEAVY = CRM_VARIANT_PREFIX + variantId(3, 0);
const recipient = {
	name: "Nguyễn Thị Lan",
	mobile: "0912345678",
	address: "12 Phố Huế, tầng 3",
	cityId: 1,
	wardId: 4,
	locationVersion: "v2" as const,
};
const acct = (n: number) => `7e57ca11-0000-4000-8000-00000000000${n}`;
const SPX = {
	accountId: acct(1),
	carrierKey: "spx",
	name: "SPX Express",
	preferred: false,
	service: "Tiêu chuẩn",
	fee: 25_000,
};
const BEST = {
	accountId: acct(2),
	carrierKey: "best",
	name: "Best Express",
	preferred: false,
	service: "Tiết kiệm",
	fee: 28_000,
};
const VTP = {
	accountId: acct(3),
	carrierKey: "viettelpost",
	name: "Viettel Post",
	preferred: true,
	service: "Chuyển phát nhanh",
	fee: 32_000,
};

describe("shipping through the CRM (createCommerce, crm mode) [WB01]", () => {
	let crm: FakeCrm;
	let dir: string;
	let extra: Partial<Config>;
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-shipping-"));
		extra = {};
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [
			crmProduct(1),
			crmProduct(2, {
				variants: [crmVariant(2, 0, { weightGrams: 900 })],
			}),
			crmProduct(3, {
				variants: [crmVariant(3, 0, { weightGrams: 6_000 })],
			}),
		];
		crm.state.priceOrders = true;
		crm.state.shipping.carriers = [SPX, BEST, VTP];
		await createCatalogSync({
			client: createCrmClient({
				baseUrl: crm.url,
				serviceKey: crm.serviceKey,
			}),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		stopCrmOrderTimers();
		resetCrmRuntimes();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const api = () =>
		createCommerce({
			mode: "crm",
			deployment: "live",
			origin: "https://elimaz.com.vn",
			dataDir: dir,
			crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
			crmBackground: false,
			freeShipThreshold: null,
			notify: () => undefined,
			...extra,
		});
	const lines = [{ variantId: W1, quantity: 2 }];
	// Parsed with the browser's schema: what checkout receives.
	const options = async (l = lines) =>
		shippingOptionsSchema.parse(
			await api().shippingOptions(OWNER, { lines: l, recipient }),
		);
	const asked = () =>
		crm.requests.filter((r) => r.operation === "webShippingQuote");
	const errorOf = async (p: Promise<unknown>) => {
		const e = (await p.then(
			() => null,
			(x: unknown) => x,
		)) as { code?: string; status?: number } | null;
		return e && { code: e.code, status: e.status };
	};

	it("offers one option: the CRM's first, its preferred carrier (not the cheapest), ticked", async () => {
		const r = await options();
		// The CRM order carries the fee, not the carrier: offering SPX at 25.000 would let the shopper pay for a
		// carrier the shop never hears about.
		expect(
			r.options.map((o) => [
				o.carrierName,
				o.serviceName,
				o.customerFee,
				o.preferred ?? false,
			]),
		).toEqual([["Viettel Post", "Chuyển phát nhanh", 32_000, true]]);
		// CRM account ids and carrier keys stay on the server.
		const text = JSON.stringify(r);
		expect(text).not.toContain(acct(1));
		expect(text).not.toContain("viettelpost");
		// Only province, ward, weight and money go to the CRM: no name, phone or street.
		expect(asked()).toHaveLength(1);
		expect(asked()[0].body).toEqual({
			provinceCode: "01",
			wardCode: "00004",
			weightGrams: 1000,
			value: 900_000,
			cod: 900_000,
		});
		expect(JSON.stringify(asked()[0].body)).not.toMatch(
			/0912345678|Nguyễn|Phố Huế/,
		);
	});

	it("weighs the parcel from the CRM's variant weights (500 g when a variant has none)", async () => {
		await options([
			{ variantId: W1, quantity: 1 },
			{ variantId: W2, quantity: 2 },
		]);
		expect(asked()[0].body).toMatchObject({ weightGrams: 500 + 2 * 900 });
	});

	it("the preferred carrier failing: the cheapest carrier that answered is offered", async () => {
		crm.state.shipping.carriers = [SPX, BEST, { ...VTP, fails: true }];
		const r = await options();
		expect(r.options.map((o) => [o.carrierName, o.customerFee])).toEqual([
			["SPX Express", 25_000],
		]);
		expect(r.options[0].preferred).toBeUndefined();
		crm.state.shipping.carriers = [
			{ ...SPX, fails: true },
			BEST,
			{ ...VTP, fails: true },
		];
		expect((await options()).options.map((o) => o.carrierName)).toEqual([
			"Best Express",
		]);
	});

	it("several services of the preferred carrier: its cheapest service, ticked", async () => {
		crm.state.shipping.carriers = [
			SPX,
			{ ...VTP, service: "Hỏa tốc", fee: 55_000 },
			VTP,
		];
		const r = await options();
		expect(
			r.options.map((o) => [o.serviceName, o.customerFee, o.preferred]),
		).toEqual([["Chuyển phát nhanh", 32_000, true]]);
	});

	it("a parcel past the CRM's quote limits (100 kg): no option, the CRM is not asked, no fee guessed", async () => {
		const r = await options([{ variantId: HEAVY, quantity: 17 }]);
		expect(r.options).toEqual([]);
		expect(asked()).toHaveLength(0);
		// 16 × 6 kg = 96 kg: asked as usual.
		expect(
			(await options([{ variantId: HEAVY, quantity: 16 }])).options,
		).toHaveLength(1);
		expect(asked()[0].body).toMatchObject({ weightGrams: 96_000 });
	});

	it("every carrier failing with a fallback fee: one option at the shop's fee, and the order carries it", async () => {
		crm.state.shipping.carriers = [
			{ ...SPX, fails: true },
			{ ...VTP, fails: true },
		];
		crm.state.shipping.fallbackFee = 35_000;
		const r = await options();
		expect(r.options).toEqual([
			{
				ref: expect.any(String),
				carrierName: ESTIMATED_CARRIER,
				serviceName: ESTIMATED_SERVICE,
				customerFee: 35_000,
				expiresAt: expect.any(String),
			},
		]);
		const q = await api().quote(OWNER, {
			lines,
			recipient,
			shippingOptionRef: r.options[0].ref,
		});
		expect(quoteSchema.safeParse(q).success).toBe(true);
		expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 35_000 });
		expect(q.payableTotal).toBe(935_000);
		const result = await api().checkout(OWNER, {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: "ship-key-00000001",
		});
		expect(result.status).toBe("ACCEPTED");
		const sent = crm.requests.find((x) => x.operation === "webCreateOrder")
			?.body as CrmSchemas["WebOrderRequest"];
		expect(sent.shippingFee).toBe(35_000);
		expect(sent.quoted.grandTotal).toBe(935_000);
	});

	it("every carrier failing and no fallback fee (503 retry_later): 503, as when fees cannot be loaded today (QĐ19)", async () => {
		crm.state.shipping.carriers = [{ ...VTP, fails: true }];
		expect(await errorOf(options())).toEqual({
			code: "CRM_UNAVAILABLE",
			status: 503,
		});
		// The CRM down: the same answer; nothing is offered from a guess.
		crm.down();
		expect(await errorOf(options())).toEqual({
			code: "CRM_UNAVAILABLE",
			status: 503,
		});
	});

	it("an empty list from the CRM is an empty list (checkout's 'no service for this address')", async () => {
		crm.handle("webShippingQuote", () => ({
			status: 200,
			body: { options: [] },
		}));
		expect((await options()).options).toEqual([]);
	});

	it("rows that make no sense are not offered; the first usable one is", async () => {
		crm.handle("webShippingQuote", () => ({
			status: 200,
			body: {
				options: [
					opt("Âm", -1),
					{ ...opt("A", 20_000), preferred: true },
					{ ...opt("B", 21_000), preferred: true },
					opt("Lẻ", 1.5),
					{ fee: 10_000, preferred: false, estimated: false },
					{ ...opt("Chuỗi", 0), fee: "30000" },
				],
			},
		}));
		const r = await options();
		expect(r.options.map((o) => [o.carrierName, o.preferred ?? false])).toEqual(
			[["A", true]],
		);
	});

	it("every row unusable is a broken answer (503), not 'no service for this address'", async () => {
		crm.handle("webShippingQuote", () => ({
			status: 200,
			body: { options: [opt("Âm", -1), { ...opt("", 20_000) }] },
		}));
		expect(await errorOf(options())).toEqual({
			code: "CRM_UNAVAILABLE",
			status: 503,
		});
	});

	it("free shipping stays the website's threshold: fee 0, the CRM's fee struck through, the quote at 0", async () => {
		extra = { freeShipThreshold: 500_000 };
		const r = await options();
		expect(r.options[0]).toMatchObject({
			carrierName: "Viettel Post",
			customerFee: 0,
			fullFee: 32_000,
		});
		const q = await api().quote(OWNER, {
			lines,
			recipient,
			shippingOptionRef: r.options[0].ref,
		});
		expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 0 });
		expect(q.payableTotal).toBe(900_000);
	});

	it("an option changed under the quote (other destination) is refused as before", async () => {
		const r = await options();
		expect(
			await errorOf(
				api().quote(OWNER, {
					lines,
					recipient: { ...recipient, wardId: 8 },
					shippingOptionRef: r.options[0].ref,
				}),
			),
		).toEqual({ code: "SHIPPING_OPTION_INVALID", status: 409 });
	});

	it("an address the CRM does not know: INVALID_INPUT, nothing asked", async () => {
		expect(
			await errorOf(
				api().shippingOptions(OWNER, {
					lines,
					recipient: { ...recipient, wardId: 26734 },
				}),
			),
		).toMatchObject({ code: "INVALID_INPUT" });
		expect(asked()).toHaveLength(0);
	});

	it("carrier catalogue: the CRM's carriers, its preferred one marked, read once a minute, kept while the CRM is down", async () => {
		let t = Date.parse("2026-11-25T03:00:00Z");
		vi.spyOn(Date, "now").mockImplementation(() => t);
		const carriers = () =>
			crm.requests.filter((r) => r.operation === "webShippingCarriers");
		const first = await api().carrierCatalog();
		expect(first).toEqual([
			{
				carrierId: carrierNumber(acct(1)),
				name: "SPX Express",
				serviceName: null,
				account: "spx",
				orders: 0,
			},
			{
				carrierId: carrierNumber(acct(2)),
				name: "Best Express",
				serviceName: null,
				account: "best",
				orders: 0,
			},
			{
				carrierId: carrierNumber(acct(3)),
				name: "Viettel Post",
				serviceName: null,
				account: "viettelpost",
				orders: 0,
				preferred: true,
			},
		]);
		expect(crmCarrierSettings(first)).toEqual({
			revision: 0,
			enabled: first.map((c) => c.carrierId),
			preferred: carrierNumber(acct(3)),
			source: "crm",
		});
		await api().carrierCatalog();
		expect(carriers()).toHaveLength(1);
		t += 45_000; // still within the minute
		await api().carrierCatalog();
		expect(carriers()).toHaveLength(1);
		t += 16_000;
		crm.state.shipping.carriers = [SPX];
		expect(await api().carrierCatalog()).toHaveLength(1);
		expect(carriers()).toHaveLength(2);
		t += 61_000;
		crm.down();
		expect(await api().carrierCatalog()).toHaveLength(1);
	});

	it("carrier catalogue never read and the CRM down: 503", async () => {
		crm.down();
		expect(await errorOf(api().carrierCatalog())).toEqual({
			code: "CRM_UNAVAILABLE",
			status: 503,
		});
	});

	it("delivery days by province from the CRM (source); checkout keeps the published promise", async () => {
		crm.state.shipping.estimates = [{ provinceCode: "01", days: 2.4 }];
		const source = createCrmSource(
			{ dataDir: dir, background: false },
			createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey }),
		);
		await source.crm.shipping.loadEstimates();
		expect(source.deliveryEstimate(1)).toEqual({
			minDays: 2,
			maxDays: 3,
			orders: 20,
		});
		// Fewer than 20 parcels to that province: not listed, the caller keeps its configured promise.
		expect(source.deliveryEstimate(79)).toBeUndefined();
		expect(source.deliveryEstimate()).toBeUndefined();
		const fixture = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir: dir,
		});
		expect(api().deliveryEstimate(1)).toEqual(fixture.deliveryEstimate(1));
	});
});

function opt(name: string, fee: number) {
	return {
		accountId: acct(9),
		carrierKey: name.toLowerCase(),
		carrierName: name,
		service: "Tiêu chuẩn",
		fee,
		preferred: false,
		estimated: false,
	};
}

describe("CRM shipping pieces", () => {
	const ask = (data: unknown) =>
		requestShippingQuote(
			{
				post: vi
					.fn()
					.mockResolvedValue({ ok: true, status: 200, data, replayed: false }),
			},
			{
				provinceCode: "01",
				wardCode: "00004",
				weightGrams: 500,
				value: 1,
				cod: 1,
			},
		);

	it("requestShippingQuote: keeps the CRM's order, one ticked at most, rows without a name or a sane fee dropped", async () => {
		const out = await ask({
			options: [
				{ ...opt("A", 20_000), preferred: true },
				{ ...opt("B", 21_000), preferred: true },
				opt("Lẻ", 1.5),
				opt("Quá", 10_000_001),
				// A carrier with no name: its key is an internal code, never shown.
				{ ...opt("", 9_000), carrierKey: "viettelpost" },
				{ fee: 15_000, preferred: false, estimated: true },
			],
		});
		expect(out.map((o) => [o.carrierName, o.customerFee, o.preferred])).toEqual(
			[
				["A", 20_000, true],
				["B", 21_000, false],
				[ESTIMATED_CARRIER, 15_000, false],
			],
		);
		expect(JSON.stringify(out.map(({ crm: _c, ...o }) => o))).not.toContain(
			"viettelpost",
		);
	});

	it("requestShippingQuote: an answer without options is a failure, not an empty list", async () => {
		const post = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			data: {},
			replayed: false,
		});
		await expect(
			requestShippingQuote(
				{ post },
				{
					provinceCode: "01",
					wardCode: "00004",
					weightGrams: 500,
					value: 1,
					cod: 1,
				},
			),
		).rejects.toMatchObject({ reason: "bad_response" });
	});

	it("mapEstimates: whole days around the median; nonsense left out", () => {
		const m = mapEstimates({
			provinces: [
				{ provinceCode: "01", days: 3 },
				{ provinceCode: "79", days: 0.4 },
				{ provinceCode: "48", days: -1 },
				{ provinceCode: "92", days: 400 },
			],
		});
		expect(Object.fromEntries(m)).toEqual({
			"01": { minDays: 3, maxDays: 3, orders: 20 },
			"79": { minDays: 1, maxDays: 1, orders: 20 },
		});
	});

	it("carrierNumber: stable, positive, distinct for different accounts", () => {
		expect(carrierNumber(acct(1))).toBe(carrierNumber(acct(1)));
		expect(carrierNumber(acct(1))).toBeGreaterThan(0);
		expect(carrierNumber(acct(1))).not.toBe(carrierNumber(acct(2)));
	});
});

describe("carrier settings when the CRM is the source", () => {
	const valid = { revision: 0, enabled: [2], preferred: 2 };

	it("saving on the website: 409 managed_in_crm, nothing written; other sources save as before", () => {
		const d = mkdtempSync(join(tmpdir(), "carriers-crm-"));
		expect(() => saveCarrierSettings(d, valid, "a", new Date(), "crm")).toThrow(
			expect.objectContaining({ code: "managed_in_crm", status: 409 }),
		);
		expect(existsSync(join(d, "carrier-settings.json"))).toBe(false);
		expect(
			saveCarrierSettings(d, valid, "a", new Date(), "nhanh"),
		).toMatchObject({ revision: 1, enabled: [2] });
		expect(readCarrierSettings(d).revision).toBe(1);
		rmSync(d, { recursive: true, force: true });
	});

	describe("the website's admin API", () => {
		const origin = "http://127.0.0.1:4175";
		afterEach(() => vi.unstubAllEnvs());
		async function admin(
			carrierCatalog: () => Promise<
				{
					carrierId: number;
					name: string;
					serviceName: string | null;
					account: string | null;
					orders: number;
					preferred?: true;
				}[]
			>,
		) {
			const dataDir = mkdtempSync(join(tmpdir(), "admin-crm-"));
			vi.stubEnv(
				"ADMIN_ACCOUNTS",
				`staff@elimaz.vn:${hashPassword("mat-khau-du-dai-1")}`,
			);
			const handle = createAdminHandler({
				dataDir,
				origin,
				mode: "fixture",
				commerceSource: "crm",
				carrierCatalog,
			});
			const call = (path: string, body?: unknown, cookie = "") =>
				handle(
					new Request(`${origin}/api/admin/${path}`, {
						method: body === undefined ? "GET" : "POST",
						headers: {
							Origin: origin,
							Cookie: cookie,
							...(body !== undefined
								? { "Content-Type": "application/json" }
								: {}),
						},
						body: body === undefined ? undefined : JSON.stringify(body),
					}),
					path.split("/"),
				);
			const login = await call("login", {
				email: "staff@elimaz.vn",
				password: "mat-khau-du-dai-1",
			});
			const cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
			expect(cookie.startsWith(`${ADMIN_COOKIE}=`)).toBe(true);
			return { dataDir, call, cookie };
		}

		it("GET carriers reads the CRM (source crm); saving is refused with 409 managed_in_crm", async () => {
			const { dataDir, call, cookie } = await admin(async () => [
				{
					carrierId: 11,
					name: "SPX Express",
					serviceName: null,
					account: "spx",
					orders: 0,
				},
				{
					carrierId: 12,
					name: "Viettel Post",
					serviceName: null,
					account: "viettelpost",
					orders: 0,
					preferred: true,
				},
			]);
			const got = await call("carriers", undefined, cookie);
			expect(got.status).toBe(200);
			const { data } = (await got.json()) as {
				data: Record<string, unknown> & { carriers: unknown[] };
			};
			expect(data).toMatchObject({
				source: "crm",
				revision: 0,
				enabled: [11, 12],
				preferred: 12,
			});
			expect(data.carriers).toHaveLength(2);
			const saved = await call(
				"carriers/save",
				{ revision: 0, enabled: [11], preferred: 11 },
				cookie,
			);
			expect(saved.status).toBe(409);
			expect(await saved.json()).toEqual({
				error: { code: "managed_in_crm" },
			});
			// Refused before the body is read: even a malformed one gets 409, not 400.
			const malformed = await call("carriers/save", { x: 1 }, cookie);
			expect(malformed.status).toBe(409);
			expect(existsSync(join(dataDir, "carrier-settings.json"))).toBe(false);
			rmSync(dataDir, { recursive: true, force: true });
		});

		it("GET carriers with the CRM not answering: 503", async () => {
			const { dataDir, call, cookie } = await admin(async () => {
				throw new Error("down");
			});
			const got = await call("carriers", undefined, cookie);
			expect(got.status).toBe(503);
			rmSync(dataDir, { recursive: true, force: true });
		});
	});
});
