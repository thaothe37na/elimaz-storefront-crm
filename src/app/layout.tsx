import type { Metadata, Viewport } from "next";
import { type ReactNode, ViewTransition } from "react";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/playfair-display/400.css";
import "../styles/globals.css";
import { ContactActions } from "../components/ContactActions";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { MotionProvider } from "../components/MotionProvider";
import { NetworkStatus } from "../components/NetworkStatus";
import type { PublicProduct } from "../features/commerce/contracts";
import { readCommerce } from "../server/commerce/read";
import { promoFlags } from "../server/promotions/source";
import { siteConfig } from "../server/site/config";
// Footer business/legal details and the free-ship threshold come from runtime env, not the build.
export const dynamic = "force-dynamic";
const live = () => process.env.DEPLOYMENT_STAGE === "live";
const description =
	"ELIMAZ – thời trang công sở nữ: sơ mi, chân váy, quần thanh lịch mỗi ngày. Đặt hàng online, giao toàn quốc.";
// Runtime metadata: the public origin and stage come from env (staging stays out of search results).
// Browser UI (mobile address bar, PWA splash) in the brand brown.
export const viewport: Viewport = { themeColor: "#6b4f3f" };
export function generateMetadata(): Metadata {
	return {
		metadataBase: new URL(
			process.env.SITE_URL || process.env.APP_ORIGIN || "https://elimaz.com",
		),
		title: {
			default: "ELIMAZ · Thời trang công sở nữ thanh lịch",
			template: "%s · ELIMAZ",
		},
		description,
		applicationName: "ELIMAZ",
		openGraph: {
			type: "website",
			siteName: "ELIMAZ",
			locale: "vi_VN",
			url: "/",
			title: "ELIMAZ · Thời trang công sở nữ thanh lịch",
			description,
		},
		twitter: { card: "summary_large_image" },
		robots: live()
			? { index: true, follow: true }
			: { index: false, follow: false },
	};
}
export default function Layout({ children }: { children: ReactNode }) {
	let categories: ReturnType<ReturnType<typeof readCommerce>["categories"]> =
		[];
	let categoryImages: Record<string, { url: string; alt: string }> = {};
	try {
		const api = readCommerce();
		categories = api.categories();
		const items: PublicProduct[] = api.catalog({ size: 100 }).items;
		categoryImages = Object.fromEntries(
			categories.flatMap((c) => {
				const item = items.find(
					(p) => p.categoryId === c.id && p.mediaStatus === "AVAILABLE",
				);
				const photo = item
					? Object.values(item.galleryByColor)[0]?.[0]
					: undefined;
				return photo ? [[c.id, photo]] : [];
			}),
		);
	} catch {
		/* Fail closed: no fixture fallback in live mode. */
	}
	return (
		<html lang="vi">
			<body>
				<MotionProvider>
					<a className="skip-link" href="#main">
						Đến nội dung chính
					</a>
					{live() ? null : (
						<div className="stage-banner" role="note">
							Môi trường thử nghiệm — không tiếp nhận đơn hàng thật
						</div>
					)}
					<Header
						categories={categories}
						categoryImages={categoryImages}
						offers={promoFlags().flash}
					/>
					<main id="main" tabIndex={-1}>
						{/* Route changes cross-fade (old page leaves fast, new one rises in); see .page-fade in globals.css. */}
						<ViewTransition default="page-fade">{children}</ViewTransition>
					</main>
					<Footer
						site={siteConfig()}
						programs={{
							offers: promoFlags().flash,
							loyalty: promoFlags().loyalty,
						}}
					/>
					<ContactActions />
					<NetworkStatus />
				</MotionProvider>
			</body>
		</html>
	);
}
