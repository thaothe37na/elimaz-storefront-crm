"use client";
import { useState } from "react";
import { type CatalogFilter, catalogSearch } from "../features/catalog/filters";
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
		const query = catalogSearch({ ...filters, cursor: next });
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
	// Lab grid with "Đang xem N / M", a progress line and "Xem thêm sản phẩm".
	return (
		<>
			<div
				className={"grid product-grid" + (status === "loading" ? " busy" : "")}
			>
				{items.map((p, i) => (
					<ProductCard
						key={p.id}
						product={p}
						preferredColor={filters.color?.split(",")[0]}
						priority={i < 2}
					/>
				))}
			</div>
			{next ? (
				<div className="more-box catalog-end" aria-live="polite">
					<span>
						Đang xem {items.length} / {initial.total} sản phẩm
					</span>
					<div className="bar" aria-hidden="true">
						<i
							style={{
								width: `${Math.round((items.length / Math.max(initial.total, 1)) * 100)}%`,
							}}
						/>
					</div>
					{status === "error" && (
						<p role="alert" className="ferr error">
							Chưa tải được phần tiếp theo. Các sản phẩm đang xem vẫn được giữ.
						</p>
					)}
					<button
						type="button"
						className="btn btn-line"
						disabled={status === "loading"}
						onClick={more}
					>
						{status === "loading"
							? "Đang tải…"
							: status === "error"
								? "Thử tải lại"
								: "Xem thêm sản phẩm"}
					</button>
				</div>
			) : (
				<div className="catalog-end" aria-live="polite">
					<p className="end">
						Đang xem {items.length} / {initial.total} sản phẩm. Đã hiển thị tất
						cả sản phẩm phù hợp.
					</p>
				</div>
			)}
		</>
	);
}
