"use client";
import { Heart } from "lucide-react";
import { useProducts } from "../features/catalog/use-products";
import { useWishlist } from "../features/wishlist/store";
import { ProductCard } from "./ProductCard";
import Link from "./SmartLink";
export function WishlistPage() {
	const list = useWishlist();
	const { items, status, retry } = useProducts(list.map((x) => x.variantId));
	const products = list
		.map((x) => items.find((p) => p.slug === x.slug))
		.filter((p): p is NonNullable<typeof p> => Boolean(p));
	if (!list.length)
		return (
			<div className="state-page">
				<Heart aria-hidden="true" className="state-icon" />
				<h1>Chưa có sản phẩm yêu thích</h1>
				<p>Chạm biểu tượng trái tim trên sản phẩm để lưu lại và xem sau.</p>
				<Link className="button full" href="/san-pham">
					Khám phá sản phẩm
				</Link>
			</div>
		);
	return (
		<div className="wishlist-page">
			<div className="page-heading">
				<p className="kicker">ELIMAZ · YÊU THÍCH</p>
				<h1>Sản phẩm yêu thích</h1>
				<p className="muted">
					{list.length} sản phẩm. Đăng nhập để giữ danh sách trên mọi thiết bị.
				</p>
			</div>
			{status === "loading" ? (
				<p className="loading-line" role="status">
					Đang tải sản phẩm…
				</p>
			) : status === "error" ? (
				<div className="inline-state" role="alert">
					<h3>Chưa tải được danh sách</h3>
					<p>Các sản phẩm đã lưu vẫn được giữ.</p>
					<button type="button" className="button secondary" onClick={retry}>
						Thử lại
					</button>
				</div>
			) : (
				<>
					<div className="product-grid">
						{products.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
					{products.length < list.length && (
						<p className="muted wishlist-gone">
							{list.length - products.length} sản phẩm không còn được bán.
						</p>
					)}
				</>
			)}
		</div>
	);
}
