import { ArrowRight } from "lucide-react";
import { ProductCard } from "../../components/ProductCard";
import Link from "../../components/SmartLink";
import {
	categoryScope,
	categoryTree,
} from "../../features/catalog/category-tree";
import { departmentOf } from "../../features/catalog/departments";
import { readCommerce } from "../../server/commerce/read";
export const metadata = { title: "Khám phá theo danh mục" };
export const dynamic = "force-dynamic";
/** CatalogOverview (approved design): every category that has products on sale, four each (one full row on desktop,
 * two full rows on mobile, no empty column), newest first in the brief's department order; departments without
 * products yet are listed as "Sắp ra mắt". */
export default function Page() {
	const api = readCommerce();
	const items = api
		.catalog({ size: 100 })
		.items.filter((p) => p.mediaStatus === "AVAILABLE");
	const categories = api.categories();
	// One section per top-level category; a parent (Áo nữ) shows its sub-categories' models.
	const sections = categoryTree(categories)
		.map((c) => {
			const scope = categoryScope(categories, c.id);
			return { ...c, products: items.filter((p) => scope.has(p.categoryId)) };
		})
		.filter((c) => c.products.length);
	const soon = api.upcomingCategories();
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
			{soon.length > 0 && (
				<section className="catalog-soon" aria-labelledby="soon-heading">
					<div className="section-head">
						<h2 id="soon-heading">Sắp ra mắt</h2>
					</div>
					<ul>
						{soon.map((c) => (
							<li key={c.id}>
								<strong>{c.name}</strong>
								{departmentOf(c.name)?.note && (
									<span>{departmentOf(c.name)?.note}</span>
								)}
							</li>
						))}
					</ul>
				</section>
			)}
		</div>
	);
}
