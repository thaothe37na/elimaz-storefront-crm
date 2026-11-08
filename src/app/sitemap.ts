import type { MetadataRoute } from "next";
import { COLLECTIONS } from "../features/catalog/collections";
import { pages } from "../features/content/config";
import { guides } from "../features/content/guides";
import { listingCanonical } from "../features/seo/seo";
import { catalogAll, readCommerce } from "../server/commerce/read";
import { promoFlags } from "../server/promotions/source";
export const dynamic = "force-dynamic";
/** Info pages written in thong-tin/[slug]/page.tsx itself (the policy documents come from content/config). */
const infoPages = ["ve-elimaz", "lien-he", "cau-hoi", "chon-kich-co"];
/**
 * Every page Google should index (owner 08/11): all models on sale (was only the first 100), each category and list
 * with models, the info and policy pages and the guides. Each model lists up to one photo per colour, so its
 * pictures can show in Google Images. Pages still being written, search, cart and account pages stay out.
 */
export default function sitemap(): MetadataRoute.Sitemap {
	const origin = process.env.SITE_URL?.replace(/\/+$/, "");
	if (!origin) return [];
	const fixed: MetadataRoute.Sitemap = [
		{ url: origin, changeFrequency: "daily", priority: 1 },
		{ url: origin + "/san-pham", changeFrequency: "daily", priority: 0.9 },
		{ url: origin + "/danh-muc", changeFrequency: "weekly", priority: 0.8 },
		...(promoFlags().flash || promoFlags().campaigns
			? [{ url: origin + "/uu-dai", changeFrequency: "daily" as const }]
			: []),
		...[...infoPages, ...Object.keys(pages)].map((slug) => ({
			url: `${origin}/thong-tin/${slug}`,
			changeFrequency: "monthly" as const,
			priority: 0.3,
		})),
		{ url: origin + "/cam-nang", changeFrequency: "monthly", priority: 0.4 },
		...guides.map((g) => ({
			url: `${origin}/cam-nang/${g.slug}`,
			changeFrequency: "monthly" as const,
			priority: 0.4,
		})),
		{ url: origin + "/tuyen-dung", changeFrequency: "monthly", priority: 0.2 },
		{ url: origin + "/so-do-trang", changeFrequency: "monthly", priority: 0.2 },
	];
	try {
		const api = readCommerce();
		const products = catalogAll(api).filter(
			(p) => p.mediaStatus === "AVAILABLE",
		);
		// Lists that last: categories and "Sản phẩm mới"/"Dành cho bạn". Flash Sale and Siêu ưu đãi empty out when the
		// sale ends, so they are not offered to Google as pages to keep. A list counts only with a photographed model.
		const lasting = COLLECTIONS.filter(
			(c) => c.key !== "flash-sale" && c.key !== "sieu-uu-dai",
		);
		const lists = [
			...api.categories().map((c) => ({ categoryId: c.id })),
			...lasting.map((c) => ({ collection: c.key })),
		].filter((f) =>
			catalogAll(api, f).some((p) => p.mediaStatus === "AVAILABLE"),
		);
		return [
			...fixed,
			...lists.map((f) => ({
				// Next writes the URL into XML as given: the "&" of a two-parameter URL would need escaping, these have one.
				url: origin + listingCanonical(f),
				changeFrequency: "daily" as const,
				priority: 0.8,
			})),
			...products.map((p) => ({
				// No lastmod: the catalogue knows when a model was created, not when its price or stock last changed, and
				// Google stops trusting a site's lastmod once it finds it wrong.
				url: `${origin}/san-pham/${p.slug}`,
				changeFrequency: "weekly" as const,
				priority: 0.7,
				images: Object.values(p.galleryByColor)
					.map((photos) => photos[0]?.url)
					.filter((url): url is string => Boolean(url))
					.map((url) => new URL(url, origin).href)
					.slice(0, 6),
			})),
		];
	} catch {
		return fixed;
	}
}
