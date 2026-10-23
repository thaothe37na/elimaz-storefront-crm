import {
	ArrowRight,
	Clock,
	MessageCircle,
	RefreshCw,
	Truck,
} from "lucide-react";
import Image from "next/image";
import { HomeFlash } from "../components/HomeFlash";
import { ProductCard } from "../components/ProductCard";
import { SearchForm } from "../components/SearchField";
import Link from "../components/SmartLink";
import { comingSoon, departmentOf } from "../features/catalog/departments";
import { support } from "../features/content/config";
import { readCommerce } from "../server/commerce/read";
export const dynamic = "force-dynamic";
// Words that appear in product names, so every chip finds products.
const quickSearches = [
	"Cổ sen",
	"Cổ đức",
	"Cộc tay",
	"Dài tay",
	"Sơ mi kẻ",
	"Chấm bi",
	"Quần suông",
	"Chân váy bút chì",
];
/** Search-first home (owner brief 2026-10-23): find box on top, then shelves of products, newest first, no storytelling. */
export default function Page() {
	// Catalog is newest first (Nhanh creation order), so every shelf below is too.
	const api = readCommerce(),
		categories = api.categories();
	const onSale = (categoryId?: string) =>
		api
			.catalog({ size: 24, ...(categoryId ? { categoryId } : {}) })
			.items.filter((p) => p.mediaStatus === "AVAILABLE");
	const newest = onSale().slice(0, 6);
	const seen = new Set(newest.map((p) => p.id));
	// Each shelf prefers models not already in "Mới về"; while more remain behind "Xem tất cả" it keeps an even
	// count, so the 2-column grid ends on a full row.
	const shelves = categories
		.map((c) => {
			const all = onSale(c.id),
				count = departmentOf(c.name)?.key === "shirts" ? 6 : 4;
			const list = [
				...all.filter((p) => !seen.has(p.id)),
				...all.filter((p) => seen.has(p.id)),
			].slice(0, count);
			return {
				...c,
				note: departmentOf(c.name)?.note,
				photo: Object.values(all[0]?.galleryByColor ?? {})[0]?.[0],
				products:
					all.length > list.length && list.length % 2
						? list.slice(0, -1)
						: list,
			};
		})
		.filter((c) => c.products.length);
	const soon = comingSoon(categories);
	return (
		<>
			<section className="home-finder" aria-labelledby="home-title">
				<div className="shell-container">
					<p className="kicker">FEEL FREE TO BUY</p>
					<h1 id="home-title">Thoải mái mua sắm</h1>
					<SearchForm label="Tìm sản phẩm" className="home-finder-search" />
					<nav className="home-finder-chips" aria-label="Tìm nhanh">
						{quickSearches.map((q) => (
							<Link key={q} href={`/tim-kiem?q=${encodeURIComponent(q)}`}>
								{q}
							</Link>
						))}
					</nav>
				</div>
			</section>
			<div className="shell-container home-sections">
				<section className="home-categories" aria-label="Danh mục">
					{categories.map((c, i) => {
						const photo = shelves.find((x) => x.id === c.id)?.photo;
						return (
							<Link href={"/san-pham?categoryId=" + c.id} key={c.id}>
								<div className="category-photo">
									{photo ? (
										<Image
											src={photo.url}
											alt=""
											fill
											priority={i < 3}
											sizes="(min-width:1000px) 12vw, 30vw"
										/>
									) : (
										<span className="category-type" aria-hidden="true">
											<span>{c.name}</span>
										</span>
									)}
								</div>
								<h2>{c.name}</h2>
							</Link>
						);
					})}
					{soon.map((d) => (
						<div className="category-soon" key={d.key}>
							<div className="category-photo">
								<span className="category-type">
									<span>{d.label}</span>
									<small>SẮP RA MẮT</small>
								</span>
							</div>
							<h2>{d.label}</h2>
						</div>
					))}
				</section>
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
					<Link href="/tra-cuu">
						<Clock size={20} />
						<span>
							Theo dõi đơn hàng<small>Mã đơn + số điện thoại</small>
						</span>
					</Link>
				</nav>
				<HomeFlash />
				{newest.length > 0 && (
					<section aria-labelledby="home-new-heading">
						<div className="section-head">
							<div>
								<p className="kicker">MUST TRY</p>
								<h2 id="home-new-heading">Mới về</h2>
							</div>
							<Link href="/san-pham" className="text-link">
								Xem tất cả <ArrowRight size={16} aria-hidden="true" />
							</Link>
						</div>
						<div className="product-grid">
							{newest.map((p, i) => (
								<ProductCard key={p.id} product={p} priority={i < 2} />
							))}
						</div>
					</section>
				)}
				{shelves.map((c) => (
					<section key={c.id} aria-labelledby={"shelf-" + c.id}>
						<div className="section-head">
							<div>
								{c.note && <p className="kicker">{c.note.toUpperCase()}</p>}
								<h2 id={"shelf-" + c.id}>{c.name}</h2>
							</div>
							<Link href={"/san-pham?categoryId=" + c.id} className="text-link">
								Xem tất cả <ArrowRight size={16} aria-hidden="true" />
							</Link>
						</div>
						<div className="product-grid">
							{c.products.map((p) => (
								<ProductCard key={p.id} product={p} />
							))}
						</div>
					</section>
				))}
				<section className="home-help" aria-label="Tư vấn">
					<MessageCircle size={22} aria-hidden="true" />
					<div>
						<h2>Cần tư vấn size, màu hoặc đơn hàng?</h2>
						<p>Nhắn ELIMAZ qua Zalo, {support.hours}.</p>
					</div>
					<a
						className="button secondary"
						href={support.zalo}
						target="_blank"
						rel="noopener noreferrer"
					>
						Chat Zalo
					</a>
				</section>
			</div>
		</>
	);
}
