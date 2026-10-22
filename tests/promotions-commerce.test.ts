import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCommerce, toNhanhOrder } from "../src/server/commerce/service";

// Commerce ↔ promotions engine wiring (spec 22/Q03–Q05) using the staging fixture programs:
// TEST-FLASH-1 sells test-skirt-navy-xl at 449.000đ now; ELIMAZTHU10 = 10%, max 50.000đ, from 300.000đ, not with sale items.
const recipient = {
	name: "Khách thử",
	mobile: "0900000000",
	address: "Địa chỉ thử nghiệm",
	cityId: 101,
	wardId: 10101,
	locationVersion: "v2" as const,
};
async function setup(freeShipThreshold: number | null = null) {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-promo-"));
	return createCommerce({
		mode: "fixture",
		deployment: "staging",
		origin: "http://127.0.0.1:4175",
		dataDir,
		freeShipThreshold,
	});
}
async function quote(
	api: ReturnType<typeof createCommerce>,
	variantId: string,
	extra: { couponCode?: string } = {},
) {
	const lines = [{ variantId, quantity: 1 }];
	const options = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
		...extra,
	});
	return { options, q };
}
afterEach(() => {
	vi.unstubAllEnvs();
});

describe("promotions in quote and checkout", () => {
	it("changes nothing while every promotion flag is off", async () => {
		const api = await setup();
		const { q } = await quote(api, "test-skirt-navy-xl", {
			couponCode: "ELIMAZTHU10",
		});
		expect(q.lines).toEqual([
			{
				variantId: "test-skirt-navy-xl",
				quantity: 1,
				unitPrice: 499000,
				lineTotal: 499000,
			},
		]);
		expect(q.merchandiseTotal).toBe(499000);
		expect(q.promotion).toMatchObject({
			couponCode: "ELIMAZTHU10",
			couponError: "FEATURE_DISABLED",
		});
	});
	it("prices an active flash sale on the server, keeps the list price and never outlives the program", async () => {
		vi.stubEnv("PROMO_FLASH_ENABLED", "1");
		const api = await setup();
		const { q } = await quote(api, "test-skirt-navy-xl");
		expect(q.lines[0]).toMatchObject({
			unitPrice: 449000,
			listPrice: 499000,
			lineTotal: 449000,
		});
		expect(q.merchandiseTotal).toBe(449000);
		expect(Date.parse(q.expiresAt)).toBeLessThanOrEqual(
			Date.now() + 10 * 60000,
		);
		api.catalog();
		await new Promise((r) => setTimeout(r, 0));
		const variant = api
			.catalog()
			.items.flatMap((p) => p.variants)
			.find((v) => v.id === "test-skirt-navy-xl") as Record<string, unknown>;
		expect(variant).toMatchObject({ unitPrice: 499000, saleUnitPrice: 449000 });
	});
	it("applies a voucher and re-checks freeship on the discounted merchandise", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const api = await setup(390000);
		const { options, q } = await quote(api, "test-shirt-pink-m", {
			couponCode: "elimazthu10",
		});
		expect(options.options[0].customerFee).toBe(0); // 399.000đ before the voucher
		expect(q.promotion?.coupon).toEqual({ code: "ELIMAZTHU10", amount: 39900 });
		expect(q.lines[0]).toMatchObject({ unitPrice: 399000, discount: 39900 });
		expect(q.merchandiseTotal).toBe(359100);
		expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 30000 });
		expect(q.payableTotal).toBe(389100);
		const r = await api.checkout("a", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "promo-checkout-key-1",
		});
		expect(r.status).toBe("ACCEPTED");
		expect((await api.order("a", r.orderRef as string)).payableTotal).toBe(
			389100,
		);
	});
	it("explains a voucher that cannot apply instead of silently changing totals", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		vi.stubEnv("PROMO_FLASH_ENABLED", "1");
		const api = await setup();
		const sale = await quote(api, "test-skirt-navy-xl", {
			couponCode: "ELIMAZTHU10",
		});
		expect(sale.q.promotion?.couponError).toBe("NO_ELIGIBLE_ITEMS");
		expect(sale.q.merchandiseTotal).toBe(449000);
		const unknown = await quote(api, "test-shirt-pink-m", {
			couponCode: "KHONGCO",
		});
		expect(unknown.q.promotion?.couponError).toBe("NOT_FOUND");
		expect(unknown.q.merchandiseTotal).toBe(399000);
	});
	it("requires a new quote when a promotion no longer holds at submit", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const api = await setup();
		const { q } = await quote(api, "test-shirt-pink-m", {
			couponCode: "ELIMAZTHU10",
		});
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "0");
		await expect(
			api.checkout("a", {
				quoteId: q.id,
				quoteVersion: 1,
				idempotencyKey: "promo-checkout-key-2",
			}),
		).rejects.toThrow(/REQUOTE_REQUIRED/);
	});
});

describe("voucher mapping to Nhanh order/add", () => {
	const base = {
		externalRef: "ELIMAZ-test",
		recipient,
		lines: [{ sourceVariantId: 2175, quantity: 3, unitPrice: 100000 }],
	};
	const connection = { depotId: 228219, sourceName: "Website" };
	it("sends the exact voucher total as one cash order discount and records the code, without collecting money", () => {
		const o = toNhanhOrder(
			{ ...base, orderDiscount: 100, couponCode: "ELIMAZTHU10" },
			connection,
		);
		expect(o.payment).toEqual({
			discountAmount: 100,
			discountType: "cash",
			couponCode: "ELIMAZTHU10",
		});
		expect(o.payment).not.toHaveProperty("depositAmount");
		expect(o.payment).not.toHaveProperty("transferAmount");
		expect(o.products).toEqual([
			{ id: 2175, quantity: 3, price: 100000, priceVatMode: 1 },
		]);
		expect(toNhanhOrder(base, connection)).not.toHaveProperty("payment");
		expect(() =>
			toNhanhOrder({ ...base, orderDiscount: 300001 }, connection),
		).toThrow(/INVALID_INPUT/);
	});
});
