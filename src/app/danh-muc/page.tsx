import { ArrowRight } from "lucide-react";
import { ProductCard } from "../../components/ProductCard";
import Link from "../../components/SmartLink";
import { editorialSort, NEW_ARRIVALS } from "../../features/catalog/editorial";
import { readCommerce } from "../../server/commerce/read";
export const metadata = { title: "Khám phá theo danh mục" };
export const dynamic = "force-dynamic";
const order = (name: string) => {
	const at = ["Áo", "Chân váy", "Quần"].indexOf(name);
	return at < 0 ? 9 : at;
};
/** CatalogOverview (approved design): every category that has products on sale, four each (one full row on desktop,
 * two full rows on mobile, no empty column). Empty ones stay hidden. */
export default function Page() {
	const api = readCommerce();
	const items = editorialSort(
		api
			.catalog({ size: 100 })
			.items.filter((p) => p.mediaStatus === "AVAILABLE"),
		NEW_ARRIVALS,
	);
	const sections = api
		.categories()
		.map((c) => ({
			...c,
			products: items.filter((p) => p.categoryId === c.id),
		}))
		.filter((c) => c.products.length)
		.sort((a, b) => order(a.name) - order(b.name));
	return (
		<div className="shell-container catalog-overview">
			<div className="page-heading">
				<p className="kicker">SẢN PHẨM THEO DANH MỤC</p>
				<h1>Khám phá ELIMAZ</h1>
			</div>
			{sections.length ? (
				sections.map((c) => (
					<section key={c.id} aria-labelledby={"cat-" + c.id}>
						<div className="section-head">
							<h2 id={"cat-" + c.id}>{c.name}</h2>
							<Link
								className="text-link"
								href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
							>
								Xem danh mục <ArrowRight size={16} aria-hidden="true" />
							</Link>
						</div>
						<div className="product-grid">
							{c.products.slice(0, 4).map((p) => (
								<ProductCard key={p.id} product={p} />
							))}
						</div>
					</section>
				))
			) : (
				<p className="muted">Sản phẩm đang được cập nhật.</p>
			)}
		</div>
	);
}
