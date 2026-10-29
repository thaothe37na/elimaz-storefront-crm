"use client";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import { collectionHref } from "../features/catalog/collections";
import type { Category, PublicProduct } from "../features/commerce/contracts";
import { ProductCard } from "./ProductCard";
import Link from "./SmartLink";
export function HomeProducts({
	items,
	categories,
}: {
	items: PublicProduct[];
	categories: Category[];
}) {
	const [category, setCategory] = useState("");
	// Top-level categories; a parent (Áo nữ) shows its sub-categories' models too.
	const scope = category ? categoryScope(categories, category) : null;
	const selected = items
		.filter((p) => !scope || scope.has(p.categoryId))
		.slice(0, 10);
	return (
		<section className="home-new" aria-labelledby="home-new-heading">
			<div className="section-head">
				<div>
					<p className="kicker">DÀNH CHO TỦ ĐỒ CỦA BẠN</p>
					<h2 id="home-new-heading">Thiết kế mới</h2>
				</div>
				<Link href={collectionHref("moi")} className="text-link">
					Xem tất cả <ArrowRight size={16} aria-hidden="true" />
				</Link>
			</div>
			<div
				className="home-product-tabs"
				aria-label="Chọn danh mục thiết kế mới"
			>
				{[{ id: "", name: "Tất cả" }, ...categoryTree(categories)].map((c) => (
					<button
						key={c.id}
						type="button"
						aria-pressed={category === c.id}
						onClick={() => setCategory(c.id)}
					>
						{c.name === "Đồ ngủ cao cấp" ? "Đồ ngủ" : c.name}
					</button>
				))}
			</div>
			{selected.length ? (
				<div className="product-grid">
					{selected.map((p) => (
						<ProductCard key={p.id} product={p} />
					))}
				</div>
			) : (
				<div className="home-category-empty">
					<p>Danh mục đang được cập nhật.</p>
					<Link href={`/san-pham?categoryId=${category}`} className="text-link">
						Khám phá danh mục
					</Link>
				</div>
			)}
		</section>
	);
}
