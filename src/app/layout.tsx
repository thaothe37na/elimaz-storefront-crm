import type { Metadata, Viewport } from "next";
import { Mulish, Playfair_Display } from "next/font/google";
import { headers } from "next/headers";
import { type ReactNode, Suspense } from "react";
import { turnstileSiteKey } from "../server/security/human-check";
import "../styles/globals.css";
// Design lab "Thanh lịch tối giản · bản đầy đủ" (owner 03/11/2026): its own rules, then the page adapter.
import "../styles/lab.css";
import "../styles/lab-adapt.css";
import { ContactActions } from "../components/ContactActions";
import { CookieConsent } from "../components/CookieConsent";
import { Footer } from "../components/Footer";
import { GiftLink } from "../components/GiftLink";
import { Header, type MenuProduct } from "../components/Header";
import { JsonLd } from "../components/JsonLd";
import { KeyboardInset } from "../components/KeyboardInset";
import { NetworkStatus } from "../components/NetworkStatus";
import { PageTransition } from "../components/PageTransition";
import { READY_GUARD, ReadyFlag } from "../components/ReadyFlag";
import { SupportProvider } from "../components/SupportContext";
import { TabBar } from "../components/TabBar";
import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import {
	COLLECTIONS,
	type CollectionLink,
} from "../features/catalog/collections";
import { searchKeywords } from "../features/catalog/search-keywords";
import type { PublicProduct } from "../features/commerce/contracts";
import { topBarLines } from "../features/content/config";
import { siteJsonLd, siteOrigin } from "../features/seo/seo";
import { customerAuthAvailable } from "../server/auth/config";
import { catalogAll, readCommerce } from "../server/commerce/read";
import { promoFlags } from "../server/promotions/source";
import { bankQrNow, currentSite } from "../server/site/current";
// Footer business/legal details and the free-ship threshold come from runtime env, not the build.
export const dynamic = "force-dynamic";
const live = () => process.env.DEPLOYMENT_STAGE === "live";
const description =
	"ELIMAZ – Feel free to buy, thoải mái mua sắm. Thời trang công sở nữ cho dân văn phòng và giáo viên: sơ mi mẫu mới mỗi tuần, quần, chân váy giá dễ chọn. Giao toàn quốc.";
// Runtime metadata: the public origin and stage come from env (staging stays out of search results).
// Self-hosted at build time (no request to Google), preloaded, Latin + Vietnamese subsets only, one variable file per
// subset instead of a file per weight; metric-matched fallbacks avoid text reflow while they load.
// Owner 04/11 (chosen, "Keep SHEIN fonts"): SHEIN's pairing — Mulish (their "Muli") for headings, names, prices, buttons and menus, the
// device's own system font for running text; Playfair stays for the ELIMAZ wordmark only. (Before: Be Vietnam Pro.)
// Google's "vietnamese" file already holds ă đ ơ ư and every toned letter (checked 05/11), so "latin-ext" is not needed.
const bodyFont = Mulish({
	subsets: ["latin", "vietnamese"],
	display: "swap",
	variable: "--font-mulish",
});
// Playfair draws only the six Latin letters of the ELIMAZ wordmark at weight 500 (measured on every page, 05/11), so
// one weight of the Latin file is enough. It has no ₫ sign: never use --font-logo for prices or other text.
const displayFont = Playfair_Display({
	subsets: ["latin"],
	weight: "500",
	display: "swap",
	variable: "--font-playfair",
});
// Browser UI (mobile address bar, PWA splash) in the brand black.
// Measuring tools (Coolify env): GA4 "G-…", Microsoft Clarity project id and Meta Pixel id (META_PIXEL_ID, digits).
// Unset = nothing loads, no cookie bar.
// ANALYTICS_CONSENT=off: load the tools for everyone, no cookie bar (owner 31/10, temporary while testing).
function analyticsAskConsent() {
	return process.env.ANALYTICS_CONSENT?.trim().toLowerCase() !== "off";
}
function analyticsIds() {
	const ga = process.env.GA_MEASUREMENT_ID?.trim() ?? "";
	const clarity = process.env.CLARITY_PROJECT_ID?.trim() ?? "";
	const meta = process.env.META_PIXEL_ID?.trim() ?? "";
	return {
		ga: /^G-[A-Z0-9]{4,20}$/.test(ga) ? ga : undefined,
		clarity: /^[a-z0-9]{6,20}$/.test(clarity) ? clarity : undefined,
		meta: /^\d{10,20}$/.test(meta) ? meta : undefined,
	};
}
// interactive-widget: Android Chrome shrinks the page for the keyboard (iOS does not; see KeyboardInset).
export const viewport: Viewport = {
	themeColor: "#ffffff",
	interactiveWidget: "resizes-content",
};
export function generateMetadata(): Metadata {
	return {
		metadataBase: new URL(siteOrigin()),
		title: {
			default: "ELIMAZ · Thoải mái mua sắm · Thời trang công sở nữ",
			template: "%s · ELIMAZ",
		},
		description,
		applicationName: "ELIMAZ",
		openGraph: {
			type: "website",
			siteName: "ELIMAZ",
			locale: "vi_VN",
			// No url here: every page without its own share card would otherwise claim to be the home page.
			title: "ELIMAZ · Thoải mái mua sắm · Thời trang công sở nữ",
			description,
		},
		twitter: { card: "summary_large_image" },
		robots: live()
			? { index: true, follow: true }
			: { index: false, follow: false },
	};
}
export default async function Layout({ children }: { children: ReactNode }) {
	const site = currentSite();
	// CSP nonce from src/proxy.ts (absent when CSP_MODE=off): the one inline script below must carry it.
	const nonce = (await headers()).get("x-nonce") ?? undefined;
	let categories: ReturnType<ReturnType<typeof readCommerce>["categories"]> =
		[];
	let upcoming: typeof categories = [];
	let categoryImages: Record<string, { url: string; alt: string }> = {};
	let collections: CollectionLink[] = [];
	let previews: Record<string, MenuProduct[]> = {};
	let keywords: string[] = [];
	try {
		const api = readCommerce();
		categories = api.categories();
		upcoming = api.upcomingCategories();
		// Only lists that have models now: "Siêu ưu đãi" stays out of the menu while no clearance campaign runs.
		collections = COLLECTIONS.filter(
			(c) => api.catalog({ collection: c.key, size: 1 }).total > 0,
		).map(({ key, name }) => ({ key, name }));
		// Every product, all pages: a category whose models are all older than the newest 100 still gets its photo.
		const items: PublicProduct[] = catalogAll(api);
		categoryImages = Object.fromEntries(
			categories.flatMap((c) => {
				const scope = categoryScope(categories, c.id);
				const item = items.find(
					(p) => scope.has(p.categoryId) && p.mediaStatus === "AVAILABLE",
				);
				const photo = item
					? Object.values(item.galleryByColor)[0]?.[0]
					: undefined;
				return photo ? [[c.id, photo]] : [];
			}),
		);
		// Search hints and chips from this month's best sellers and the categories (no fixed words).
		keywords = searchKeywords(
			// first page on purpose: the 100 best sellers are the source of the search hints.
			api.catalog({ sort: "best-selling", size: 100 }).items,
			// Sub-categories first (Quần dài nữ says more than Quần nữ), then the rest.
			[
				...categories.filter((c) => c.parentId),
				...categories.filter((c) => !c.parentId),
			].map((c) => c.name),
		);
		// The desktop menu panel of each top-level category: its four newest photographed models.
		previews = Object.fromEntries(
			categoryTree(categories).map((c) => {
				const scope = categoryScope(categories, c.id);
				return [
					c.id,
					items
						.filter(
							(p) =>
								scope.has(p.categoryId) &&
								p.mediaStatus === "AVAILABLE" &&
								p.variants.length > 0,
						)
						.slice(0, 4)
						.map((p) => {
							const prices = p.variants.map((v) => v.unitPrice);
							const sales = p.variants.flatMap((v) =>
								v.saleUnitPrice !== undefined ? [v.saleUnitPrice] : [],
							);
							return {
								slug: p.slug,
								name: p.name,
								image: Object.values(p.galleryByColor)[0]?.[0]?.url,
								price: Math.min(...prices),
								...(sales.length ? { salePrice: Math.min(...sales) } : {}),
							};
						}),
				];
			}),
		);
	} catch {
		/* Fail closed: no fixture fallback in live mode. */
	}
	return (
		<html
			lang="vi"
			className={`${bodyFont.variable} ${displayFont.variable}`}
			// Browser extensions add their own classes to <html> before React loads ("mdl-js"); ignore that one
			// element's attributes so dev mode stops reporting a mismatch the site did not cause. Children are still checked.
			suppressHydrationWarning
			// Public Turnstile site key for the "Tôi là con người" check; absent = check off.
			data-turnstile={turnstileSiteKey()}
			// Free-shipping threshold for client cards that add to the cart (QuickAdd → AddedToast).
			data-free-ship={site.freeShipThreshold}
			data-ga={analyticsIds().ga}
			data-clarity={analyticsIds().clarity}
			data-meta={analyticsIds().meta}
			data-consent={analyticsAskConsent() ? undefined : "off"}
		>
			<body className="shop">
				<script
					nonce={nonce}
					// Fixed inline guard (no user input): see ReadyFlag.
					dangerouslySetInnerHTML={{ __html: READY_GUARD }}
				/>
				<JsonLd
					nonce={nonce}
					data={siteJsonLd({
						origin: siteOrigin(),
						sameAs: site.social.map((s) => s.href),
						email: site.business.email,
						hotline: site.business.hotline,
					})}
				/>
				<a className="skip-link" href="#main">
					Đến nội dung chính
				</a>
				{live() ? null : (
					<div className="stage-banner" role="note">
						Môi trường thử nghiệm — không tiếp nhận đơn hàng thật
					</div>
				)}
				{/* Owner 04/11: no separate "Ưu đãi" menu item (Flash Sale and Siêu ưu đãi already list what is on sale);
				    the offers page stays, reached from the home offer strip, banners and the footer. */}
				<SupportProvider value={site.support} bankQr={!!bankQrNow()}>
					<Header
						categories={categories}
						categoryImages={categoryImages}
						keywords={keywords}
						upcoming={upcoming}
						previews={previews}
						collections={collections}
						announcements={topBarLines(site.freeShipThreshold)}
					/>
					<main id="main" tabIndex={-1}>
						<PageTransition>{children}</PageTransition>
					</main>
					<Footer
						site={site}
						programs={{
							offers: promoFlags().flash || !!promoFlags().campaigns,
							loyalty: promoFlags().loyalty,
						}}
					/>
					<TabBar
						categories={categories}
						collections={collections}
						upcoming={upcoming}
						categoryImages={categoryImages}
						accounts={customerAuthAvailable()}
					/>
					<ContactActions />
				</SupportProvider>
				<NetworkStatus />
				<KeyboardInset />
				<ReadyFlag />
				<Suspense>
					<GiftLink />
				</Suspense>
				<CookieConsent
					enabled={
						!!(
							analyticsIds().ga ||
							analyticsIds().clarity ||
							analyticsIds().meta
						)
					}
				/>
			</body>
		</html>
	);
}
