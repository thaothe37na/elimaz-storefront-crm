import {
	ArrowRight,
	Clock,
	Info,
	RefreshCw,
	ShoppingBag,
	Truck,
} from "lucide-react";
import Image from "next/image";
import { HomeFlash } from "../components/HomeFlash";
import {
	HomeHero,
	HomeProducts,
	type HomeSlide,
} from "../components/HomeShowcase";
import { ProductCard } from "../components/ProductCard";
import { SearchForm } from "../components/SearchField";
import Link from "../components/SmartLink";
import { departmentOf } from "../features/catalog/departments";
import { CURATED, editorialSort } from "../features/catalog/editorial";
import { support } from "../features/content/config";
import { readCommerce } from "../server/commerce/read";
export const dynamic = "force-dynamic";
export default function Page() {
	// The whole catalogue (not the default first page of 20): category tiles, banners and story photos must find a
	// photographed product in every category, not only in the newest twenty.
	const api = readCommerce(),
		items = api.catalog({ size: 100 }).items,
		categories = api.categories();
	const available = items.filter((p) => p.mediaStatus === "AVAILABLE");
	const byKey = (key: string) =>
		categories.find((c) => departmentOf(c.name)?.key === key);
	const slides: HomeSlide[] = [
		{
			category: "shirts",
			eyebrow: "ELIMAZ · THE WORKDAY EDIT",
			title: ["Thanh lịch mỗi ngày.", "Tự tin theo cách riêng."],
			copy: "Sơ mi công sở với những lựa chọn màu sắc và điểm nhấn riêng.",
			cta: "Khám phá áo",
			tone: "rose",
		},
		{
			category: "skirts",
			eyebrow: "ELIMAZ · EVERYDAY ELEGANCE",
			title: ["Thanh lịch,", "trong từng bước."],
			copy: "Chân váy chữ A và các lựa chọn cho tủ đồ mỗi ngày.",
			cta: "Khám phá chân váy",
			tone: "navy",
		},
		{
			category: "trousers",
			eyebrow: "ELIMAZ · THE DAILY WARDROBE",
			title: ["Chỉn chu,", "theo cách riêng."],
			copy: "Khám phá quần suông và các màu đang có.",
			cta: "Khám phá quần",
			tone: "sand",
		},
	].flatMap((slide) => {
		const category = byKey(slide.category);
		const product = available.find((p) => p.categoryId === category?.id);
		const image = product
			? Object.values(product.galleryByColor)[0]?.[0]
			: undefined;
		return image && category
			? [{ ...slide, image, href: "/san-pham?categoryId=" + category.id }]
			: [];
	});
	// Newest first from Nhanh's creation order (owner brief: new shirts every week show up on their own).
	const latest = items;
	const curated = editorialSort(available, CURATED).slice(0, 4);
	// Categories arrive in the brief's department order (shirts, trousers, skirts first).
	const categoryRail = categories;
	const photoFor = (name: string) => {
		const category = byKey(name);
		const product = available.find((p) => p.categoryId === category?.id);
		return product ? Object.values(product.galleryByColor)[0]?.[0] : undefined;
	};
	const photoOf = (code: string, fallback: string) => {
		const product = available.find((p) => p.code === code);
		return product
			? Object.values(product.galleryByColor)[0]?.[0]
			: photoFor(fallback);
	};
	const storyPhotos = [
		photoOf("EA26.148", "shirts"),
		photoOf("EQ26.002", "trousers"),
	].filter((p): p is NonNullable<typeof p> => Boolean(p));
	return (
		<>
			<SearchForm label="Tìm sản phẩm tại trang chủ" className="home-search" />
			{slides.length > 0 && <HomeHero slides={slides} />}
			<nav className="home-promises" aria-label="Thông tin mua sắm">
				<Link href="/thong-tin/giao-hang">
					<Truck size={20} />
					<span>
						Miễn phí giao hàng<small>Đơn từ 500.000đ</small>
					</span>
				</Link>
				<Link href="/thong-tin/doi-san-pham">
					<RefreshCw size={20} />
					<span>
						7 ngày đổi sản phẩm<small>Xem thông tin đổi hàng</small>
					</span>
				</Link>
				<Link href="/thong-tin/lien-he">
					<Clock size={20} />
					<span>
						Hỗ trợ 8:30–17:30<small>Thứ Hai đến Chủ nhật</small>
					</span>
				</Link>
			</nav>
			<div className="shell-container home-sections">
				<section className="home-categories" aria-label="Khám phá danh mục">
					{categoryRail.map((c) => {
						const p = available.find((x) => x.categoryId === c.id),
							photo = p ? Object.values(p.galleryByColor)[0]?.[0] : undefined,
							label = c.name;
						return (
							<Link href={"/san-pham?categoryId=" + c.id} key={c.id}>
								<div className="category-photo">
									{photo ? (
										<Image
											src={photo.url}
											alt={c.name}
											fill
											sizes={`(min-width:1000px) ${Math.round(100 / Math.max(categoryRail.length, 3))}vw, 34vw`}
										/>
									) : (
										<span className="category-type" aria-hidden="true">
											<span>{label}</span>
											<small>ELIMAZ</small>
										</span>
									)}
								</div>
								<h2>{label}</h2>
							</Link>
						);
					})}
				</section>
				<HomeFlash />
				<HomeProducts items={latest} categories={categories} />
				<section className="home-story">
					<div className="home-story-images">
						{storyPhotos.map((photo) => (
							<div key={photo.url}>
								<Image
									src={photo.url}
									alt={photo.alt}
									fill
									sizes="(min-width:1000px) 25vw, 50vw"
								/>
							</div>
						))}
					</div>
					<div className="home-story-copy">
						<p className="kicker">ELIMAZ / STYLE NOTES</p>
						<h2>
							Chỉn chu mỗi ngày,
							<br />
							theo cách riêng.
						</h2>
						<p>
							Khám phá những lựa chọn áo, quần và chân váy để tự kết hợp tủ đồ
							của mình.
						</p>
						<Link className="button secondary" href="/bo-suu-tap/cong-so">
							Tìm cảm hứng phối đồ <ArrowRight size={18} />
						</Link>
					</div>
				</section>
				<section aria-labelledby="home-curated-heading">
					<div className="section-head">
						<h2 id="home-curated-heading">ELIMAZ tuyển chọn</h2>
						<Link href="/bo-suu-tap/cong-so" className="text-link">
							Xem tất cả <ArrowRight size={16} />
						</Link>
					</div>
					<div className="product-grid">
						{curated.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				</section>
				<section className="home-brand">
					<p className="kicker">ELIMAZ</p>
					<h2>
						Thanh lịch trong
						<br />
						từng lựa chọn.
					</h2>
					<Link className="text-link" href="/thong-tin/ve-elimaz">
						Khám phá câu chuyện
					</Link>
				</section>
				<section className="home-shopping-help" aria-label="Hỗ trợ mua sắm">
					<div>
						<ShoppingBag size={24} />
						<h3>Mua sắm không cần tài khoản</h3>
						<p>Chọn màu, size và gửi thông tin nhận hàng.</p>
					</div>
					<div>
						<Truck size={24} />
						<h3>Xác nhận trước khi giao</h3>
						<p>Chọn dịch vụ và kiểm tra phí ở bước đặt hàng.</p>
					</div>
					<a href={support.zalo} target="_blank" rel="noopener noreferrer">
						<Info size={24} />
						<h3>Tư vấn cùng ELIMAZ</h3>
						<p>
							{support.label} · {support.hours}
						</p>
					</a>
				</section>
			</div>
		</>
	);
}
