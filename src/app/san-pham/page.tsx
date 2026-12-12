import { redirect } from "next/navigation";
import { Catalog } from "../../components/Catalog";
import { collectionName } from "../../features/catalog/collections";
import {
	catalogSearch,
	hasLegacyParams,
	pageFiltersFromSearch,
} from "../../features/catalog/filters";
import { listingCanonical, listingMeta } from "../../features/seo/seo";
import { catalogPage } from "../../server/commerce/catalog-page";
import { catalogAll, readCommerce } from "../../server/commerce/read";
export const dynamic = "force-dynamic";
/**
 * Every category and list is a landing page for Google (owner 08/11): its own title and description ("Sơ mi nữ –
 * thời trang công sở", how many models, from what price), one canonical URL per category/list whatever filter, sort
 * or page is on, and a search (?q=) kept out of the index.
 */
export async function generateMetadata({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams,
		query = new URLSearchParams();
	for (const [k, v] of Object.entries(params))
		if (typeof v === "string") query.set(k, v);
	const filters = pageFiltersFromSearch(query);
	const noindex = filters.q ? { robots: { index: false, follow: true } } : {};
	try {
		const api = readCommerce(),
			categories = api.categories();
		// A category id that no longer exists (renamed or removed in the CRM) is not a page of its own.
		const category = categories.find((c) => c.id === filters.categoryId);
		const list = { collection: filters.collection, categoryId: category?.id };
		// The same models the page counts (photographed or not); the lowest list price, never a passing sale price.
		const scope = catalogAll(api, list);
		const prices = scope.flatMap((p) =>
			p.variants.map((v) => v.unitPrice).filter((n) => n > 0),
		);
		const meta = listingMeta({
			// The page heading's order: the list's name first, else the category's.
			name: collectionName(filters.collection) ?? category?.name,
			count: scope.length,
			lowestListPrice: prices.length ? Math.min(...prices) : undefined,
			kinds: categories.filter((c) => !c.parentId).map((c) => c.name),
		});
		return {
			title: { absolute: meta.title },
			description: meta.description,
			alternates: { canonical: listingCanonical(list) },
			...noindex,
		};
	} catch {
		return {
			title: "Sản phẩm",
			alternates: { canonical: listingCanonical(filters) },
			...noindex,
		};
	}
}
export default async function Page({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams,
		query = new URLSearchParams();
	for (const [k, v] of Object.entries(params))
		if (typeof v === "string") query.set(k, v);
	const filters = pageFiltersFromSearch(query);
	if (hasLegacyParams(query)) {
		const search = catalogSearch(filters).toString();
		redirect("/san-pham" + (search ? "?" + search : ""));
	}
	// 20 a page fills whole rows of the 2-, 4- and 5-column grid (owner 28/10, SHEIN-style).
	filters.size ??= 20;
	const api = readCommerce(),
		categories = api.categories(),
		page = catalogPage(api, filters);
	return (
		<Catalog
			title={
				collectionName(filters.collection) ??
				categories.find((c) => c.id === filters.categoryId)?.name ??
				(filters.sort === "newest" ? "Thiết kế mới" : "Khám phá sản phẩm")
			}
			categories={categories}
			upcoming={api.upcomingCategories()}
			categoryId={filters.categoryId}
			items={page.items}
			filters={filters}
			next={page.next}
			total={page.total}
			facets={page.facets}
			colorImages={page.colorImages}
			specOptions={page.specOptions}
		/>
	);
}
