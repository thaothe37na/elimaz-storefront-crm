import { fixtureGiftCoupon } from "../birthday/service";
import { commerceMode } from "../crm/settings";
import type { Coupon, FlashProgram, PromoFlags } from "./engine";

/**
 * Promotion data sources (spec 22/Q04). Flags default OFF; a disabled feature returns nothing.
 * - fixture: clearly labelled staging programs, only on staging + fixture mode.
 * - crm mode: the CRM prices coupons in its quote and flash sales through crm/flash.ts; nothing comes from here.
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
export function promotionSource(
	env: Record<string, string | undefined> = process.env,
) {
	if (commerceMode(env) === "fixture" && env.DEPLOYMENT_STAGE !== "live")
		return fixturePromotions();
	// crm mode reads promotions through createCommerce().promotions(); here nothing applies (fail-closed).
	return {
		async flashPrograms() {
			return [];
		},
		async coupon() {
			return undefined;
		},
	} satisfies PromotionSource;
}
