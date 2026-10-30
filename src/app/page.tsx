import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import { LayoutGrid } from "lucide-react";
import { HomeFlash } from "../components/HomeFlash";
import { HomeLooks } from "../components/HomeLooks";
import {
	type HeroSlide,
	HomeForYou,
	HomeHero,
} from "../components/HomeSections";
import { HomeProducts } from "../components/HomeShowcase";
import Image from "../components/Photo";
import { HomeResume } from "../components/RecentlyViewed";
import Link from "../components/SmartLink";
import { support } from "../features/content/config";
import { departmentOf } from "../features/catalog/departments";
import { readCommerce } from "../server/commerce/read";
import { siteConfig } from "../server/site/config";
export const dynamic = "force-dynamic";
/**
 * Approved homepage (prototype 2026-10-23, after the SHEIN review): short banner with priced picks, free shipping
 * counted from the cart, category circles, new designs, then "Có thể bạn thích". From 29/10 (mockup A): "Xem tiếp" for
 * returning shoppers, and "Hôm nay mặc gì?" in place of the category circles once staff have set up looks in the admin.
 */
export default function Page() {
	// The whole catalogue (not the default first page of 20): banners and category circles must find a photographed
	// product in every category, not only in the newest twenty.
	const api = readCommerce(),
		items = api.catalog({ size: 100 }).items,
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
	return (
		<>
			{heroSlides.length > 0 && <HomeHero slides={heroSlides} />}
			<HomeResume />
			{looks.length === 0 && (
				<nav className="home-circles" aria-label="Danh mục">
					{categoryTree(categories).map((c) => {
						// The category photo staff set in Nhanh, else the first photographed product of the category (a parent:
						// of its sub-categories).
						const scope = categoryScope(categories, c.id);
						const photo = c.image
							? { url: c.image }
							: photoOf(available.find((p) => scope.has(p.categoryId)));
						return (
							<Link href={"/san-pham?categoryId=" + c.id} key={c.id}>
								<span className="home-circle">
									{photo ? (
										<Image src={photo.url} alt="" fill sizes="104px" />
									) : (
										<span aria-hidden="true">ELIMAZ</span>
									)}
								</span>
								{c.name}
							</Link>
						);
					})}
					<Link href="/san-pham">
						<span className="home-circle home-circle-all">
							<LayoutGrid aria-hidden="true" />
						</span>
						Tất cả
					</Link>
				</nav>
			)}
			<div className="shell-container home-sections">
				{looks.length > 0 && (
					<HomeLooks
						looks={looks}
						zalo={support.zalo}
						freeShipThreshold={siteConfig().freeShipThreshold || undefined}
					/>
				)}
				<HomeFlash />
				<HomeProducts items={items} categories={categories} />
				<HomeForYou items={available} />
			</div>
		</>
	);
}
