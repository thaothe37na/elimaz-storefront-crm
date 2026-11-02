import { describe, expect, it } from "vitest";
import {
	allocate,
	applyPromotions,
	type Coupon,
	type FlashProgram,
	type PromoFlags,
} from "../src/server/promotions/engine";
import {
	mapNhanhCoupon,
	mapNhanhPriceList,
	promoFlags,
} from "../src/server/promotions/source";

const now = Date.parse("2026-10-21T05:00:00Z");
const allOn: PromoFlags = {
	voucher: true,
	flash: true,
	loyalty: true,
	pointValue: 1000,
};
const flash: FlashProgram[] = [
	{
		id: "F1",
		name: "Sale",
		startsAt: "2026-10-21T00:00:00Z",
		endsAt: "2026-10-22T00:00:00Z",
		prices: { skirt: 449000 },
	},
	{
		id: "F2",
		name: "Later",
		startsAt: "2026-10-25T00:00:00Z",
		endsAt: "2026-10-26T00:00:00Z",
		prices: { shirt: 300000 },
	},
];
const coupon: Coupon = {
	code: "GIAM10",
	valueType: 2,
	value: 10,
	valueMax: 50000,
	startsAt: "2026-10-01T00:00:00Z",
	endsAt: "2026-11-01T00:00:00Z",
	active: true,
	remainingUses: 5,
	minOrder: 300000,
	productCodes: [],
	notWithSale: true,
};
const lines = [
	{ variantId: "skirt", productCode: "ECV", unitPrice: 499000, quantity: 1 },
	{ variantId: "shirt", productCode: "EA", unitPrice: 399000, quantity: 2 },
];
const ctx = (flags = allOn, c: Coupon | undefined = coupon) => ({
	now,
	flags,
	flash,
	findCoupon: (code: string) => (c && code === c.code ? c : undefined),
});
describe("promotions engine (spec 22/Q03)", () => {
	it("allocates an amount exactly, never inventing or losing a đồng", () => {
		expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
		expect(allocate(0, [5, 5])).toEqual([0, 0]);
		const shares = allocate(79850, [449000, 798000]);
		expect(shares.reduce((s, v) => s + v, 0)).toBe(79850);
	});
	it("applies only running flash prices and reports the earliest end", () => {
		const r = applyPromotions({ lines }, ctx());
		expect(r.lines[0]).toMatchObject({
			unitPrice: 449000,
			listPrice: 499000,
			flashProgramId: "F1",
		});
		expect(r.lines[1].unitPrice).toBe(399000);
		expect(r.priceValidUntil).toBe("2026-10-22T00:00:00Z");
		expect(r.merchandiseTotal).toBe(449000 + 798000);
	});
	it("does nothing when features are off (fail-closed)", () => {
		const off = { voucher: false, flash: false, loyalty: false };
		const r = applyPromotions(
			{ lines, couponCode: "giam10", usePoints: 10, pointsBalance: 100 },
			ctx(off),
		);
		expect(r.merchandiseTotal).toBe(499000 + 798000);
		expect(r.couponError).toBe("FEATURE_DISABLED");
		expect(r.pointsError).toBe("FEATURE_DISABLED");
	});
	it("applies a percent voucher with its cap, skipping sale lines when not combinable", () => {
		const r = applyPromotions({ lines, couponCode: " giam10 " }, ctx());
		// 10% of 798.000 (shirts only, skirt is on sale) = 79.800, capped at 50.000.
		expect(r.coupon).toEqual({ code: "GIAM10", amount: 50000 });
		expect(r.lines[0].couponDiscount).toBe(0);
		expect(r.lines[1].couponDiscount).toBe(50000);
		expect(r.merchandiseTotal).toBe(449000 + 798000 - 50000);
	});
	it("rejects vouchers outside their rules", () => {
		const check = (patch: Partial<Coupon>, input = lines) =>
			applyPromotions(
				{ lines: input, couponCode: "GIAM10" },
				ctx(allOn, { ...coupon, ...patch }),
			).couponError;
		expect(check({ active: false })).toBe("INACTIVE");
		expect(check({ remainingUses: 0 })).toBe("USED_UP");
		expect(check({ endsAt: "2026-10-21T04:00:00Z" })).toBe("EXPIRED");
		expect(check({ startsAt: "2026-10-22T00:00:00Z" })).toBe("NOT_STARTED");
		expect(check({ minOrder: 2000000 })).toBe("MIN_ORDER");
		expect(check({}, [lines[0]])).toBe("NO_ELIGIBLE_ITEMS");
		expect(
			applyPromotions({ lines, couponCode: "KHAC" }, ctx()).couponError,
		).toBe("NOT_FOUND");
	});
	it("redeems points only for a verified balance and never below zero", () => {
		const unverified = applyPromotions({ lines, usePoints: 10 }, ctx());
		expect(unverified.pointsError).toBe("PHONE_NOT_VERIFIED");
		const over = applyPromotions(
			{ lines, usePoints: 10, pointsBalance: 5 },
			ctx(),
		);
		expect(over.pointsError).toBe("INSUFFICIENT");
		const ok = applyPromotions(
			{ lines, usePoints: 20, pointsBalance: 50 },
			ctx(),
		);
		expect(ok.points).toEqual({ used: 20, amount: 20000 });
		expect(ok.lines.reduce((s, l) => s + l.pointsDiscount, 0)).toBe(20000);
	});
});
describe("promotion sources (spec 22/Q04)", () => {
	it("keeps every feature off unless explicitly enabled", () => {
		expect(promoFlags({})).toEqual({
			voucher: false,
			flash: false,
			loyalty: false,
			pointValue: undefined,
		});
		expect(
			promoFlags({ PROMO_VOUCHER_ENABLED: "1", LOYALTY_POINT_VALUE: "1000" }),
		).toMatchObject({
			voucher: true,
			pointValue: 1000,
		});
	});
	it("maps documented Nhanh coupon fields and fails closed on other depots", () => {
		const batch = {
			id: 1,
			startDate: "2026-10-01 00:00:00",
			endDate: "2026-10-31 23:59:59",
			status: 1,
			valueType: 1,
			value: 50000,
			fromValue: 300000,
			depotIds: [228219],
			notApplyWithDiscountPromotion: 1,
		};
		const code = { code: "web50", status: 1, totalCanUsed: 10, totalUsed: 3 };
		expect(mapNhanhCoupon(batch, code, [], 228219)).toMatchObject({
			code: "WEB50",
			valueType: 1,
			value: 50000,
			remainingUses: 7,
			minOrder: 300000,
			notWithSale: true,
			active: true,
			startsAt: "2026-09-30T17:00:00.000Z",
		});
		expect(mapNhanhCoupon(batch, code, [], 1)).toBeUndefined();
		expect(mapNhanhCoupon({ id: "x" }, code, [], 228219)).toBeUndefined();
	});
	it("accepts a code Nhanh marks as given away (birthday gift) and refuses used, cancelled or inactive ones", () => {
		const batch = {
			id: 4,
			startDate: "2026-11-02",
			endDate: "2026-11-10",
			status: 1,
			valueType: 1,
			value: 50000,
		};
		const code = (status: number) => ({
			code: "SN8CLHT1",
			status,
			totalCanUsed: 1,
			totalUsed: 0,
		});
		expect(mapNhanhCoupon(batch, code(4), [], 228219)).toMatchObject({
			active: true,
			remainingUses: 1,
		});
		for (const status of [2, 3])
			expect(mapNhanhCoupon(batch, code(status), [], 228219)?.active).toBe(
				false,
			);
		expect(
			mapNhanhCoupon({ ...batch, status: 2 }, code(4), [], 228219)?.active,
		).toBe(false);
	});
	it("maps an active Nhanh price list to a flash program", () => {
		const program = mapNhanhPriceList(
			{
				id: 9,
				name: "Flash 11/11",
				status: 1,
				startDate: "2026-11-11 00:00:00",
				endDate: "2026-11-12 00:00:00",
			},
			{ "nhanh-1": 399000, "nhanh-2": -1 },
		);
		expect(program).toMatchObject({
			id: "nhanh-pricelist-9",
			prices: { "nhanh-1": 399000 },
		});
		expect(
			mapNhanhPriceList(
				{
					id: 9,
					name: "x",
					status: 2,
					startDate: "2026-11-11",
					endDate: "2026-11-12",
				},
				{},
			),
		).toBeUndefined();
	});
});
