import { Info } from "lucide-react";
import type { CatalogFilter } from "../features/catalog/filters";
import type { Category, PublicProduct } from "../features/commerce/contracts";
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
	colors = [],
	sizes = [],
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
	colors?: string[];
	sizes?: string[];
	description?: string;
	attributeOptions?: Partial<Record<AttributeKey, string[]>>;
	attributes?: Partial<Record<AttributeKey, string>>;
}) {
	const category = categories.find((c) => c.id === categoryId);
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
				colors={colors}
				sizes={sizes}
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
