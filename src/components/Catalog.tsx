import { categoryTree } from "../features/catalog/category-tree";
import { collectionName } from "../features/catalog/collections";
import { Info } from "lucide-react";
import type { FacetRow } from "../features/catalog/facets";
import {
	type CatalogFilter,
	catalogSearch,
	filterValues,
} from "../features/catalog/filters";
import type { SpecOption } from "../features/catalog/specs";
import { colorLabel } from "../features/catalog/swatch";
import type { Category, PublicProduct } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { CatalogControls } from "./CatalogControls";
import { CatalogGrid } from "./CatalogGrid";
import { SearchForm } from "./SearchField";
import Link from "./SmartLink";
export function Catalog({
	title,
	items,
	categories,
	upcoming = [],
	categoryId,
	query,
	filters = {},
	next = null,
	total = items.length,
	facets = [],
	description,
	specOptions = [],
}: {
	title: string;
	items: PublicProduct[];
	categories: Category[];
	/** Sub-categories created in Nhanh with nothing on sale yet: a "Sắp ra mắt" tab under their parent. */
	upcoming?: Category[];
	categoryId?: string;
	query?: string;
	filters?: CatalogFilter;
	next?: string | null;
	total?: number;
	/** In-stock colour/size pairs per product of this category/search (Size / Màu chips, empty-result help). */
	facets?: FacetRow[];
	description?: string;
	/** Attribute filter choices (Chất liệu, Kiểu cổ…) counted over this category/search. */
	specOptions?: SpecOption[];
}) {
	const category = categories.find((c) => c.id === categoryId);
	// Tabs: inside a category that has sub-categories in Nhanh, "Tất cả <cha>" and its sub-categories; elsewhere the
	// top-level categories. On a list the site fills itself (Sản phẩm mới…) the tabs narrow that list.
	const tree = categoryTree(categories, upcoming);
	const parent = category
		? tree.find(
				(r) =>
					r.children.length &&
					(r.id === category.id ||
						r.children.some((c) => c.id === category.id)),
			)
		: undefined;
	const listName = collectionName(filters.collection);
	const tabBase = filters.collection
		? `/san-pham?collection=${filters.collection}`
		: "/san-pham";
	const tabHref = (id?: string) =>
		id
			? tabBase + (filters.collection ? "&" : "?") + "categoryId=" + id
			: tabBase;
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
	const without = (...keys: (keyof CatalogFilter)[]) => {
		const next = catalogSearch({ ...filters, q: query });
		for (const k of [...keys, "cursor", "size"]) next.delete(k);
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
				) : listName ? (
					<span>{listName}</span>
				) : category ? (
					<>
						<Link href="/san-pham">Sản phẩm</Link>
						<span aria-hidden="true">/</span>
						{parent && parent.id !== category.id && (
							<>
								<Link href={"/san-pham?categoryId=" + parent.id}>
									{parent.name}
								</Link>
								<span aria-hidden="true">/</span>
							</>
						)}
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
				{parent ? (
					<Link
						href={tabHref(parent.id)}
						aria-current={parent.id === categoryId ? "page" : undefined}
					>
						Tất cả {parent.name}
					</Link>
				) : (
					<Link
						href={tabHref()}
						aria-current={!categoryId ? "page" : undefined}
					>
						Tất cả
					</Link>
				)}
				{(parent ? parent.children : tree).map((c) =>
					"soon" in c && c.soon ? (
						<span key={c.id} className="is-soon" aria-disabled="true">
							{c.name}
							<small>Sắp ra mắt</small>
						</span>
					) : (
						<Link
							href={tabHref(c.id)}
							key={c.id}
							aria-current={c.id === categoryId ? "page" : undefined}
						>
							{c.name}
						</Link>
					),
				)}
			</nav>
			<CatalogControls
				filters={filters}
				facets={facets}
				total={total}
				categories={categories}
				specOptions={specOptions}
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
