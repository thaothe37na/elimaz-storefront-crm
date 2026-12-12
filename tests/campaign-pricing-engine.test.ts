import { describe, expect, it } from "vitest";
import {
	applyPromotions,
	type FlashProgram,
} from "../src/server/promotions/engine";

const now = Date.parse("2026-10-26T12:00:00Z");
const program = (id: string, allowCoupon: boolean): FlashProgram => ({
	id,
	name: id,
	startsAt: "2026-10-25T00:00:00Z",
	endsAt: "2026-10-28T00:00:00Z",
	prices: { v: 80 },
	campaign: { id, revision: 1, allowCoupon, name: id, percent: 20 },
});
describe("campaign winner pricing", () => {
	it("applies campaigns independently from CRM flash and rejects coupons by winner policy", () => {
		const r = applyPromotions(
			{
				lines: [{ variantId: "v", unitPrice: 100, quantity: 1 }],
				couponCode: "TEST",
			},
			{
				now,
				flags: { flash: false, campaigns: true, voucher: true, loyalty: false },
				flash: [program("b", true), program("a", false)],
				findCoupon: () => ({
					code: "TEST",
					valueType: 1,
					value: 10,
					startsAt: "2026-01-01T00:00:00Z",
					endsAt: "2027-01-01T00:00:00Z",
					active: true,
					remainingUses: 1,
					productCodes: [],
					notWithSale: false,
				}),
			},
		);
		expect(r.lines[0].unitPrice).toBe(80);
		expect(r.lines[0].campaign?.id).toBe("a");
		expect(r.couponError).toBe("NO_ELIGIBLE_ITEMS");
	});
	it("does not apply campaigns with their flag off", () => {
		expect(
			applyPromotions(
				{ lines: [{ variantId: "v", unitPrice: 100, quantity: 1 }] },
				{
					now,
					flags: { flash: true, voucher: false, loyalty: false },
					flash: [program("a", false)],
					findCoupon: () => undefined,
				},
			).lines[0].unitPrice,
		).toBe(100);
	});
});
it("does not let a losing campaign block a cheaper CRM winner, retaining whole-cart voucher thresholds", () => {
	const campaign = program("a", false);
	campaign.campaign!.percent = 10;
	const r = applyPromotions(
		{
			lines: [
				{ variantId: "v", unitPrice: 100, quantity: 1 },
				{ variantId: "other", unitPrice: 100, quantity: 1 },
			],
			couponCode: "TEST",
		},
		{
			now,
			flags: { flash: true, campaigns: true, voucher: true, loyalty: false },
			flash: [
				campaign,
				{ ...program("crm", true), campaign: undefined, prices: { v: 80 } },
			],
			findCoupon: () => ({
				code: "TEST",
				valueType: 1,
				value: 10,
				startsAt: "2026-01-01T00:00:00Z",
				endsAt: "2027-01-01T00:00:00Z",
				active: true,
				remainingUses: 1,
				minOrder: 170,
				productCodes: [],
				notWithSale: false,
			}),
		},
	);
	expect(r.lines[0].campaign).toBeUndefined();
	expect(r.coupon?.amount).toBe(10);
	expect(r.merchandiseTotal).toBe(170);
});
it("takes the campaign percentage off the price being charged, not a cached catalog price (M3)", () => {
	const stale = program("a", true);
	stale.prices.v = 80; // computed from an older list price of 100
	const r = applyPromotions(
		{ lines: [{ variantId: "v", unitPrice: 200, quantity: 1 }] },
		{
			now,
			flags: { flash: false, campaigns: true, voucher: false, loyalty: false },
			flash: [stale],
			findCoupon: () => undefined,
		},
	);
	expect(r.lines[0].unitPrice).toBe(160);
});
