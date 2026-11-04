import { redirect } from "next/navigation";
import { Catalog } from "../../components/Catalog";
import { collectionName } from "../../features/catalog/collections";
import {
	catalogFiltersFromSearch,
	catalogSearch,
	hasLegacyParams,
} from "../../features/catalog/filters";
import { catalogPage } from "../../server/commerce/catalog-page";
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
	const filters = catalogFiltersFromSearch(query);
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
