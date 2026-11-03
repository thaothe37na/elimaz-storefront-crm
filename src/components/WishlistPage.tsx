"use client";
import { useProducts } from "../features/catalog/use-products";
import { useWishlist } from "../features/wishlist/store";
import { ProductCard } from "./ProductCard";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Link from "./SmartLink";
export function WishlistPage() {
	const list = useWishlist();
	const { items, status, retry } = useProducts(list.map((x) => x.variantId));
	const products = list
		.map((x) => items.find((p) => p.slug === x.slug))
		.filter((p): p is NonNullable<typeof p> => Boolean(p));
	// Lab wishlist (wishFull): heading, the count and sign-in note, the grid ending with a tile to more products.
	const head = (
		<div className="page-h">
			<span className="eyebrow">ELIMAZ · Yêu thích</span>
			<h1 className="h-disp">Sản phẩm yêu thích</h1>
		</div>
	);
	if (!list.length)
		return (
			<div className="wishlist-page">
				{head}
				<StateBlock
					icon="heart"
					title="Chưa có sản phẩm yêu thích"
					text="Chạm biểu tượng trái tim trên ảnh sản phẩm để lưu mẫu bạn thích."
				>
					<Link className="btn btn-dark" href="/san-pham">
						Khám phá sản phẩm
					</Link>
				</StateBlock>
			</div>
		);
	return (
		<div className="wishlist-page">
			{head}
			{status === "loading" ? (
				<StateBlock icon="clock" role="status" title="Đang tải sản phẩm…" />
			) : status === "error" ? (
				<StateBlock
					icon="info"
					role="alert"
					title="Chưa tải được danh sách"
					text="Các sản phẩm đã lưu vẫn được giữ."
				>
					<button type="button" className="btn btn-dark" onClick={retry}>
						Thử lại
					</button>
				</StateBlock>
			) : (
				<div className="list-grid">
					<p className="muted">
						{list.length} sản phẩm.{" "}
						<Link className="lnk" href="/tai-khoan/dang-nhap">
							Đăng nhập
						</Link>{" "}
						để giữ danh sách trên mọi thiết bị.
					</p>
					{products.length < list.length && (
						<p className="muted sm wishlist-gone">
							{list.length - products.length} sản phẩm không còn được bán.
						</p>
					)}
					<div className="grid product-grid">
						{products.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
						{products.length % 4 > 0 && (
							<Link href="/san-pham" className="filltile">
								<span>Khám phá thêm sản phẩm</span>
								<Icon name="arrow" />
							</Link>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
