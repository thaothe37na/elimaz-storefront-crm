import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import { HomeFlash, HomeOffer } from "../components/HomeFlash";
import { HomeLooks } from "../components/HomeLooks";
import {
	type HeroSlide,
	HomeForYou,
	HomeHero,
} from "../components/HomeSections";
import { HomeProducts } from "../components/HomeShowcase";
import { Icon } from "../components/lab/Icon";
import Image from "../components/Photo";
import { money } from "../components/ProductCard";
import { HomeResume } from "../components/RecentlyViewed";
import Link from "../components/SmartLink";
import { delivery, support } from "../features/content/config";
import { departmentOf } from "../features/catalog/departments";
import { readCommerce } from "../server/commerce/read";
import { siteConfig } from "../server/site/config";
export const dynamic = "force-dynamic";
/** Home page: the banners and looks come from the admin, the rest from the catalogue (see the render below). */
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
	const freeShip = siteConfig().freeShipThreshold || undefined;
	// Lab "Thanh lịch tối giản · bản đầy đủ" home (owner 03/11/2026): banner, "Xem tiếp", the running offer, "Hôm nay
	// mặc gì?", the categories, new designs, flash sale, "Có thể bạn thích", then the four promises.
	return (
		<div className="home-root">
			{heroSlides.length > 0 && <HomeHero slides={heroSlides} />}
			<HomeResume />
			<HomeOffer />
			{looks.length > 0 && (
				<HomeLooks
					looks={looks}
					zalo={support.zalo}
					freeShipThreshold={freeShip}
				/>
			)}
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
				<nav className="cats" aria-label="Danh mục">
					{categoryTree(categories).map((c) => {
						// The category photo staff set in Nhanh, else the first photographed product of the category (a
						// parent: of its sub-categories).
						const scope = categoryScope(categories, c.id);
						const photo = c.image
							? { url: c.image }
							: photoOf(available.find((p) => scope.has(p.categoryId)));
						return (
							<Link
								href={"/san-pham?categoryId=" + c.id}
								key={c.id}
								className="cat"
							>
								{photo ? (
									<Image
										src={photo.url}
										alt=""
										fill
										sizes="(min-width:760px) 20vw, 50vw"
									/>
								) : (
									<span className="noimg">ELIMAZ</span>
								)}
								<span>{c.name}</span>
							</Link>
						);
					})}
				</nav>
			</section>
			<HomeProducts items={items} categories={categories} />
			<HomeFlash />
			<HomeForYou items={available} />
			<section className="trust" aria-label="Cam kết của ELIMAZ">
				<div>
					<b>
						<Icon name="truck" /> Giao {delivery.minDays}–{delivery.maxDays}{" "}
						ngày
					</b>
					{freeShip
						? `Miễn phí giao từ ${money(freeShip)}`
						: "Giao hàng toàn quốc"}
				</div>
				<div>
					<b>
						<Icon name="swap" /> Đổi size 7 ngày
					</b>
					Theo điều kiện đổi hàng
				</div>
				<div>
					<b>
						<Icon name="shield" /> Kiểm hàng khi nhận
					</b>
					Xem hàng trước khi trả tiền
				</div>
				<div>
					<b>
						<Icon name="cash" /> Thanh toán COD
					</b>
					Trả tiền khi nhận hàng
				</div>
			</section>
		</div>
	);
}
