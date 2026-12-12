"use client";
import { useState } from "react";
import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import { collectionHref } from "../features/catalog/collections";
import type { Category, PublicProduct } from "../features/commerce/contracts";
import { StateBlock } from "./lab/StateBlock";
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
		.slice(0, 12);
	// Lab "Thiết kế mới": a tab per top-level category, eight newest models.
	return (
		<section className="sec wrapx home-new" aria-labelledby="home-new-heading">
			<div className="sec-h">
				<div>
					<span className="eyebrow">Dành cho tủ đồ của bạn</span>
					<h2 className="h-disp" id="home-new-heading">
						Thiết kế mới
					</h2>
				</div>
				<Link href={collectionHref("moi")}>Xem tất cả</Link>
			</div>
			<div className="chips" aria-label="Chọn danh mục thiết kế mới">
				{[{ id: "", name: "Tất cả" }, ...categoryTree(categories)].map((c) => (
					<button
						key={c.id}
						type="button"
						className="chip"
						aria-pressed={category === c.id}
						onClick={() => setCategory(c.id)}
					>
						{c.name === "Đồ ngủ cao cấp" ? "Đồ ngủ" : c.name}
					</button>
				))}
			</div>
			{selected.length ? (
				<div className="grid g-top product-grid rows-2">
					{selected.map((p) => (
						<ProductCard key={p.id} product={p} />
					))}
				</div>
			) : (
				<div className="grid g-top">
					<div className="span">
						<StateBlock icon="box" title="Danh mục đang được cập nhật.">
							<Link
								href={`/san-pham?categoryId=${category}`}
								className="btn btn-line"
							>
								Khám phá danh mục
							</Link>
						</StateBlock>
					</div>
				</div>
			)}
		</section>
	);
}
