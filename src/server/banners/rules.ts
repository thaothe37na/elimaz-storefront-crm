import { z } from "zod";
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";
import { campaignCovers, campaignPrograms } from "../campaigns/rules";
import type { CampaignSnapshot } from "../campaigns/store";

/**
 * Home banners set up in the admin (owner 28/10: "banner hiển thị sản phẩm sale trong chiến dịch, và trend như
 * SHEIN; thông tin banner setup ở trang quản trị"). Each banner draws its products from live data, so it never
 * shows a price or an offer that is not real:
 * - campaign: products the chosen discount campaign covers, at their campaign price; hidden while it is not running.
 * - trending: best sellers of the last 30 days (Nhanh orders); hidden without sales data.
 * - new: newest products. category: newest products of one category.
 */
export const bannerKinds = ["campaign", "trending", "new", "category"] as const;
export const MAX_BANNERS = 8;
const text = (max: number) => z.string().trim().max(max).default("");
export const bannerSchema = z
	.strictObject({
		id: z.string().uuid(),
		enabled: z.boolean(),
		kind: z.enum(bannerKinds),
		campaignId: z.string().uuid().optional(),
		categoryId: z.string().trim().min(1).max(80).optional(),
		/** Small line above the title; blank = automatic (e.g. "ƯU ĐÃI · ĐẾN HẾT 31/10"). */
		kicker: text(40),
		/** Headline, up to two lines; blank = automatic from the campaign or category. */
		title: text(60),
		/** Button; blank = automatic ("Mua ngay", "Xem bán chạy"…). */
		cta: text(30),
		startsAt: z.iso.datetime().optional(),
		endsAt: z.iso.datetime().optional(),
	})
	.refine((b) => b.kind !== "campaign" || !!b.campaignId)
	.refine((b) => b.kind !== "category" || !!b.categoryId)
	.refine(
		(b) =>
			!b.startsAt || !b.endsAt || Date.parse(b.startsAt) < Date.parse(b.endsAt),
	);
export type Banner = z.infer<typeof bannerSchema>;
export const bannerListSchema = z.strictObject({
	revision: z.number().int().safe().nonnegative(),
	banners: z
		.array(bannerSchema)
		.max(MAX_BANNERS)
		.refine((list) => new Set(list.map((b) => b.id)).size === list.length),
});

export type BannerItem = {
	slug: string;
	name: string;
	image: { url: string; alt: string };
	price: number;
	/** List price when the shown price is a sale price. */
	compare?: number;
};
export type ResolvedBanner = {
	id: string;
	kind: Banner["kind"];
	kicker: string;
	title: string[];
	cta: string;
	href: string;
	items: BannerItem[];
	/** SHEIN-style big figure: "−20%" on a sale banner, "TOP 3" on trending. */
	badge?: string;
	/** Short line under it: the campaign's end ("đến hết 01/11"), "30 ngày qua". */
	note?: string;
};

const photo = (p: PublicProduct) => Object.values(p.galleryByColor)[0]?.[0];
/** Lowest price a shopper pays for the product now, with its list price when that is a sale. */
function item(p: PublicProduct): BannerItem | undefined {
	const image = photo(p);
	if (!image || p.mediaStatus !== "AVAILABLE") return undefined;
	const best = p.variants
		.map((v) => ({ price: v.saleUnitPrice ?? v.unitPrice, list: v.unitPrice }))
		.sort((a, b) => a.price - b.price)[0];
	if (!best) return undefined;
	return {
		slug: p.slug,
		name: p.name,
		image,
		price: best.price,
		...(best.price < best.list ? { compare: best.list } : {}),
	};
}
const items = (products: PublicProduct[]) =>
	products.flatMap((p) => item(p) ?? []).slice(0, 3);
/** Up to two lines: a staff title is split at its first comma or " - "; long automatic titles stay one line. */
function lines(title: string) {
	const m = title.match(/^(.+?[,–-])\s+(.+)$/);
	return m ? [m[1].replace(/\s*[–-]$/, ""), m[2]] : [title];
}
/** "đến hết 31/10" for a midnight (Vietnam) end, else "đến 20:00 31/10". */
export function until(endsAt: string) {
	const vn = new Date(Date.parse(endsAt) + 7 * 3600_000);
	const pad = (n: number) => String(n).padStart(2, "0");
	const day = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`;
	return vn.getUTCHours() === 0 && vn.getUTCMinutes() === 0
		? `đến hết ${day(new Date(vn.getTime() - 86400_000))}`
		: `đến ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())} ${day(vn)}`;
}

export function resolveBanners(
	banners: Banner[],
	ctx: {
		products: PublicProduct[];
		categories: Category[];
		campaigns: CampaignSnapshot;
		now: number;
	},
): ResolvedBanner[] {
	const { products, categories, campaigns, now } = ctx;
	const running = new Set(
		campaignPrograms(campaigns, products, now).map((p) => p.campaign?.id),
	);
	return banners.flatMap((b): ResolvedBanner[] => {
		if (!b.enabled) return [];
		if (b.startsAt && now < Date.parse(b.startsAt)) return [];
		if (b.endsAt && now >= Date.parse(b.endsAt)) return [];
		const own = (auto: {
			kicker: string;
			title: string;
			cta: string;
			href: string;
			items: BannerItem[];
			badge?: string;
			note?: string;
		}) =>
			auto.items.length
				? [
						{
							id: b.id,
							kind: b.kind,
							kicker: b.kicker || auto.kicker,
							title: lines(b.title || auto.title),
							cta: b.cta || auto.cta,
							href: auto.href,
							items: auto.items,
							...(auto.badge ? { badge: auto.badge } : {}),
							...(auto.note ? { note: auto.note } : {}),
						},
					]
				: [];
		if (b.kind === "campaign") {
			const c = campaigns.campaigns.find((x) => x.id === b.campaignId);
			if (!c || !running.has(c.id)) return [];
			const covered = products.filter(
				(p) =>
					campaignCovers(c, p) &&
					p.variants.some(
						(v) => v.saleKind === "campaign" && v.saleUnitPrice !== undefined,
					),
			);
			const only = c.targetIds.length === 1 ? c.targetIds[0] : undefined;
			const href =
				c.scope === "categories" && only
					? `/san-pham?categoryId=${encodeURIComponent(only)}`
					: c.scope === "products" && only && covered[0]
						? `/san-pham/${covered[0].slug}`
						: "/san-pham";
			return own({
				kicker: "Ưu đãi có hạn",
				title: c.name,
				cta: "Mua ngay",
				href,
				items: items(covered),
				badge: `−${c.percent}%`,
				note: until(c.endsAt),
			});
		}
		if (b.kind === "trending") {
			const top = items(
				products
					.filter((p) => (p.soldRecently ?? 0) > 0)
					.sort((a, b) => (b.soldRecently ?? 0) - (a.soldRecently ?? 0)),
			);
			return own({
				kicker: "Xu hướng",
				title: "Top bán chạy",
				note: "30 ngày qua",
				cta: "Xem bán chạy",
				href: "/san-pham?sort=best-selling",
				items: top,
				badge: `TOP ${top.length}`,
			});
		}
		if (b.kind === "new")
			return own({
				kicker: "Hàng mới về",
				title: "Mẫu mới, mỗi tuần",
				cta: "Xem hàng mới",
				href: "/san-pham",
				items: items(products),
			});
		const category = categories.find((c) => c.id === b.categoryId);
		if (!category) return [];
		return own({
			kicker: category.name,
			title: category.name,
			cta: "Xem " + category.name.toLocaleLowerCase("vi"),
			href: `/san-pham?categoryId=${encodeURIComponent(category.id)}`,
			items: items(products.filter((p) => p.categoryId === category.id)),
		});
	});
}
