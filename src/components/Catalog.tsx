import { Info } from "lucide-react";
import type { FacetRow } from "../features/catalog/facets";
import { type CatalogFilter, filterValues } from "../features/catalog/filters";
import { colorLabel } from "../features/catalog/swatch";
import type { Category, PublicProduct } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import type { AttributeKey } from "../features/content/products";
import { CatalogControls } from "./CatalogControls";
import { CatalogGrid } from "./CatalogGrid";
import { SearchForm } from "./SearchField";
import Link from "./SmartLink";
export function Catalog({
	title,
	items,
	categories,
	categoryId,
	query,
	filters = {},
	next = null,
	total = items.length,
	facets = [],
	description,
	attributeOptions = {},
	attributes = {},
}: {
	title: string;
	items: PublicProduct[];
	categories: Category[];
	categoryId?: string;
	query?: string;
	filters?: CatalogFilter;
	next?: string | null;
	total?: number;
	/** In-stock colour/size pairs per product of this category/search (Size / Màu chips, empty-result help). */
	facets?: FacetRow[];
	description?: string;
	attributeOptions?: Partial<Record<AttributeKey, string[]>>;
	attributes?: Partial<Record<AttributeKey, string>>;
}) {
	const category = categories.find((c) => c.id === categoryId);
	const chosenSizes = filterValues(filters.variantSize),
		chosenColors = filterValues(filters.color);
	// Nothing in this colour at this size: say so, and name the colours that size does have (real stock).
	const otherColors =
		chosenSizes.length && chosenColors.length
			? [
					...new Set(
						facets
							.flat()
							.map((p) => p.split("|"))
							.filter(([, s]) => chosenSizes.includes(s))
							.map(([c]) => c),
					),
				]
			: [];
	const emptyTitle =
		chosenSizes.length && chosenColors.length
			? `Chưa có mẫu màu ${chosenColors.map(colorLabel).join(", ")} ở size ${chosenSizes.join(", ")}`
			: chosenSizes.length
				? `Chưa có mẫu còn size ${chosenSizes.join(", ")}`
				: `Chưa có mẫu màu ${chosenColors.map(colorLabel).join(", ")} còn hàng`;
	const without = (...keys: string[]) => {
		const next = new URLSearchParams();
		for (const [k, v] of Object.entries({
			...filters,
			...attributes,
			q: query,
		}))
			if (
				v !== undefined &&
				v !== "" &&
				!keys.includes(k) &&
				k !== "cursor" &&
				k !== "size"
			)
				next.set(k, String(v));
		const search = next.toString();
		return (
			(query !== undefined ? "/tim-kiem" : "/san-pham") +
			(search ? "?" + search : "")
		);
	};
	if (query && !items.length)
		return (
			<div className="shell-container">
				<div className="state-page">
					<Info aria-hidden="true" className="state-icon" />
					<h1>Chưa tìm thấy sản phẩm</h1>
					<p>Thử từ khóa ngắn hơn hoặc khám phá theo loại sản phẩm.</p>
					<SearchForm label="Tìm lại sản phẩm" initial={query} />
					<Link className="button secondary full" href="/san-pham">
						Xem tất cả sản phẩm
					</Link>
				</div>
			</div>
		);
	return (
		<div className="shell-container catalog-page">
			<nav className="breadcrumbs" aria-label="Đường dẫn">
				<Link href="/">Trang chủ</Link>
				<span aria-hidden="true">/</span>
				{query !== undefined ? (
					<span>Tìm kiếm</span>
				) : category ? (
					<>
						<Link href="/san-pham">Sản phẩm</Link>
						<span aria-hidden="true">/</span>
						<span>{category.name}</span>
					</>
				) : (
					<span>Sản phẩm</span>
				)}
			</nav>
			<div className="catalog-title">
				{query !== undefined && (
					<SearchForm
						label="Tìm sản phẩm"
						initial={query}
						className="catalog-search"
					/>
				)}
				<h1>{title}</h1>
				{description && <p className="catalog-description">{description}</p>}
			</div>
			<nav className="category-tabs" aria-label="Loại sản phẩm">
				<Link href="/san-pham" aria-current={!categoryId ? "page" : undefined}>
					Tất cả
				</Link>
				{categories.map((c) => (
					<Link
						href={"/san-pham?categoryId=" + c.id}
						key={c.id}
						aria-current={c.id === categoryId ? "page" : undefined}
					>
						{c.name}
					</Link>
				))}
			</nav>
			<CatalogControls
				filters={filters}
				facets={facets}
				total={total}
				categories={categories}
				attributeOptions={attributeOptions}
				attributes={attributes}
			/>
			{items.length ? (
				<CatalogGrid
					key={JSON.stringify(filters)}
					initial={{ items, next, total }}
					filters={filters}
				/>
			) : chosenSizes.length || chosenColors.length ? (
				<div className="empty-state filter-empty">
					<h2>{emptyTitle}</h2>
					{otherColors.length > 0 && (
						<p className="muted">
							Size {chosenSizes.join(", ")} đang có màu{" "}
							{otherColors.map(colorLabel).join(", ")}.
						</p>
					)}
					<div className="filter-empty-actions">
						{chosenColors.length > 0 && chosenSizes.length > 0 && (
							<Link className="button secondary" href={without("color")}>
								Bỏ lọc màu
							</Link>
						)}
						<Link
							className="button secondary"
							href={without("variantSize", "color")}
						>
							Bỏ lọc size và màu
						</Link>
						<a
							className="text-link"
							href={support.zalo}
							target="_blank"
							rel="noopener noreferrer"
						>
							Nhờ ELIMAZ tư vấn size
						</a>
					</div>
				</div>
			) : (
				<div className="empty-state">
					<h2>Chưa tìm thấy sản phẩm</h2>
					<p className="muted">
						Thử từ khóa ngắn hơn hoặc khám phá theo loại sản phẩm.
					</p>
					<Link className="button secondary" href="/san-pham">
						Xem tất cả sản phẩm
					</Link>
				</div>
			)}
		</div>
	);
}
