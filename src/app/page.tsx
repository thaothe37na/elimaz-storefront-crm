import { HomeFlashSale } from "../components/FlashSale";
import { HomeFlashStrip } from "../components/HomeFlash";
import { HomeLooks } from "../components/HomeLooks";
import {
	type HeroSlide,
	HomeForYou,
	HomeHero,
} from "../components/HomeSections";
import { HomeProducts } from "../components/HomeShowcase";
import { Icon } from "../components/lab/Icon";
import Image from "../components/Photo";
import Link from "../components/SmartLink";
import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import { departmentOf } from "../features/catalog/departments";
import { delivery } from "../features/content/config";
import { money } from "../features/format/money";
import { catalogAll, readCommerce } from "../server/commerce/read";
import { crmSettings } from "../server/crm/settings";
import { siteConfig } from "../server/site/config";
import { bankQrNow, currentSite } from "../server/site/current";
export const dynamic = "force-dynamic";
// Title, description and share card come from the layout; the canonical drops ad parameters (?fbclid=, ?utm_…).
export const metadata = { alternates: { canonical: "/" } };
/** Home page: the banners and looks come from the admin, the rest from the catalogue (see the render below). */
export default function Page() {
	const support = currentSite().support;
	const bankQr = !!bankQrNow();
	// The whole catalogue, every page (09/11: catalog({ size: 100 }) stopped at the newest 100 of 199 models, so looks
	// and banners with an older product were hidden as if it had stopped selling).
	const api = readCommerce(),
		items = catalogAll(api),
		categories = api.categories();
	const available = items.filter((p) => p.mediaStatus === "AVAILABLE");
	const byKey = (key: string) =>
		categories.find((c) => departmentOf(c.name)?.key === key);
	const photoOf = (p?: (typeof items)[number]) =>
		p ? Object.values(p.galleryByColor)[0]?.[0] : undefined;
	const slides: HeroSlide[] = [
		{
			category: "shirts",
			title: ["Thanh lịch", "mỗi ngày."],
			cta: "Xem sơ mi",
		},
		{
			category: "skirts",
			title: ["Thanh lịch,", "trong từng bước."],
			cta: "Xem chân váy",
		},
		{
			category: "trousers",
			title: ["Chỉn chu,", "theo cách riêng."],
			cta: "Xem quần",
		},
	].flatMap((slide) => {
		const category = byKey(slide.category);
		const inCategory = available.filter((p) => p.categoryId === category?.id);
		const image = photoOf(inCategory[0]);
		return image && category
			? [
					{
						image,
						kicker: category.name.toLocaleUpperCase("vi"),
						title: slide.title,
						cta: slide.cta,
						href: "/san-pham?categoryId=" + category.id,
						picks: inCategory.slice(1, 3).length
							? inCategory.slice(1, 3)
							: inCategory.slice(0, 2),
					},
				]
			: [];
	});
	// Banners set in the admin (campaign sale products, trending, new, a category) replace the built-in category
	// banners; if none of them can show right now (campaign paused, no sales data…) the built-in ones stay.
	const fromAdmin = api.homeBanners(available, categories) ?? [];
	const heroSlides: HeroSlide[] = fromAdmin.length
		? fromAdmin.map((b) => {
				if (b.picture)
					return {
						image: { url: b.picture.desktop, alt: b.picture.alt },
						kicker: "",
						title: [b.picture.alt],
						cta: "",
						href: b.href,
						picks: [],
						kind: b.kind,
						picture: b.picture,
					};
				const products = b.items.flatMap(
					(i) => available.find((p) => p.slug === i.slug) ?? [],
				);
				return {
					image: b.items[0].image,
					kicker: b.kicker.toLocaleUpperCase("vi"),
					title: b.title,
					cta: b.cta,
					href: b.href,
					picks: products.slice(1, 3),
					items: b.items,
					kind: b.kind,
					theme: b.theme,
					badge: b.badge,
					note: b.note,
				};
			})
		: slides;
	const looks = api.homeLooks(available, categories) ?? [];
	const freeShip = siteConfig().freeShipThreshold || undefined;
	// Lab "Thanh lịch tối giản · bản đầy đủ" home (owner 03/11/2026): banner, the running offer, the categories, "Hôm nay
	// mặc gì?", new designs, flash sale, "Có thể bạn thích", then the four promises.
	return (
		<div className="home-root">
			{/* Owner 05/11 "gộp lại 1" (option C): the banner and the running flash sale in one frame — the flash sale as a
			    strip under the banner instead of its own section. */}
			<div className="home-top">
				{heroSlides.length > 0 && <HomeHero slides={heroSlides} />}
				<HomeFlashStrip />
			</div>
			{/* Flash sale through the CRM (Task 217, mockup 216 direction A): its own block right after the banner frame. */}
			{crmSettings().flashSaleEnabled && <HomeFlashSale />}
			{/* Owner 04/11: the categories right under the offer, so a first visit sees what the shop sells. */}
			<section className="sec wrapx" aria-labelledby="home-cats-heading">
				<div className="sec-h">
					<div>
						<span className="eyebrow">Danh mục</span>
						<h2 className="h-disp" id="home-cats-heading">
							Mua theo nhu cầu
						</h2>
					</div>
					<Link href="/san-pham">Tất cả</Link>
				</div>
				{/* Mockup 05/11 (owner: "phải có value, kích thích mua hàng"): each category says what is in it right now —
				    how many models, the lowest price and the best running discount — from the live catalogue. Laptops: a row
				    of compact tiles; phones: a swipe row of round photos with the discount. */}
				<nav className="cats cats-deal" aria-label="Danh mục">
					{categoryTree(categories).map((c) => {
						const scope = categoryScope(categories, c.id);
						// Count, lowest price and best discount over the category's whole list — the number its own page shows
						// (07/11 audit: "Quần nữ 1 mẫu" opened 9; the home page only looked at its first 100 products).
						const all = catalogAll(api, { categoryId: c.id });
						const count = all.length;
						const inCat = all.filter(
							(p) => p.mediaStatus === "AVAILABLE" && scope.has(p.categoryId),
						);
						const photo = c.image ? { url: c.image } : photoOf(inCat[0]);
						const prices = inCat.flatMap((p) =>
							p.variants.flatMap((v) =>
								v.unitPrice > 0 ? [v.saleUnitPrice ?? v.unitPrice] : [],
							),
						);
						const from = prices.length ? Math.min(...prices) : 0;
						const off = Math.max(
							0,
							...inCat.flatMap((p) =>
								p.variants.map((v) =>
									v.saleUnitPrice && v.unitPrice > v.saleUnitPrice
										? Math.round((1 - v.saleUnitPrice / v.unitPrice) * 100)
										: 0,
								),
							),
						);
						return (
							<Link
								href={"/san-pham?categoryId=" + c.id}
								key={c.id}
								className="cat cat-deal"
							>
								<span className="cd-ph">
									{photo ? (
										<Image src={photo.url} alt="" fill sizes="96px" />
									) : (
										<span className="noimg">ELIMAZ</span>
									)}
									{off > 0 && <i className="cd-off">−{off}%</i>}
								</span>
								<span className="cd-tx">
									<b>{c.name}</b>
									<small>
										{count} mẫu{from ? ` · từ ${money(from)}` : ""}
									</small>
									{off > 0 && <em className="cd-deal">Giảm đến {off}%</em>}
								</span>
							</Link>
						);
					})}
				</nav>
			</section>
			{looks.length > 0 && (
				<HomeLooks
					looks={looks}
					zalo={support.zalo}
					freeShipThreshold={freeShip}
				/>
			)}
			<HomeProducts items={items} categories={categories} />
			<HomeForYou items={available} />
			{/* Owner 04/11: no "Bạn vừa xem" block on the home. */}
			<section className="trust" aria-label="Cam kết của ELIMAZ">
				{/* Owner 04/11: icon, title and line as separate pieces so the four cells line up exactly. */}
				<div>
					<Icon name="truck" />
					<b>
						Giao {delivery.minDays}–{delivery.maxDays} ngày
					</b>
					<small>
						{freeShip
							? `Miễn phí giao từ ${money(freeShip)}`
							: "Giao hàng toàn quốc"}
					</small>
				</div>
				<div>
					<Icon name="swap" />
					<b>Đổi size 7 ngày</b>
					<small>Theo điều kiện đổi hàng</small>
				</div>
				<div>
					<Icon name="shield" />
					<b>Kiểm hàng khi nhận</b>
					<small>Xem hàng trước khi trả tiền</small>
				</div>
				<div>
					<Icon name="cash" />
					<b>{bankQr ? "Thanh toán" : "Thanh toán COD"}</b>
					<small>
						{bankQr ? "Chuyển khoản QR hoặc COD" : "Trả tiền khi nhận hàng"}
					</small>
				</div>
			</section>
		</div>
	);
}
