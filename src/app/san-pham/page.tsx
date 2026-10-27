import { Catalog } from "../../components/Catalog";
import { facetRows } from "../../features/catalog/facets";
import { catalogFiltersFromSearch } from "../../features/catalog/filters";
import {
	type AttributeKey,
	attributeLabels,
	attributeOptions,
	matchesAttributes,
} from "../../features/content/products";
import { readCommerce } from "../../server/commerce/read";
export const metadata = { title: "Sản phẩm" };
export const dynamic = "force-dynamic";
export default async function Page({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams,
		query = new URLSearchParams();
	for (const [k, v] of Object.entries(params))
		if (typeof v === "string") query.set(k, v);
	// Attribute filters (spec 22/Q02) come from website content, not the catalog API.
	const attributes: Partial<Record<AttributeKey, string>> = {};
	for (const key of Object.keys(attributeLabels) as AttributeKey[]) {
		const value = query.get(key);
		if (value) attributes[key] = value.slice(0, 60);
		query.delete(key);
	}
	const filters = catalogFiltersFromSearch(query);
	filters.size ??= 6;
	const api = readCommerce(),
		categories = api.categories();
	const attributeFiltered = Object.keys(attributes).length > 0;
	const page = attributeFiltered
		? (() => {
				const items = api
					.catalog({ ...filters, cursor: undefined, size: 100 })
					.items.filter((p) => matchesAttributes(p, attributes));
				return { items, next: null, total: items.length };
			})()
		: api.catalog(filters);
	// Facets and filter options count what this category/search/price shows, before the attribute filter.
	const scope = api.catalog({
		q: filters.q,
		categoryId: filters.categoryId,
		minPrice: filters.minPrice,
		maxPrice: filters.maxPrice,
		size: 100,
	}).items;
	return (
		<Catalog
			title={
				categories.find((c) => c.id === filters.categoryId)?.name ??
				(filters.sort === "newest" ? "Thiết kế mới" : "Khám phá sản phẩm")
			}
			categories={categories}
			categoryId={filters.categoryId}
			items={page.items}
			filters={filters}
			next={page.next}
			total={page.total}
			facets={facetRows(
				scope.filter(
					(p) => !attributeFiltered || matchesAttributes(p, attributes),
				),
			)}
			attributeOptions={attributeOptions(scope)}
			attributes={attributes}
		/>
	);
}
