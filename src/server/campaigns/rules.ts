import { z } from "zod";
import { campaignPrice, type FlashProgram } from "../promotions/engine";
import type { Campaign, CampaignSnapshot } from "./store";
export const campaignInputSchema = z
	.strictObject({
		id: z.string().uuid().optional(),
		revision: z.number().int().safe().nonnegative().optional(),
		name: z.string().trim().min(1).max(120),
		scope: z.enum(["all", "products", "categories"]),
		targetIds: z.array(z.string().trim().min(1).max(80)).max(30),
		percent: z.number().int().min(1).max(99),
		startsAt: z.iso.datetime(),
		endsAt: z.iso.datetime(),
		allowCoupon: z.boolean().default(false),
		/** "Hàng cắt mã" (boss 29/10): clearance stock; its models are listed under "Siêu ưu đãi". */
		clearance: z.boolean().optional(),
	})
	.refine((x) => Date.parse(x.startsAt) < Date.parse(x.endsAt))
	.refine((x) =>
		x.scope === "all" ? x.targetIds.length === 0 : x.targetIds.length > 0,
	)
	.refine((x) => new Set(x.targetIds).size === x.targetIds.length)
	.refine((x) => !x.id || x.revision !== undefined);
export type CampaignInput = z.infer<typeof campaignInputSchema>;
export type CampaignProduct = {
	id: string;
	name: string;
	categoryId: string;
	variants: { id: string; unitPrice: number }[];
};
export const campaignStateSchema = z.strictObject({
	id: z.string().uuid(),
	revision: z.number().int().safe().nonnegative(),
	state: z.enum(["enabled", "paused"]),
	reason: z.string().trim().min(1).max(300),
	/** What staff saw in the preview; enabling is refused unless it still matches (admin API). */
	preview: z
		.strictObject({
			modelCount: z.number().int().nonnegative(),
			variantCount: z.number().int().nonnegative(),
		})
		.optional(),
});
export const campaignDeleteSchema = z.strictObject({
	id: z.string().uuid(),
	revision: z.number().int().safe().nonnegative(),
	reason: z.string().trim().min(1).max(300),
});
/**
 * Highest percentage staff may save or enable (PROMO_CAMPAIGN_MAX_PERCENT, default 50): a typo such as 90
 * instead of 9 on the whole store must not reach shoppers. Raise it in the environment for a real clearance.
 */
export function campaignMaxPercent(
	env: Record<string, string | undefined> = process.env,
) {
	const value = Number(env.PROMO_CAMPAIGN_MAX_PERCENT);
	return Number.isInteger(value) && value >= 1 && value <= 99 ? value : 50;
}
/** Whether a campaign's scope covers a product (whole shop, its category, or the product itself). */
export function campaignCovers(
	c: Pick<Campaign, "scope" | "targetIds">,
	p: Pick<CampaignProduct, "id" | "categoryId">,
) {
	return (
		c.scope === "all" ||
		c.targetIds.includes(c.scope === "products" ? p.id : p.categoryId)
	);
}
export function campaignPrograms(
	snapshot: CampaignSnapshot,
	products: CampaignProduct[],
	now: number,
): FlashProgram[] {
	return snapshot.campaigns
		.filter(
			(c) =>
				c.state === "enabled" &&
				Date.parse(c.startsAt) <= now &&
				now < Date.parse(c.endsAt),
		)
		.flatMap((c) => {
			const prices: Record<string, number> = {};
			for (const p of products)
				if (campaignCovers(c, p))
					for (const v of p.variants) {
						const sale = campaignPrice(v.unitPrice, c.percent);
						if (sale > 0 && sale < v.unitPrice) prices[v.id] = sale;
					}
			return Object.keys(prices).length
				? [
						{
							id: `campaign:${c.id}`,
							name: c.name,
							startsAt: c.startsAt,
							endsAt: c.endsAt,
							prices,
							campaign: {
								id: c.id,
								revision: c.revision,
								allowCoupon: c.allowCoupon,
								name: c.name,
								percent: c.percent,
							},
						},
					]
				: [];
		});
}
/** Models in a running campaign ticked "Hàng cắt mã": the "Siêu ưu đãi" list (campaigns saved before have no tick). */
export function clearanceProductIds(
	snapshot: CampaignSnapshot,
	products: Pick<CampaignProduct, "id" | "categoryId">[],
	now: number,
) {
	const running = snapshot.campaigns.filter(
		(c) =>
			c.clearance === true &&
			c.state === "enabled" &&
			Date.parse(c.startsAt) <= now &&
			now < Date.parse(c.endsAt),
	);
	return new Set(
		products
			.filter((p) => running.some((c) => campaignCovers(c, p)))
			.map((p) => p.id),
	);
}
/** Start/end of every enabled campaign not yet over, with the variants it covers: a quote ends at the next one. */
export function campaignWindows(
	snapshot: CampaignSnapshot,
	products: CampaignProduct[],
	now: number,
) {
	return snapshot.campaigns
		.filter((c) => c.state === "enabled" && now < Date.parse(c.endsAt))
		.map((c) => ({
			startsAt: c.startsAt,
			endsAt: c.endsAt,
			variantIds: new Set(
				products
					.filter((p) => campaignCovers(c, p))
					.flatMap((p) => p.variants.map((v) => v.id)),
			),
		}));
}
export function campaignPreview(
	c: CampaignInput,
	products: CampaignProduct[],
	revision: number,
) {
	const affected = products.filter((p) => campaignCovers(c, p));
	const samples = affected
		.flatMap((p) =>
			p.variants.map((v) => ({
				id: p.id,
				name: p.name,
				variantId: v.id,
				listPrice: v.unitPrice,
				salePrice: campaignPrice(v.unitPrice, c.percent),
			})),
		)
		.filter((v) => v.salePrice > 0 && v.salePrice < v.listPrice);
	return {
		modelCount: new Set(samples.map((s) => s.id)).size,
		variantCount: samples.length,
		samples: samples.slice(0, 12),
		revision,
	};
}
