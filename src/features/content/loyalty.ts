/**
 * Membership programme content (spec 22/Q04). Tiers, earn rate and benefits live in the Nhanh CRM
 * configuration; fill them here only after the company confirms. Empty = "đang hoàn thiện" layout.
 */
export type LoyaltyTier = {
	name: string;
	/** Condition in customer words, e.g. "Tổng mua từ 5.000.000đ trong 12 tháng". */
	condition: string;
	benefits: string[];
};
export const loyaltyTiers: LoyaltyTier[] = [];
/** Earn rule in customer words, e.g. "Mỗi 100.000đ = 1 điểm". Empty until confirmed. */
export const loyaltyEarnRule = "";
