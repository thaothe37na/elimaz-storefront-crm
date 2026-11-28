import { categoryScope } from "../../features/catalog/category-tree";
import { campaignPath } from "../../features/promotions/campaign-link";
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
 * - trending: best sellers of the last 30 days (shop orders); hidden without sales data.
 * - new: newest products. category: newest products of one category.
 * - image (owner 29/10): a finished banner a designer made ("Flash sale 11.11"), uploaded as one laptop picture and
 *   optionally one phone picture; a tap goes to a campaign, a category, a product or the offers page.
 */
/**
 * Where a campaign banner's button goes (owner 12/11: "-50%" banner opened every product, not the sale). One
 * category: that category (every model in it is on sale). One product: that product. Anything wider (the whole shop,
 * several categories or products): the campaign's own page, which lists only what the campaign covers.
 */
export function campaignHref(
	c: CampaignSnapshot["campaigns"][number],
	products: PublicProduct[],
): string {
	const only = c.targetIds.length === 1 ? c.targetIds[0] : undefined;
	if (c.scope === "categories" && only)
		return `/san-pham?categoryId=${encodeURIComponent(only)}`;
	if (c.scope === "products" && only) {
		const product = products.find((p) => p.id === only);
		if (product) return `/san-pham/${product.slug}`;
	}
	return campaignPath(c);
}

export const bannerKinds = [
	"campaign",
	"trending",
	"new",
	"category",
	"image",
] as const;
export const bannerLinkKinds = [
	"campaign",
	"category",
	"product",
	"offers",
] as const;
const imageId = z.string().regex(/^[a-f0-9]{32}$/);
export const MAX_BANNERS = 8;
export const bannerThemes = ["auto", "red", "black", "light"] as const;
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
		/** Background: auto = red for a sale, black for trending, light otherwise. */
		theme: z.enum(bannerThemes).default("auto"),
		/** Products staff want on the banner first (in this order); the rest is filled automatically. */
		productIds: z.array(z.string().trim().min(1).max(80)).max(3).default([]),
		/** Image banners: the uploaded pictures (ids from the upload), what they say, and where a tap goes. */
		image: z
			.strictObject({ desktop: imageId, mobile: imageId.optional() })
			.optional(),
		alt: text(120),
		link: z
			.strictObject({
				kind: z.enum(bannerLinkKinds),
				id: z.string().trim().min(1).max(80).optional(),
			})
			.optional(),
	})
	.refine((b) => b.kind !== "campaign" || !!b.campaignId)
	.refine(
		(b) =>
			b.kind !== "image" ||
			(!!b.image &&
				!!b.alt &&
				!!b.link &&
				(b.link.kind === "offers" || !!b.link.id)),
	)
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
	/** A worn photo for the banner (owner 05/11 "ảnh người mẫu"): the colour's second photo, where the catalogue keeps the
	 * model shots after the product shot; absent when the colour has one photo. */
	model?: { url: string; alt: string };
	price: number;
	/** List price when the shown price is a sale price. */
	compare?: number;
};
export type ResolvedBanner = {
	id: string;
	/** Image banners: the designer's pictures (laptop, phone) and their description. */
	picture?: {
		desktop: string;
		desktopSmall: string;
		mobile: string;
		alt: string;
	};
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
	theme: "red" | "black" | "light";
};
/** Why a banner is not on the home right now (shown to staff next to it). */
export type BannerHidden =
	| "disabled"
	| "scheduled"
	| "expired"
	| "campaign-missing"
	| "campaign-not-running"
	| "category-missing"
	| "no-products"
	| "image-missing"
	| "product-missing";
export type BannerExplained = {
	id: string;
	shown?: ResolvedBanner;
	hidden?: BannerHidden;
	/** The automatic texts, so the admin can show what a blank field becomes. */
	auto?: { kicker: string; title: string; cta: string };
};

const photo = (p: PublicProduct) => Object.values(p.galleryByColor)[0]?.[0];
/** Lowest price a shopper pays for the product now, with its list price when that is a sale. */
function item(p: PublicProduct): BannerItem | undefined {
	const image = photo(p);
	if (!image || p.mediaStatus !== "AVAILABLE") return undefined;
	// A colour with no price yet (0 ₫) is not for sale (owner 04/11): only priced colours count, and a model with none
	// never fills a banner slot.
	const best = p.variants
		.filter((v) => v.unitPrice > 0)
		.map((v) => ({ price: v.saleUnitPrice ?? v.unitPrice, list: v.unitPrice }))
		.sort((a, b) => a.price - b.price)[0];
	if (!best) return undefined;
	return {
		slug: p.slug,
		name: p.name,
		image,
		...(Object.values(p.galleryByColor)[0]?.[1]
			? { model: Object.values(p.galleryByColor)[0][1] }
			: {}),
		price: best.price,
		...(best.price < best.list ? { compare: best.list } : {}),
	};
}
/**
 * The three pieces a banner shows: the ones staff pinned first, then the pool. Pieces already shown just below (the
 * running flash sale, `avoid`) go last, so the banner and the flash block do not repeat the same models (owner 05/11
 * "flash sale bị duplicate với banner"); they still fill in when nothing else is left.
 */
const items = (
	products: PublicProduct[],
	pinned: string[] = [],
	avoid: ReadonlySet<string> = new Set(),
) => {
	const rest = products.filter((p) => !pinned.includes(p.id));
	return [
		...pinned.flatMap((id) => products.find((p) => p.id === id) ?? []),
		...rest.filter((p) => !avoid.has(p.id)),
		...rest.filter((p) => avoid.has(p.id)),
	]
		.flatMap((p) => item(p) ?? [])
		.slice(0, 3);
};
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

type Context = {
	products: PublicProduct[];
	categories: Category[];
	campaigns: CampaignSnapshot;
	now: number;
	/** Product ids already shown right under the banner (the running flash sale): picked last. */
	avoid?: ReadonlySet<string>;
	/** Whether an uploaded picture is still on the volume (image banners); absent = assume it is. */
	hasImage?: (id: string) => boolean;
	/** Public address of an uploaded picture, full width or the phone copy. */
	imageUrl?: (id: string, small: boolean) => string;
};
/** Every banner with what it would show now, or why it is hidden. The home and the admin preview both use it. */
export function explainBanners(
	banners: Banner[],
	ctx: Context,
): BannerExplained[] {
	const { products, categories, campaigns, now } = ctx;
	const imageUrl =
		ctx.imageUrl ??
		((id: string, small: boolean) =>
			`/anh-banner/${id}${small ? "-s" : ""}.webp`);
	const running = new Set(
		campaignPrograms(campaigns, products, now).map((p) => p.campaign?.id),
	);
	return banners.map((b): BannerExplained => {
		const hide = (hidden: BannerHidden, auto?: BannerExplained["auto"]) => ({
			id: b.id,
			hidden,
			...(auto ? { auto } : {}),
		});
		const build = (a: {
			kicker: string;
			title: string;
			cta: string;
			href: string;
			pool: PublicProduct[];
			badge?: (shown: number) => string;
			note?: string;
		}): BannerExplained => {
			const auto = { kicker: a.kicker, title: a.title, cta: a.cta };
			if (!b.enabled) return hide("disabled", auto);
			if (b.startsAt && now < Date.parse(b.startsAt))
				return hide("scheduled", auto);
			if (b.endsAt && now >= Date.parse(b.endsAt)) return hide("expired", auto);
			const shownItems = items(a.pool, b.productIds ?? [], ctx.avoid);
			if (!shownItems.length) return hide("no-products", auto);
			const theme =
				b.theme && b.theme !== "auto"
					? b.theme
					: b.kind === "campaign"
						? "red"
						: b.kind === "trending"
							? "black"
							: "light";
			return {
				id: b.id,
				auto,
				shown: {
					id: b.id,
					kind: b.kind,
					kicker: b.kicker || a.kicker,
					title: lines(b.title || a.title),
					cta: b.cta || a.cta,
					href: a.href,
					items: shownItems,
					theme,
					...(a.badge ? { badge: a.badge(shownItems.length) } : {}),
					...(a.note ? { note: a.note } : {}),
				},
			};
		};
		if (b.kind === "image") {
			if (!b.image || !b.link) return hide("image-missing");
			if (!b.enabled) return hide("disabled");
			if (b.startsAt && now < Date.parse(b.startsAt)) return hide("scheduled");
			if (b.endsAt && now >= Date.parse(b.endsAt)) return hide("expired");
			const has = ctx.hasImage ?? (() => true);
			if (!has(b.image.desktop) || (b.image.mobile && !has(b.image.mobile)))
				return hide("image-missing");
			// The picture advertises its target: if the target cannot be bought now, the banner waits too.
			let href = "/uu-dai";
			if (b.link.kind === "campaign") {
				const c = campaigns.campaigns.find((x) => x.id === b.link?.id);
				if (!c) return hide("campaign-missing");
				if (!running.has(c.id)) return hide("campaign-not-running");
				href = campaignHref(c, products);
			} else if (b.link.kind === "category") {
				const category = categories.find((c) => c.id === b.link?.id);
				if (!category) return hide("category-missing");
				href = `/san-pham?categoryId=${encodeURIComponent(category.id)}`;
			} else if (b.link.kind === "product") {
				const product = products.find((p) => p.id === b.link?.id);
				if (!product) return hide("product-missing");
				href = `/san-pham/${product.slug}`;
			}
			return {
				id: b.id,
				shown: {
					id: b.id,
					kind: b.kind,
					picture: {
						desktop: imageUrl(b.image.desktop, false),
						desktopSmall: imageUrl(b.image.desktop, true),
						// No phone picture: phones get the laptop one (the admin warns the text gets small).
						mobile: imageUrl(b.image.mobile ?? b.image.desktop, true),
						alt: b.alt,
					},
					kicker: "",
					title: [b.alt],
					cta: "",
					href,
					items: [],
					theme: "light",
				},
			};
		}
		if (b.kind === "campaign") {
			const c = campaigns.campaigns.find((x) => x.id === b.campaignId);
			if (!c) return hide("campaign-missing");
			if (!running.has(c.id))
				return hide(b.enabled ? "campaign-not-running" : "disabled", {
					kicker: "Ưu đãi có hạn",
					title: c.name,
					cta: "Mua ngay",
				});
			const covered = products.filter(
				(p) =>
					campaignCovers(c, p) &&
					p.variants.some(
						(v) => v.saleKind === "campaign" && v.saleUnitPrice !== undefined,
					),
			);
			const href = campaignHref(c, products);
			return build({
				kicker: "Ưu đãi có hạn",
				title: c.name,
				cta: "Mua ngay",
				href,
				pool: covered,
				badge: () => `−${c.percent}%`,
				note: until(c.endsAt),
			});
		}
		if (b.kind === "trending")
			return build({
				kicker: "Xu hướng",
				title: "Top bán chạy",
				note: "30 ngày qua",
				cta: "Xem bán chạy",
				href: "/san-pham?sort=best-selling",
				pool: products
					.filter((p) => (p.soldRecently ?? 0) > 0)
					.sort((a, b) => (b.soldRecently ?? 0) - (a.soldRecently ?? 0)),
				badge: (n) => `TOP ${n}`,
			});
		if (b.kind === "new")
			return build({
				kicker: "Hàng mới về",
				title: "Mẫu mới, mỗi tuần",
				cta: "Xem hàng mới",
				href: "/san-pham",
				pool: products,
			});
		const category = categories.find((c) => c.id === b.categoryId);
		if (!category) return hide("category-missing");
		return build({
			kicker: category.name,
			title: category.name,
			cta: "Xem " + category.name.toLocaleLowerCase("vi"),
			href: `/san-pham?categoryId=${encodeURIComponent(category.id)}`,
			// A parent category (Áo nữ) shows its sub-categories' models.
			pool: products.filter((p) =>
				categoryScope(categories, category.id).has(p.categoryId),
			),
		});
	});
}
export function resolveBanners(
	banners: Banner[],
	ctx: Context,
): ResolvedBanner[] {
	return explainBanners(banners, ctx).flatMap((e) => e.shown ?? []);
}
