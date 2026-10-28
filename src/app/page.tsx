import { ArrowRight, LayoutGrid } from "lucide-react";
import { HomeFlash } from "../components/HomeFlash";
import {
	type HeroSlide,
	HomeForYou,
	HomeHero,
	MiniProduct,
} from "../components/HomeSections";
import { HomeProducts } from "../components/HomeShowcase";
import Image from "../components/Photo";
import Link from "../components/SmartLink";
import { departmentOf } from "../features/catalog/departments";
import { shelfProducts, shelves } from "../features/catalog/shelves";
import { readCommerce } from "../server/commerce/read";
export const dynamic = "force-dynamic";
/**
 * Approved homepage (prototype 2026-10-23, after the SHEIN review): short banner with priced picks, free shipping
 * counted from the cart, category circles, new designs, the two label shelves, then "Có thể bạn thích".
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
	const duo = shelves
		.map((shelf) => ({ shelf, products: shelfProducts(shelf, available) }))
		.filter((x) => x.products.length > 0);
	return (
		<>
			{heroSlides.length > 0 && <HomeHero slides={heroSlides} />}
			<nav className="home-circles" aria-label="Danh mục">
				{categories.map((c) => {
					// The category photo staff set in Nhanh, else the first photographed product of the category.
					const photo = c.image
						? { url: c.image }
						: photoOf(available.find((p) => p.categoryId === c.id));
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
			<div className="shell-container home-sections">
				<HomeFlash />
				<HomeProducts items={items} categories={categories} />
				{duo.length > 0 && (
					<section
						className={`home-duo${duo.length === 1 ? " single" : ""}`}
						aria-label="Kệ nổi bật"
					>
						{duo.map(({ shelf, products }) => (
							<div key={shelf.slug} className={`home-duo-card ${shelf.slug}`}>
								<h2>
									<Link href={"/goi-y/" + shelf.slug}>
										{shelf.title}
										<ArrowRight size={16} aria-hidden="true" />
									</Link>
								</h2>
								<div>
									{products.slice(0, duo.length === 1 ? 8 : 4).map((p) => (
										<MiniProduct key={p.id} product={p} />
									))}
								</div>
							</div>
						))}
					</section>
				)}
				<HomeForYou items={available} />
			</div>
		</>
	);
}
