import { notFound } from "next/navigation";
import { ProductCard } from "../../../components/ProductCard";
import Link from "../../../components/SmartLink";
import { shelfProducts, shelves } from "../../../features/catalog/shelves";
import { readCommerce } from "../../../server/commerce/read";
export const dynamic = "force-dynamic";
export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	return { title: shelves.find((s) => s.slug === slug)?.title ?? "Gợi ý" };
}
/** "Xem tất cả" of a homepage shelf: every product carrying its Nhanh label. */
export default async function Page({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	const shelf = shelves.find((s) => s.slug === slug);
	if (!shelf) notFound();
	const items = shelfProducts(
		shelf,
		readCommerce()
			.catalog({ size: 100 })
			.items.filter((p) => p.mediaStatus === "AVAILABLE"),
	);
	return (
		<div className="shell-container">
			<div className="breadcrumbs">
				<Link href="/">Trang chủ</Link>
				<span aria-hidden="true">/</span>
				<span>{shelf.title}</span>
			</div>
			<div className="page-heading">
				<h1>{shelf.title}</h1>
				{items.length > 0 && <p>{items.length} sản phẩm</p>}
			</div>
			{items.length ? (
				<div className="product-grid">
					{items.map((p, i) => (
						<ProductCard key={p.id} product={p} priority={i < 2} />
					))}
				</div>
			) : (
				<div className="home-category-empty">
					<p>{shelf.empty}</p>
					<Link href="/san-pham" className="text-link">
						Xem tất cả sản phẩm
					</Link>
				</div>
			)}
		</div>
	);
}
