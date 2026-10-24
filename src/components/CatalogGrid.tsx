"use client";
import { useState } from "react";
import type { CatalogFilter } from "../features/catalog/filters";
import { commerceRequest } from "../features/commerce/client";
import {
	catalogSchema,
	type PublicProduct,
} from "../features/commerce/contracts";
import { ProductCard } from "./ProductCard";
export function CatalogGrid({
	initial,
	filters,
}: {
	initial: { items: PublicProduct[]; next: string | null; total: number };
	filters: CatalogFilter;
}) {
	const [items, setItems] = useState(initial.items),
		[next, setNext] = useState(initial.next),
		[status, setStatus] = useState<"ready" | "loading" | "error">("ready");
	async function more() {
		if (!next || status === "loading") return;
		setStatus("loading");
		const query = new URLSearchParams();
		for (const [k, v] of Object.entries({ ...filters, cursor: next }))
			if (v !== undefined) query.set(k, String(v));
		try {
			const page = await commerceRequest("catalog?" + query, catalogSchema);
			setItems((old) => [
				...old,
				...page.items.filter((p) => !old.some((x) => x.id === p.id)),
			]);
			setNext(page.next);
			setStatus("ready");
		} catch {
			setStatus("error");
		}
	}
	return (
		<>
			<div className="product-grid">
				{items.map((p, i) => (
					<ProductCard
						key={p.id}
						product={p}
						preferredColor={filters.color?.split(",")[0]}
						priority={i < 2}
					/>
				))}
			</div>
			<div className="catalog-end" aria-live="polite">
				<p>
					Đang xem {items.length} / {initial.total} sản phẩm
				</p>
				{status === "error" && (
					<p role="alert" className="error">
						Chưa tải được phần tiếp theo. Các sản phẩm đang xem vẫn được giữ.
					</p>
				)}
				{next ? (
					<button
						type="button"
						className="button secondary"
						disabled={status === "loading"}
						onClick={more}
					>
						{status === "loading"
							? "Đang tải…"
							: status === "error"
								? "Thử tải lại"
								: "Xem thêm sản phẩm"}
					</button>
				) : (
					<p>Đã hiển thị tất cả sản phẩm phù hợp.</p>
				)}
			</div>
		</>
	);
}
