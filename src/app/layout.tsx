import type { ReactNode } from "react";
import type { Metadata } from "next";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/playfair-display/400.css";
import "../styles/globals.css";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { ContactActions } from "../components/ContactActions";
import { NetworkStatus } from "../components/NetworkStatus";
import { MotionProvider } from "../components/MotionProvider";
import type { PublicProduct } from "../features/commerce/contracts";
import { readCommerce } from "../server/commerce/read";
import { siteConfig } from "../server/site/config";
import { promoFlags } from "../server/promotions/source";
// Footer business/legal details and the free-ship threshold come from runtime env, not the build.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
	title: { default: "ELIMAZ · Thanh lịch mỗi ngày", template: "%s · ELIMAZ" },
	description: "Khám phá những thiết kế thời trang nữ ELIMAZ.",
	robots: { index: false, follow: false },
};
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
					<div className="stage-banner" role="note">
						Môi trường thử nghiệm — không tiếp nhận đơn hàng thật
					</div>
					<Header
						categories={categories}
						categoryImages={categoryImages}
						offers={promoFlags().flash}
					/>
					<main id="main" tabIndex={-1}>
						{children}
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
