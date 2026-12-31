import type { MetadataRoute } from "next";
export const dynamic = "force-dynamic";
// Only the approved live site is indexable; staging hosts stay out of search results.
export default function robots(): MetadataRoute.Robots {
	if (process.env.DEPLOYMENT_STAGE !== "live")
		return { rules: { userAgent: "*", disallow: "/" } };
	const origin = process.env.SITE_URL || process.env.APP_ORIGIN || "";
	return {
		rules: {
			userAgent: "*",
			allow: "/",
			disallow: ["/quan-tri", "/tai-khoan", "/dat-hang", "/gio-hang", "/thanh-toan/", "/api/"],
		},
		...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
	};
}
