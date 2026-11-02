import { z } from "zod";
import { fixtureGiftCoupon } from "../birthday/service";
import type { Coupon, FlashProgram, PromoFlags } from "./engine";

/**
 * Promotion data sources (spec 22/Q04). Flags default OFF; a disabled feature returns nothing.
 * - fixture: clearly labelled staging programs, only on staging + fixture mode.
 * - nhanh: maps documented read endpoints (promotion/batch, couponcode, couponproduct,
 *   pricelist, pricelistproduct, customer/list). Transport is injected by Task 9a; no write calls.
 */
const on = (v: string | undefined) => v === "1" || v === "true";
export function promoFlags(
	env: Record<string, string | undefined> = process.env,
): PromoFlags {
	const pointValue = Number(env.LOYALTY_POINT_VALUE);
	return {
		voucher: on(env.PROMO_VOUCHER_ENABLED),
		flash: on(env.PROMO_FLASH_ENABLED),
		...(on(env.PROMO_CAMPAIGNS_ENABLED) ? { campaigns: true } : {}),
		loyalty: on(env.LOYALTY_ENABLED),
		pointValue:
			Number.isInteger(pointValue) && pointValue > 0 ? pointValue : undefined,
	};
}
export type PromotionSource = {
	flashPrograms(now: number): Promise<FlashProgram[]>;
	/** fresh: skip any cached answer (checkout). */
	coupon(
		code: string,
		options?: { fresh?: boolean },
	): Promise<Coupon | undefined>;
};
/** Staging-only sample programs, relative to the server clock and named as test data. */
export function fixturePromotions(): PromotionSource {
	return {
		async flashPrograms(now): Promise<FlashProgram[]> {
			const hour = 3600_000;
			const start = Math.floor(now / hour) * hour - hour;
			return [
				{
					id: "TEST-FLASH-1",
					name: "Ưu đãi thử nghiệm",
					startsAt: new Date(start).toISOString(),
					endsAt: new Date(start + 49 * hour).toISOString(),
					prices: {
						"test-skirt-navy-xl": 449000,
						"test-skirt-black-m": 449000,
						"test-skirt-navy-l": 449000,
					},
				},
				{
					id: "TEST-FLASH-2",
					name: "Ưu đãi thử nghiệm sắp diễn ra",
					startsAt: new Date(start + 72 * hour).toISOString(),
					endsAt: new Date(start + 96 * hour).toISOString(),
					prices: { "test-shirt-pink-m": 359000 },
				},
			];
		},
		async coupon(code) {
			// Birthday gift codes made locally by the fixture issuer (server/birthday).
			if (code !== "ELIMAZTHU10") return fixtureGiftCoupon(code);
			return {
				code,
				valueType: 2,
				value: 10,
				valueMax: 50000,
				startsAt: "2026-01-01T00:00:00.000Z",
				endsAt: "2027-01-01T00:00:00.000Z",
				active: true,
				remainingUses: 100,
				minOrder: 300000,
				productCodes: [],
				notWithSale: true,
			};
		},
	};
}
/** Nhanh dates: unix seconds, "Y-m-d", "Y-m-d H:i:s" (Vietnam time) or ISO. Invalid → parse failure. */
const nhanhDate = z.union([z.string(), z.number()]).transform((v, ctx) => {
	const text =
		typeof v === "number"
			? new Date(v * 1000).toISOString()
			: /^\d{4}-\d{2}-\d{2}$/.test(v)
				? v + "T00:00:00+07:00"
				: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(v)
					? v.replace(" ", "T") + "+07:00"
					: v;
	const time = Date.parse(text);
	if (!Number.isFinite(time)) {
		ctx.addIssue({ code: "custom", message: "INVALID_DATE" });
		return z.NEVER;
	}
	return new Date(time).toISOString();
});
const batchSchema = z.object({
	id: z.coerce.number(),
	startDate: nhanhDate,
	endDate: nhanhDate,
	status: z.coerce.number(),
	valueType: z.coerce.number(),
	value: z.coerce.number(),
	valueMax: z.coerce.number().nullish(),
	fromValue: z.coerce.number().nullish(),
	toValue: z.coerce.number().nullish(),
	depotIds: z.array(z.coerce.number()).nullish(),
	notApplyWithDiscountPromotion: z.coerce.number().nullish(),
});
const codeSchema = z.object({
	code: z.string(),
	status: z.coerce.number(),
	value: z.coerce.number().nullish(),
	valueMax: z.coerce.number().nullish(),
	valueType: z.coerce.number().nullish(),
	totalCanUsed: z.coerce.number().nullish(),
	totalUsed: z.coerce.number().nullish(),
});
// Code status: 1 new, 4 given away (promotion/couponupdate act=giveaway, the birthday gift; live 02/11/2026). 2 used or
// inactive, 3 cancelled. Uses left are still checked through totalCanUsed/totalUsed.
const CODE_USABLE = [1, 4];
/** Maps documented Nhanh coupon payloads; returns undefined (fail-closed) on anything unexpected. */
export function mapNhanhCoupon(
	batchRaw: unknown,
	codeRaw: unknown,
	productCodes: string[],
	depotId: number,
): Coupon | undefined {
	const batch = batchSchema.safeParse(batchRaw),
		code = codeSchema.safeParse(codeRaw);
	if (!batch.success || !code.success) return undefined;
	const b = batch.data,
		c = code.data;
	if (b.depotIds?.length && !b.depotIds.includes(depotId)) return undefined;
	const valueType = (c.valueType ?? b.valueType) === 2 ? 2 : 1;
	const value = c.value ?? b.value;
	if (!Number.isFinite(value) || value <= 0) return undefined;
	return {
		code: c.code.toUpperCase(),
		valueType,
		value: valueType === 1 ? Math.round(value) : value,
		valueMax: (c.valueMax ?? b.valueMax) || undefined,
		startsAt: b.startDate,
		endsAt: b.endDate,
		active: CODE_USABLE.includes(c.status) && b.status === 1,
		remainingUses:
			c.totalCanUsed == null
				? Number.POSITIVE_INFINITY
				: c.totalCanUsed - (c.totalUsed ?? 0),
		usedCount: Math.max(0, c.totalUsed ?? 0),
		minOrder: b.fromValue || undefined,
		maxOrder: b.toValue || undefined,
		productCodes,
		notWithSale: b.notApplyWithDiscountPromotion === 1,
	};
}
const priceListSchema = z.object({
	id: z.coerce.number(),
	name: z.string(),
	status: z.coerce.number(),
	startDate: nhanhDate,
	endDate: nhanhDate,
});
/**
 * Flash program from a Nhanh price list. `variantPrices` is built from pricelistproduct
 * (product id → priceList[].value) after Task 9a maps Nhanh product ids to website variant ids.
 */
export function mapNhanhPriceList(
	raw: unknown,
	variantPrices: Record<string, number>,
): FlashProgram | undefined {
	const parsed = priceListSchema.safeParse(raw);
	if (!parsed.success || parsed.data.status !== 1) return undefined;
	return {
		id: "nhanh-pricelist-" + parsed.data.id,
		name: parsed.data.name,
		startsAt: parsed.data.startDate,
		endsAt: parsed.data.endDate,
		prices: Object.fromEntries(
			Object.entries(variantPrices).filter(
				([, v]) => Number.isInteger(v) && v > 0,
			),
		),
	};
}
export function promotionSource(
	env: Record<string, string | undefined> = process.env,
) {
	if (
		(env.COMMERCE_MODE ?? "fixture") === "fixture" &&
		env.DEPLOYMENT_STAGE !== "live"
	)
		return fixturePromotions();
	// Nhanh mode reads promotions through createCommerce().promotions(); here nothing applies (fail-closed).
	return {
		async flashPrograms() {
			return [];
		},
		async coupon() {
			return undefined;
		},
	} satisfies PromotionSource;
}
