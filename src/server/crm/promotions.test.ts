// Coupons through the CRM (Task 213, M5-30), against the fake CRM: the voucher box asks webQuote (never the website's
// coupon data), a birthday code tied to a phone works on the quote and order with that phone and only there, the
// voucher box before the phone is known shows a gift this website sent, and refusals keep the words the checkout has.
// [WB05] [WB11]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	crmProduct,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { birthdays } from "../birthday/service";
import { createCommerce, stopCrmOrderTimers } from "../commerce/service";
import { createSupport } from "../support/service";
import { GIFT_PREFIX } from "./birthdays";
import { createCatalogSync } from "./catalog-sync";
import { type CrmSchemas, createCrmClient } from "./client";
import { CRM_VARIANT_PREFIX } from "./mapping";
import { forgetOrderViews } from "./orders";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

const OWNER = "a".repeat(64);
const W1 = CRM_VARIANT_PREFIX + variantId(1, 0);
const W2 = CRM_VARIANT_PREFIX + variantId(1, 1);
const PHONE = "0912345678";
const recipient = {
	name: "Nguyễn Thị Lan",
	mobile: PHONE,
	address: "12 Phố Huế, tầng 3",
	cityId: 1,
	wardId: 4,
	locationVersion: "v2" as const,
};

describe("coupons through the CRM (crm mode)", () => {
	let crm: FakeCrm;
	let dir: string;
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-promo-"));
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [crmProduct(1), crmProduct(2)];
		crm.state.priceOrders = true;
		crm.state.shipping.carriers = [
			{
				accountId: "7e57ca11-0000-4000-8000-000000000007",
				carrierKey: "test",
				name: "Hãng thử",
				preferred: false,
				service: "Tiêu chuẩn",
				fee: 30_000,
			},
		];
		await createCatalogSync({
			client: createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey }),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		stopCrmOrderTimers();
		resetCrmRuntimes();
		forgetOrderViews();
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
		});
	const quotes = () =>
		crm.requests
			.filter((r) => r.operation === "webQuote")
			.map((r) => r.body as CrmSchemas["WebQuoteRequest"]);
	const preview = (
		couponCode: string,
		o: { mobile?: string; clientIp?: string; quantity?: number } = {},
	) =>
		api().previewPromotion(
			{
				couponCode,
				lines: [{ variantId: W1, quantity: o.quantity ?? 2 }],
				...(o.mobile ? { mobile: o.mobile } : {}),
			},
			o.clientIp ? { clientIp: o.clientIp } : {},
		);

	describe("the voucher box", () => {
		it("asks the CRM (webQuote, no fee, the shopper's Cloudflare IP) and shows its discount", async () => {
			crm.state.coupons.set("GIAM50", { amount: 50_000 });
			const r = await preview("giam50", { clientIp: "203.0.113.7" });
			expect(r).toEqual({
				coupon: { code: "GIAM50", amount: 50_000 },
				merchandiseTotal: 850_000,
			});
			expect(quotes()[0]).toMatchObject({
				couponCode: "GIAM50",
				shippingFee: 0,
				clientIp: "203.0.113.7",
			});
			expect(quotes()[0].customerPhone).toBeUndefined();
		});

		it("refusals keep the checkout's words; a wrong code is NOT_FOUND (counted by the route)", async () => {
			crm.state.coupons.set("HETHAN", { reason: "expired" });
			crm.state.coupons.set("HETLUOT", { reason: "exhausted" });
			expect((await preview("HETHAN")).couponError).toBe("EXPIRED");
			expect((await preview("HETLUOT")).couponError).toBe("USED_UP");
			expect((await preview("KHONGCO")).couponError).toBe("NOT_FOUND");
		});

		it("CRM down → UNAVAILABLE (the gift link is kept); too many wrong codes → RATE_LIMITED", async () => {
			crm.down();
			expect((await preview("GIAM50")).couponError).toBe("UNAVAILABLE");
			crm.up();
			crm.script("webQuote", {
				kind: "error",
				status: 429,
				error: "coupon_attempts_exceeded",
				retryAfter: 60,
			});
			await expect(preview("GIAM50")).rejects.toMatchObject({
				code: "RATE_LIMITED",
				status: 429,
			});
		});

		it("the website's own coupon data is never used in crm mode", async () => {
			// ELIMAZTHU10 is the fixture source's sample code: unknown to the CRM → not found.
			expect((await preview("ELIMAZTHU10")).couponError).toBe("NOT_FOUND");
		});
	});

	describe("a birthday code tied to a phone [WB05]", () => {
		beforeEach(() => {
			crm.state.coupons.set("SNAB12CD", { amount: 100_000, phone: PHONE });
		});

		it("voucher box with the buyer's phone: the CRM's answer for that phone", async () => {
			expect(await preview("SNAB12CD", { mobile: PHONE })).toEqual({
				coupon: { code: "SNAB12CD", amount: 100_000 },
				merchandiseTotal: 800_000,
			});
			expect(quotes()[0].customerPhone).toBe(PHONE);
			expect(
				(await preview("SNAB12CD", { mobile: "0987654321" })).couponError,
			).toBe("OTHER_PHONE");
		});

		it("before the phone is known: never another phone's code; the shop's gift amount while the gift is on", async () => {
			// Gift off in the CRM and nothing this website sent: not checked yet (the gift link stays), not "whose".
			expect((await preview("SNAB12CD")).couponError).toBe("UNAVAILABLE");
			// Gift on (a code staff messaged themselves): the shop's gift amount, like the fixture's voucher box.
			crm.state.birthdaySettings = {
				...crm.state.birthdaySettings,
				enabled: true,
				amount: 50_000,
				minOrder: 0,
			};
			resetCrmRuntimes();
			expect(
				await api().previewPromotion({
					couponCode: "SNAB12CD",
					lines: [{ variantId: W1, quantity: 2 }],
				}),
			).toEqual({
				coupon: { code: "SNAB12CD", amount: 50_000 },
				merchandiseTotal: 900_000,
			});
		});

		it("a phone typed that is not the one the code was given to: says whose (only then)", async () => {
			expect(
				(await preview("SNAB12CD", { mobile: "0987654321" })).couponError,
			).toBe("OTHER_PHONE");
		});

		it("before the phone is known: a gift this website sent shows its amount", async () => {
			birthdays(dir).setKv(
				`${GIFT_PREFIX}SNAB12CD`,
				JSON.stringify({
					amount: 100_000,
					minOrder: 500_000,
					validTo: Date.now() + 86_400_000,
					zalo: "sent",
					mail: null,
					given: true,
				}),
			);
			expect(await preview("SNAB12CD")).toEqual({
				coupon: { code: "SNAB12CD", amount: 100_000 },
				merchandiseTotal: 900_000,
			});
			// Once a phone is typed the CRM decides: another phone is refused even with the hint.
			expect(
				(await preview("SNAB12CD", { mobile: "0987654321" })).couponError,
			).toBe("OTHER_PHONE");
			expect((await preview("SNAB12CD", { quantity: 1 })).couponError).toBe(
				"MIN_ORDER",
			);
		});

		it("the quote and the order with that phone use it; the order carries the code and the phone", async () => {
			const lines = [
				{ variantId: W1, quantity: 1 },
				{ variantId: W2, quantity: 1 },
			];
			const ship = await api().shippingOptions(OWNER, { lines, recipient });
			const q = await api().quote(OWNER, {
				lines,
				recipient,
				shippingOptionRef: ship.options[0].ref,
				couponCode: "snab12cd",
			});
			expect(q.promotion?.coupon).toEqual({
				code: "SNAB12CD",
				amount: 100_000,
			});
			expect(q.payableTotal).toBe(900_000 - 100_000 + 30_000);
			const done = await api().checkout(OWNER, {
				quoteId: q.id,
				quoteVersion: q.version,
				idempotencyKey: "checkout-key-00000001",
			});
			expect(done.status).toBe("ACCEPTED");
			const order = crm.requests.find((r) => r.operation === "webCreateOrder")
				?.body as CrmSchemas["WebOrderRequest"];
			expect(order.couponCode).toBe("SNAB12CD");
			expect(order.customer.phone).toBe(PHONE);
			// The same wiring the order pages use (commerce/http.ts): a CRM order's requests go to the CRM.
			const client = api().crmClient();
			expect(client).not.toBeNull();
			const access = await api().authorizedOrder(OWNER, order.externalRef);
			expect(access.order.source).toBe("crm");
			const support = createSupport({
				dataDir: dir,
				authorizeOrder: (ref) => api().authorizedOrder(OWNER, ref),
				crm: { client: client as NonNullable<typeof client> },
			});
			const asked = await support.create(order.externalRef, {
				idempotencyKey: "support-key-00000001",
				type: "QUESTION",
				reason: "OTHER",
				message: "Shop cho hỏi khi nào giao ạ",
			});
			expect(asked.ref).toBe("YC-0001");
			expect(
				crm.requests.filter((r) => r.operation === "webCreateRequest"),
			).toHaveLength(1);
		});

		it("[WB11] the code used by another order meanwhile: the CRM refuses, no order, the new quote says used up", async () => {
			const lines = [{ variantId: W1, quantity: 2 }];
			const ship = await api().shippingOptions(OWNER, { lines, recipient });
			const q = await api().quote(OWNER, {
				lines,
				recipient,
				shippingOptionRef: ship.options[0].ref,
				couponCode: "SNAB12CD",
			});
			expect(q.promotion?.coupon?.amount).toBe(100_000);
			// The other order took the last use between quote and order (the CRM decides inside its transaction).
			crm.script("webCreateOrder", {
				kind: "error",
				status: 422,
				error: "coupon_invalid",
				extra: { reason: "exhausted" },
			});
			const order = () =>
				api()
					.checkout(OWNER, {
						quoteId: q.id,
						quoteVersion: q.version,
						idempotencyKey: "checkout-key-00000002",
					})
					.then(
						(x) => x.status,
						(e: { code: string }) => e.code,
					);
			expect(await order()).toBe("COUPON_USED_UP");
			// The same click again reads the kept answer, reason included.
			expect(await order()).toBe("COUPON_USED_UP");
			expect(crm.state.orders.size).toBe(0);
			crm.state.coupons.set("SNAB12CD", { reason: "exhausted" });
			const again = await api().quote(OWNER, {
				lines,
				recipient,
				shippingOptionRef: ship.options[0].ref,
				couponCode: "SNAB12CD",
			});
			expect(again.promotion?.couponError).toBe("USED_UP");
		});

		it.each([
			["customer_limit", "COUPON_USED_UP"],
			["expired", "COUPON_EXPIRED"],
			["min_subtotal", "COUPON_MIN_ORDER"],
			[undefined, "COUPON_NOT_FOUND"],
		])(
			"the CRM refuses the code when ordering (%s) → the checkout learns why (30/12/2026)",
			async (reason, code) => {
				const lines = [{ variantId: W1, quantity: 2 }];
				const ship = await api().shippingOptions(OWNER, { lines, recipient });
				const q = await api().quote(OWNER, {
					lines,
					recipient,
					shippingOptionRef: ship.options[0].ref,
					couponCode: "SNAB12CD",
				});
				crm.script("webCreateOrder", {
					kind: "error",
					status: 422,
					error: "coupon_invalid",
					...(reason ? { extra: { reason } } : {}),
				});
				await expect(
					api().checkout(OWNER, {
						quoteId: q.id,
						quoteVersion: q.version,
						idempotencyKey: "checkout-key-00000003",
					}),
				).rejects.toMatchObject({ code, status: 409 });
			},
		);

		it("another buyer's phone: the quote says whose code it is and prices without it", async () => {
			const lines = [{ variantId: W1, quantity: 1 }];
			const other = { ...recipient, mobile: "0987654321" };
			const ship = await api().shippingOptions(OWNER, {
				lines,
				recipient: other,
			});
			const q = await api().quote(OWNER, {
				lines,
				recipient: other,
				shippingOptionRef: ship.options[0].ref,
				couponCode: "SNAB12CD",
			});
			expect(q.promotion?.couponError).toBe("OTHER_PHONE");
			expect(q.promotion?.coupon).toBeUndefined();
			expect(q.payableTotal).toBe(450_000 + 30_000);
		});
	});
});
