import type { ReactNode } from "react";
import { categoryTree } from "../features/catalog/category-tree";
import { collectionName } from "../features/catalog/collections";
import type { FacetRow } from "../features/catalog/facets";
import {
	type CatalogFilter,
	catalogSearch,
	filterValues,
} from "../features/catalog/filters";
import type { SpecOption } from "../features/catalog/specs";
import { colorLabel } from "../features/catalog/swatch";
import type { Category, PublicProduct } from "../features/commerce/contracts";
import { currentSite } from "../server/site/current";
import { CatalogControls } from "./CatalogControls";
import { CatalogGrid } from "./CatalogGrid";
import { FilterSidebar } from "./FilterSidebar";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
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
	colorImages = {},
	description,
	specOptions = [],
	basePath,
	head,
}: {
	title: string;
	items: PublicProduct[];
	categories: Category[];
	/** Sub-categories created in the CRM with nothing on sale yet: a "Sắp ra mắt" tab under their parent. */
	upcoming?: Category[];
	categoryId?: string;
	query?: string;
	filters?: CatalogFilter;
	next?: string | null;
	total?: number;
	/** In-stock colour/size pairs per product of this category/search (Size / Màu chips, empty-result help). */
	facets?: FacetRow[];
	/** A photo per colour name, for the colour thumbnails in the filters. */
	colorImages?: Record<string, string>;
	description?: string;
	/** Attribute filter choices (Chất liệu, Kiểu cổ…) counted over this category/search. */
	specOptions?: SpecOption[];
	/** A list with its own page (a campaign, /uu-dai/<slug>): category tabs and "bỏ lọc" links stay on it. */
	basePath?: string;
	/** Shown above the list in place of the breadcrumbs (the campaign's banner, which has its own). */
	head?: ReactNode;
}) {
	const { support } = currentSite();
	const category = categories.find((c) => c.id === categoryId);
	// Tabs: inside a category that has sub-categories in the CRM, "Tất cả <cha>" and its sub-categories; elsewhere the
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
	const tabBase =
		basePath ??
		(filters.collection
			? `/san-pham?collection=${filters.collection}`
			: "/san-pham");
	const tabHref = (id?: string) =>
		id
			? tabBase + (tabBase.includes("?") ? "&" : "?") + "categoryId=" + id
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
		for (const k of [
			...keys,
			"cursor",
			"size",
			...(basePath ? ["campaign"] : []),
		])
			next.delete(k);
		const search = next.toString();
		return (
			(basePath ?? (query !== undefined ? "/tim-kiem" : "/san-pham")) +
			(search ? "?" + search : "")
		);
	};
	const soonTabs = (parent ? parent.children : tree).filter(
		(c) => "soon" in c && c.soon,
	);
	const crumbs = (
		<nav className="crumbs breadcrumbs" aria-label="Đường dẫn">
			<Link href="/">Trang chủ</Link>
			<span aria-hidden="true">/</span>
			{query !== undefined ? (
				<span aria-current="page">Tìm kiếm</span>
			) : listName ? (
				<span aria-current="page">{listName}</span>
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
					<span aria-current="page">{category.name}</span>
				</>
			) : (
				<span aria-current="page">Sản phẩm</span>
			)}
		</nav>
	);
	// Lab "Thanh lịch tối giản" search with nothing found: the search form again, then all products and the
	// categories.
	if (query && !items.length)
		return (
			<>
				{crumbs}
				<div className="list-h">
					<SearchForm label="Tìm lại sản phẩm" initial={query} />
					<h1 className="h-disp">{title}</h1>
					<p>0 sản phẩm</p>
				</div>
				<div className="list-grid">
					<StateBlock
						icon="search"
						title="Chưa tìm thấy sản phẩm"
						text="Thử từ khóa ngắn hơn hoặc khám phá theo loại sản phẩm."
					>
						<Link className="btn btn-dark" href="/san-pham">
							Xem tất cả sản phẩm
						</Link>
						{/* Owner 05/11: a search with nothing found asks what the shopper wanted (topic "Sản phẩm"). */}
						<p className="state-fbk">
							Chưa có mẫu bạn tìm?{" "}
							<Link href="/gop-y?chu-de=product">Góp ý để ELIMAZ nhập về</Link>
						</p>
					</StateBlock>
					<div className="chips wrap">
						{tree.map((c) => (
							<Link
								key={c.id}
								className="chip"
								href={"/san-pham?categoryId=" + c.id}
							>
								{c.name === "Đồ ngủ cao cấp" ? "Đồ ngủ" : c.name}
							</Link>
						))}
					</div>
				</div>
			</>
		);
	// Lab list (listFull): breadcrumbs, title and count, category tabs, the filter bar, the grid.
	return (
		<div className="catalog-page">
			{head ?? crumbs}
			<div className="list-h">
				{query !== undefined && (
					<SearchForm label="Tìm sản phẩm" initial={query} />
				)}
				{/* Under a campaign banner (its name is the page's h1) the list title is for screen readers only. */}
				{head ? (
					<h2 className="sr-only">{title}</h2>
				) : (
					<h1 className="h-disp">{title}</h1>
				)}
				{description && <p>{description}</p>}
				<p>{total} sản phẩm</p>
			</div>
			<div className="cat-row">
				<nav className="chips category-tabs" aria-label="Loại sản phẩm">
					{parent ? (
						<Link
							href={tabHref(parent.id)}
							className="chip"
							aria-current={parent.id === categoryId ? "page" : undefined}
						>
							Tất cả {parent.name}
						</Link>
					) : (
						<Link
							href={tabHref()}
							className="chip"
							aria-current={!categoryId ? "page" : undefined}
						>
							Tất cả
						</Link>
					)}
					{(parent ? parent.children : tree)
						.filter((c) => !("soon" in c && c.soon))
						.map((c) => (
							<Link
								href={tabHref(c.id)}
								key={c.id}
								className="chip"
								aria-current={c.id === categoryId ? "page" : undefined}
							>
								{c.name}
							</Link>
						))}
				</nav>
				{soonTabs.length > 0 && (
					<p className="soonline">
						Sắp ra mắt: {soonTabs.map((c) => c.name).join(", ")}
					</p>
				)}
			</div>
			{/* Laptops (owner 04/11, SHEIN): the filter column on the left of the list; phones keep the chips. */}
			<div className="list-body">
				<FilterSidebar
					key={JSON.stringify(filters)}
					filters={filters}
					facets={facets}
					colorImages={colorImages}
					categories={categories}
					specOptions={specOptions}
				/>
				<div className="list-main">
					<CatalogControls
						filters={filters}
						facets={facets}
						colorImages={colorImages}
						total={total}
						categories={categories}
						specOptions={specOptions}
					/>
					{/* Product names are h3: give them an h2 under the page's h1 so headings do not skip a level
					    (06/11 audit; the "Bộ lọc" h2 is hidden on phones). Under a campaign banner the title is that h2. */}
					{items.length > 0 && !head && (
						<h2 className="sr-only">Danh sách sản phẩm</h2>
					)}
					<div className="list-grid">
						{items.length ? (
							<CatalogGrid
								key={JSON.stringify(filters)}
								initial={{ items, next, total }}
								filters={filters}
							/>
						) : chosenSizes.length || chosenColors.length ? (
							<StateBlock
								icon="search"
								className="filter-empty"
								title={emptyTitle}
								text={
									otherColors.length > 0
										? `Size ${chosenSizes.join(", ")} đang có màu ${otherColors.map(colorLabel).join(", ")}. Bỏ bớt lọc để xem thêm mẫu.`
										: "Bỏ bớt lọc để xem thêm mẫu."
								}
							>
								{chosenColors.length > 0 && chosenSizes.length > 0 && (
									<Link className="btn btn-line" href={without("color")}>
										Bỏ lọc màu
									</Link>
								)}
								{/* 07/11 audit G2-08: the button names only the filters that are on. */}
								<Link
									className="btn btn-line"
									href={without("variantSize", "color")}
								>
									{chosenColors.length > 0 && chosenSizes.length > 0
										? "Bỏ lọc size và màu"
										: chosenSizes.length > 0
											? "Bỏ lọc size"
											: "Bỏ lọc màu"}
								</Link>
								<a
									className="btn btn-dark"
									href={support.zalo}
									target="_blank"
									rel="noopener noreferrer"
								>
									<Icon name="chat" /> Nhờ ELIMAZ tư vấn size
								</a>
							</StateBlock>
						) : (
							<StateBlock
								icon="search"
								title="Chưa tìm thấy sản phẩm"
								// 07/11 audit G2-08: no keyword was typed on a filtered list, so no "từ khóa" advice there.
								text={
									query
										? "Thử từ khóa ngắn hơn hoặc khám phá theo loại sản phẩm."
										: "Bỏ bớt lọc hoặc khám phá theo loại sản phẩm."
								}
							>
								<Link className="btn btn-line" href="/san-pham">
									Xem tất cả sản phẩm
								</Link>
								{/* Owner 05/11: a search with nothing found asks what the shopper wanted (topic "Sản phẩm"). */}
								{query !== undefined && (
									<p className="state-fbk">
										Chưa có mẫu bạn tìm?{" "}
										<Link href="/gop-y?chu-de=product">
											Góp ý để ELIMAZ nhập về
										</Link>
									</p>
								)}
							</StateBlock>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
