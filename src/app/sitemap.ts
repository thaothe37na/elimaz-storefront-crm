import type { MetadataRoute } from "next";
import { shelves } from "../features/catalog/shelves";
import { collections } from "../features/content/collections";
import { readCommerce } from "../server/commerce/read";
export const dynamic = "force-dynamic";
export default function sitemap(): MetadataRoute.Sitemap {
	const origin = process.env.SITE_URL ?? "http://127.0.0.1:4175";
	if (!process.env.SITE_URL) return [];
	try {
		return [
			{ url: origin },
			{ url: origin + "/san-pham" },
			{ url: origin + "/danh-muc" },
			{ url: origin + "/bo-suu-tap" },
			...collections.map((c) => ({ url: origin + "/bo-suu-tap/" + c.slug })),
			...shelves.map((s) => ({ url: origin + "/goi-y/" + s.slug })),
			{ url: origin + "/tuyen-dung" },
			{ url: origin + "/so-do-trang" },
			...readCommerce()
				.catalog({ size: 100 })
				.items.filter((p) => p.mediaStatus === "AVAILABLE")
				.map((p) => ({ url: origin + "/san-pham/" + p.slug })),
		];
	} catch {
		return [];
	}
}
