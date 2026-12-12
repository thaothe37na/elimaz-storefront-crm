import { redirect } from "next/navigation";
import { Catalog } from "../../components/Catalog";
import {
	catalogSearch,
	hasLegacyParams,
	pageFiltersFromSearch,
} from "../../features/catalog/filters";
import { catalogPage } from "../../server/commerce/catalog-page";
import { readCommerce } from "../../server/commerce/read";
// Search results are not landing pages (Google's guidance): kept out of the index, their product links still followed.
export const metadata = {
	title: "Tìm kiếm",
	robots: { index: false, follow: true },
};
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
	const filters = pageFiltersFromSearch(query);
	if (hasLegacyParams(query)) {
		const search = catalogSearch(filters).toString();
		redirect("/tim-kiem" + (search ? "?" + search : ""));
	}
	// 20 a page fills whole rows of the 2-, 4- and 5-column grid (owner 28/10, SHEIN-style).
	filters.size ??= 20;
	const q = filters.q ?? "",
		api = readCommerce(),
		page = q
			? catalogPage(api, filters)
			: {
					items: [],
					total: 0,
					next: null,
					facets: [],
					specOptions: [],
					colorImages: {},
				};
	return (
		<Catalog
			title={q ? "Kết quả cho “" + q + "”" : "Tìm sản phẩm"}
			categories={api.categories()}
			query={q}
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
