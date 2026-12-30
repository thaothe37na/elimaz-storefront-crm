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

	it("offers every CRM option in its order: the preferred carrier first and ticked, then the cheapest (Task 492)", async () => {
		const r = await options();
		// Since CRM Task 490 the order carries the shopper's pick (shippingChoice), so every carrier is offered again.
		expect(
			r.options.map((o) => [
				o.carrierName,
				o.serviceName,
				o.customerFee,
				o.preferred ?? false,
			]),
		).toEqual([
			["Viettel Post", "Chuyển phát nhanh", 32_000, true],
			["SPX Express", "Tiêu chuẩn", 25_000, false],
			["Best Express", "Tiết kiệm", 28_000, false],
		]);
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

	it("the preferred carrier failing: the carriers that answered, cheapest first, none ticked by the CRM", async () => {
		crm.state.shipping.carriers = [SPX, BEST, { ...VTP, fails: true }];
		const r = await options();
		expect(r.options.map((o) => [o.carrierName, o.customerFee])).toEqual([
			["SPX Express", 25_000],
			["Best Express", 28_000],
		]);
		expect(r.options.some((o) => o.preferred)).toBe(false);
		crm.state.shipping.carriers = [
			{ ...SPX, fails: true },
			BEST,
			{ ...VTP, fails: true },
		];
		expect((await options()).options.map((o) => o.carrierName)).toEqual([
			"Best Express",
		]);
	});

	it("several services of the preferred carrier: each offered, only the first ticked", async () => {
		crm.state.shipping.carriers = [
			SPX,
			{ ...VTP, service: "Hỏa tốc", fee: 55_000 },
			VTP,
		];
		const r = await options();
		expect(
			r.options.map((o) => [o.serviceName, o.customerFee, o.preferred]),
		).toEqual([
			["Chuyển phát nhanh", 32_000, true],
			["Hỏa tốc", 55_000, undefined],
			["Tiêu chuẩn", 25_000, undefined],
		]);
	});

	it("a carrier's service number is never shown: SPX 1 and 2 by name, other numbers as the default; the CRM still gets the number (29/12/2026)", async () => {
		crm.state.shipping.carriers = [
			{ ...SPX, service: "1", fee: 20_000 },
			{ ...SPX, service: "2", fee: 30_000 },
			{ ...SPX, service: "9", fee: 40_000 },
			{ ...BEST, service: "1", fee: 50_000 },
			{ ...VTP, preferred: false, service: "Giao trong ngày", fee: 60_000 },
		];
		const lines = [
			{ variantId: CRM_VARIANT_PREFIX + variantId(1, 0), quantity: 1 },
		];
		const r = await api().shippingOptions(OWNER, { lines, recipient });
		expect(r.options.map((o) => o.serviceName)).toEqual([
			"Tiêu chuẩn",
			"Hỏa tốc",
			"Tiêu chuẩn",
			"Tiêu chuẩn",
			"Giao trong ngày",
		]);
		await api().quote(OWNER, {
			lines,
			recipient,
			shippingOptionRef: r.options[1].ref,
		});
		const asked = crm.requests.filter((x) => x.operation === "webQuote").at(-1)
			?.body as { shippingChoice: { service: string } };
		expect(asked.shippingChoice.service).toBe("2");
	});

	it("a parcel past the CRM's quote limits (100 kg): no option, the CRM is not asked, no fee guessed", async () => {
		const r = await options([{ variantId: HEAVY, quantity: 17 }]);
		expect(r.options).toEqual([]);
		expect(asked()).toHaveLength(0);
		// 16 × 6 kg = 96 kg: asked as usual.
		expect(
			(await options([{ variantId: HEAVY, quantity: 16 }])).options,
		).toHaveLength(3);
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

	it("the shopper sees the CRM order code and can look the order up by it (owner 16/12)", async () => {
		const r = await options();
		const q = await api().quote(OWNER, {
			lines,
			recipient,
			shippingOptionRef: r.options[0].ref,
		});
		const result = await api().checkout(OWNER, {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: "ship-key-code-0001",
		});
		const orderRef = result.orderRef as string;
		const code = [...crm.state.orders.values()].at(-1)?.code as string;
		expect(code).toMatch(/^W\d+$/);
		expect((await api().order(OWNER, orderRef)).code).toBe(code);
		// Another device: the code in lower case plus the phone opens the same order; a wrong phone does not.
		expect(
			api().lookupOrder("other-device", {
				orderRef: code.toLowerCase(),
				mobile: recipient.mobile,
			}),
		).toEqual({ publicRef: orderRef });
		expect(() =>
			api().lookupOrder("third-device", {
				orderRef: code,
				mobile: "0900000000",
			}),
		).toThrow();
		// Walking the sequential codes with the shopper's phone stops after 10 wrong codes in an hour.
		for (let i = 0; i < 10; i++)
			expect(() =>
				api().lookupOrder("walker", {
					orderRef: "W9" + String(i).padStart(5, "0"),
					mobile: recipient.mobile,
				}),
			).toThrow("NOT_FOUND");
		expect(() =>
			api().lookupOrder("walker", { orderRef: code, mobile: recipient.mobile }),
		).toThrow("RATE_LIMITED");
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

	describe("the CRM unreachable: the shop's fallback fee the CRM last sent (owner 05/12, option 1) [WB14]", () => {
		const createdOrders = () =>
			crm.requests
				.filter((x) => x.operation === "webCreateOrder")
				.map((x) => x.body as CrmSchemas["WebOrderRequest"]);
		const fallbackOption = (fee: number) => ({
			ref: expect.any(String),
			carrierName: ESTIMATED_CARRIER,
			serviceName: ESTIMATED_SERVICE,
			customerFee: fee,
			preferred: true,
			expiresAt: expect.any(String),
		});
		/** The CRM tells the fallback fee on webShippingCarriers (asked of the CRM; absent today). */
		const carriersSay = (fallbackFee: number | null) =>
			crm.handle("webShippingCarriers", () => ({
				status: 200,
				body: {
					carriers: [SPX, BEST, VTP].map(
						({ accountId, carrierKey, name, preferred }) => ({
							accountId,
							carrierKey,
							name,
							preferred,
						}),
					),
					fallbackFee,
				},
			}));
		/** Learns the fee from a quote where only the fallback answered, then the carriers work again. */
		const learnFromQuote = async (fee: number) => {
			const carriers = crm.state.shipping.carriers;
			crm.state.shipping.carriers = carriers.map((c) => ({
				...c,
				fails: true,
			}));
			crm.state.shipping.fallbackFee = fee;
			await options();
			crm.state.shipping.carriers = carriers;
		};

		it("learnt from the CRM's estimated option, then the CRM down: one ticked option at that fee under the fallback label", async () => {
			await learnFromQuote(35_000);
			// Carriers answer again: the CRM's own list, the fallback is not offered.
			expect((await options()).options.map((o) => o.carrierName)).toEqual([
				"Viettel Post",
				"SPX Express",
				"Best Express",
			]);
			crm.down();
			expect((await options()).options).toEqual([fallbackOption(35_000)]);
		});

		it("the order at the fallback fee goes queued, is sent exactly once when the CRM is back, and carries the fee as the pick", async () => {
			await learnFromQuote(35_000);
			crm.down();
			const [o] = (await options()).options;
			const q = await api().quote(OWNER, {
				lines,
				recipient,
				shippingOptionRef: o.ref,
			});
			expect(quoteSchema.safeParse(q).success).toBe(true);
			expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 35_000 });
			expect(q.payableTotal).toBe(935_000);
			const first = await api().checkout(OWNER, {
				quoteId: q.id,
				quoteVersion: q.version,
				idempotencyKey: "fallback-key-0001",
			});
			expect(first.status).toBe("PROCESSING");
			expect(crm.state.orders.size).toBe(0);
			const t0 = Date.now();
			expect(await api().recoverStuck(t0 + 31_000)).toBe(0);
			// Only the shipping pick decides priceReview below (the fake flags every queued order it re-prices).
			crm.state.priceOrders = false;
			crm.up();
			for (const at of [100_000, 250_000, 500_000, 1_000_000])
				await api().recoverStuck(t0 + at);
			expect(crm.state.orders.size).toBe(1);
			const sent = createdOrders().at(-1) as CrmSchemas["WebOrderRequest"];
			expect(sent).toMatchObject({
				submittedVia: "queued",
				shippingFee: 35_000,
				shippingChoice: { fee: 35_000, quote: { provinceCode: "01" } },
				quoted: { grandTotal: 935_000 },
			});
			expect(sent.shippingChoice).not.toHaveProperty("accountId");
			expect(new Set(createdOrders().map((b) => b.externalRef)).size).toBe(1);
			// Same fee as the shop's: nothing for staff to check on shipping.
			expect([...crm.state.orders.values()]).toMatchObject([
				{ priceReview: false },
			]);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "ACCEPTED",
			});
		});

		it("the shop changed its fallback fee while the website was cut off: the queued order is still created, flagged for staff (priceReview)", async () => {
			await learnFromQuote(35_000);
			crm.down();
			const [o] = (await options()).options;
			const q = await api().quote(OWNER, {
				lines,
				recipient,
				shippingOptionRef: o.ref,
			});
			await api().checkout(OWNER, {
				quoteId: q.id,
				quoteVersion: q.version,
				idempotencyKey: "fallback-key-0002",
			});
			crm.state.shipping.fallbackFee = 40_000;
			crm.state.priceOrders = false;
			crm.up();
			const t0 = Date.now();
			for (const at of [100_000, 250_000, 500_000, 1_000_000])
				await api().recoverStuck(t0 + at);
			expect([...crm.state.orders.values()]).toMatchObject([
				{ priceReview: true },
			]);
		});

		it("never told a fallback fee (the shop has none on): the CRM down still blocks, as today (QĐ19)", async () => {
			await options();
			crm.down();
			expect(await errorOf(options())).toEqual({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
		});

		it("the CRM answering 503 retry_later (no fallback fee, carriers failing): blocked, the remembered fee is not used", async () => {
			await learnFromQuote(35_000);
			crm.state.shipping.carriers = [{ ...VTP, fails: true }];
			crm.state.shipping.fallbackFee = null;
			expect(await errorOf(options())).toEqual({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
		});

		it("fallbackFee on webShippingCarriers: a number is learnt, null (turned off) forgets it and the CRM down blocks again", async () => {
			carriersSay(30_000);
			await api().carrierCatalog();
			crm.down();
			expect((await options()).options).toEqual([fallbackOption(30_000)]);
			crm.up();
			carriersSay(null);
			resetCrmRuntimes(); // a fresh process: the carriers list is read again (and the memory comes from crm.sqlite)
			await api().carrierCatalog();
			crm.down();
			expect(await errorOf(options())).toEqual({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
		});

		it("kept in crm.sqlite: a restart while the CRM is down still offers the fee", async () => {
			await learnFromQuote(35_000);
			resetCrmRuntimes();
			crm.down();
			expect((await options()).options).toEqual([fallbackOption(35_000)]);
		});

		it("free shipping still applies to the fallback fee", async () => {
			await learnFromQuote(35_000);
			extra = { freeShipThreshold: 500_000 };
			crm.down();
			const [o] = (await options()).options;
			expect(o).toMatchObject({ customerFee: 0, fullFee: 35_000 });
		});
	});

	it("an empty list from the CRM is an empty list (checkout's 'no service for this address')", async () => {
		crm.handle("webShippingQuote", () => ({
			status: 200,
			body: { options: [] },
		}));
		expect((await options()).options).toEqual([]);
	});

	it("rows that make no sense are not offered; the usable ones are, one ticked at most", async () => {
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
			[
				["A", true],
				["B", false],
			],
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

	describe("the shopper's pick goes to the CRM (shippingChoice, Task 492 / CRM Task 490)", () => {
		const SHIP_BODY = {
			provinceCode: "01",
			wardCode: "00004",
			weightGrams: 1000,
			value: 900_000,
			cod: 900_000,
		};
		const pick = async (name: string) => {
			const r = await options();
			const o = r.options.find((x) => x.carrierName === name);
			if (!o) throw new Error(`no option ${name}`);
			return o;
		};
		const quoteWith = (ref: string, couponCode?: string) =>
			api().quote(OWNER, {
				lines,
				recipient,
				shippingOptionRef: ref,
				...(couponCode ? { couponCode } : {}),
			});
		const order = (
			q: { id: string; version: number },
			key = "pick-key-0000001",
		) =>
			api().checkout(OWNER, {
				quoteId: q.id,
				quoteVersion: q.version,
				idempotencyKey: key,
			});
		const sentQuotes = () =>
			crm.requests
				.filter((x) => x.operation === "webQuote")
				.map((x) => x.body as CrmSchemas["WebQuoteRequest"]);
		const sentOrders = () =>
			crm.requests
				.filter((x) => x.operation === "webCreateOrder")
				.map((x) => x.body as CrmSchemas["WebOrderRequest"]);

		it("a carrier other than the preferred one: the quote and the order carry its account, service, fee and the quote body; one order at its fee", async () => {
			const spx = await pick("SPX Express");
			const q = await quoteWith(spx.ref);
			expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 25_000 });
			expect(q.payableTotal).toBe(925_000);
			const choice = {
				accountId: acct(1),
				service: "Tiêu chuẩn",
				fee: 25_000,
				quote: SHIP_BODY,
			};
			expect(sentQuotes().every((b) => b.shippingChoice)).toBe(true);
			expect(sentQuotes().at(-1)?.shippingChoice).toEqual(choice);
			// The account id stays between the website server and the CRM.
			expect(JSON.stringify(q)).not.toContain(acct(1));
			const result = await order(q);
			expect(result).toMatchObject({ status: "ACCEPTED", source: "crm" });
			const sent = sentOrders();
			expect(sent).toHaveLength(1);
			expect(sent[0]).toMatchObject({
				submittedVia: "sync",
				shippingFee: 25_000,
				shippingChoice: choice,
				shipAddress: { provinceCode: "01", wardCode: "00004" },
				quoted: { grandTotal: 925_000 },
			});
			expect([...crm.state.orders.values()]).toMatchObject([
				{ grandTotal: 925_000, priceReview: false },
			]);
		});

		it("free shipping: the order pays 0, the pick carries the carrier's own fee", async () => {
			extra = { freeShipThreshold: 500_000 };
			const best = await pick("Best Express");
			const q = await quoteWith(best.ref);
			expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 0 });
			expect(await order(q)).toMatchObject({ status: "ACCEPTED" });
			expect(sentOrders()[0]).toMatchObject({
				shippingFee: 0,
				shippingChoice: { accountId: acct(2), fee: 28_000 },
				quoted: { grandTotal: 900_000 },
			});
		});

		it("the shop's fallback fee: the pick has no account or service, only the fee", async () => {
			crm.state.shipping.carriers = [{ ...VTP, fails: true }];
			crm.state.shipping.fallbackFee = 35_000;
			const r = await options();
			const q = await quoteWith(r.options[0].ref);
			expect(await order(q)).toMatchObject({ status: "ACCEPTED" });
			expect(sentOrders()[0].shippingChoice).toEqual({
				fee: 35_000,
				quote: SHIP_BODY,
			});
		});

		it("a coupon the CRM did not apply is dropped, the pick is kept (the fingerprint covers it)", async () => {
			const spx = await pick("SPX Express");
			const q = await quoteWith(spx.ref, "SAIMA");
			expect(q.promotion?.couponError).toBe("NOT_FOUND");
			expect(sentQuotes()).toHaveLength(2);
			expect(sentQuotes()[1].couponCode).toBeUndefined();
			expect(sentQuotes()[1].shippingChoice?.accountId).toBe(acct(1));
			expect(await order(q)).toMatchObject({ status: "ACCEPTED" });
			expect(sentOrders()[0].shippingChoice?.accountId).toBe(acct(1));
		});

		it("a coupon applied with a pick: one order at the CRM's total", async () => {
			crm.state.coupons.set("GIAM50", { amount: 50_000 });
			const spx = await pick("SPX Express");
			const q = await quoteWith(spx.ref, "GIAM50");
			expect(q.payableTotal).toBe(875_000);
			expect(await order(q)).toMatchObject({ status: "ACCEPTED" });
			expect(sentOrders()[0]).toMatchObject({
				couponCode: "GIAM50",
				shippingChoice: { accountId: acct(1), fee: 25_000 },
				quoted: { grandTotal: 875_000 },
			});
		});

		it("the carrier hidden from the web after the list loaded: quote refused (SHIPPING_CHANGED), the option forgotten, no order", async () => {
			const spx = await pick("SPX Express");
			crm.state.shipping.carriers = [BEST, VTP];
			expect(await errorOf(quoteWith(spx.ref))).toEqual({
				code: "SHIPPING_CHANGED",
				status: 409,
			});
			// The refused option cannot be quoted again: the shopper picks from a fresh list.
			expect(await errorOf(quoteWith(spx.ref))).toEqual({
				code: "SHIPPING_OPTION_INVALID",
				status: 409,
			});
			expect(sentOrders()).toHaveLength(0);
			const fresh = await options();
			expect(fresh.options.map((o) => o.carrierName)).toEqual([
				"Viettel Post",
				"Best Express",
			]);
		});

		it("the carrier's fee moved after the list loaded: quote refused (SHIPPING_CHANGED); the new list has the new fee", async () => {
			const spx = await pick("SPX Express");
			crm.state.shipping.carriers = [{ ...SPX, fee: 27_000 }, BEST, VTP];
			expect(await errorOf(quoteWith(spx.ref))).toEqual({
				code: "SHIPPING_CHANGED",
				status: 409,
			});
			const again = await pick("SPX Express");
			expect(again.customerFee).toBe(27_000);
			const q = await quoteWith(again.ref);
			expect(q.payableTotal).toBe(927_000);
		});

		it("the fee moved between the quote and the order: 422 shipping_fee_mismatch → REQUOTE_REQUIRED, no order, a retry does not send again", async () => {
			const spx = await pick("SPX Express");
			const q = await quoteWith(spx.ref);
			crm.state.shipping.carriers = [{ ...SPX, fee: 27_000 }, BEST, VTP];
			expect(await errorOf(order(q))).toEqual({
				code: "REQUOTE_REQUIRED",
				status: 409,
			});
			expect(crm.state.orders.size).toBe(0);
			expect(await errorOf(order(q))).toEqual({
				code: "REQUOTE_REQUIRED",
				status: 409,
			});
			expect(sentOrders()).toHaveLength(1);
		});

		it("the carrier hidden between the quote and the order: 422 shipping_carrier_unavailable → REQUOTE_REQUIRED, no order", async () => {
			const spx = await pick("SPX Express");
			const q = await quoteWith(spx.ref);
			crm.state.shipping.carriers = [BEST, VTP];
			expect(await errorOf(order(q))).toEqual({
				code: "REQUOTE_REQUIRED",
				status: 409,
			});
			expect(crm.state.orders.size).toBe(0);
			// A new pick from a fresh list orders normally (new quote, new key).
			const best = await pick("Best Express");
			const q2 = await quoteWith(best.ref);
			expect(await order(q2, "pick-key-0000002")).toMatchObject({
				status: "ACCEPTED",
			});
			expect(sentOrders().at(-1)).toMatchObject({
				shippingFee: 28_000,
				shippingChoice: { accountId: acct(2) },
			});
		});

		it("the picked carrier no longer quoting (others still do): the CRM refuses the pick → SHIPPING_CHANGED, no order", async () => {
			const spx = await pick("SPX Express");
			crm.state.shipping.carriers = [{ ...SPX, fails: true }, BEST, VTP];
			expect(await errorOf(quoteWith(spx.ref))).toEqual({
				code: "SHIPPING_CHANGED",
				status: 409,
			});
			expect(sentOrders()).toHaveLength(0);
		});

		it("the pick cannot be checked at quote time (nothing quotable, CRM 503): priced from the copy, the order goes queued with the pick and the CRM flags it for staff", async () => {
			const spx = await pick("SPX Express");
			crm.state.shipping.carriers = [
				{ ...SPX, fails: true },
				{ ...BEST, fails: true },
				{ ...VTP, fails: true },
			];
			const q = await quoteWith(spx.ref);
			expect(q.payableTotal).toBe(925_000);
			await order(q);
			expect(sentOrders()[0]).toMatchObject({
				submittedVia: "queued",
				shippingFee: 25_000,
				shippingChoice: { accountId: acct(1), fee: 25_000 },
			});
			expect([...crm.state.orders.values()]).toMatchObject([
				{ priceReview: true },
			]);
		});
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
			saveCarrierSettings(d, valid, "a", new Date(), "fixture"),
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

		it("GET carriers reads the CRM (source crm); saving is refused with 410 moved_to_crm (Task 465)", async () => {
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
			expect(saved.status).toBe(410);
			expect(await saved.json()).toEqual({
				error: { code: "moved_to_crm" },
			});
			// Refused before the body is read: even a malformed one gets 410, not 400.
			const malformed = await call("carriers/save", { x: 1 }, cookie);
			expect(malformed.status).toBe(410);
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
