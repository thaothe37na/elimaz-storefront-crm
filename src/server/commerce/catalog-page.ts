import { facetRows } from "../../features/catalog/facets";
import {
	type CatalogFilter,
	specFilterOf,
} from "../../features/catalog/filters";
import { matchesSpecs, specOptions } from "../../features/catalog/specs";
import { catalogAll, type readCommerce } from "./read";

/**
 * What a product list page shows (/san-pham, /tim-kiem): one page of results through the paged catalogue query,
 * plus the filter choices counted over everything this category/search/price shows: attribute choices before any
 * attribute filter, colour/size chips after it, so every number on the chips matches what the filter returns.
 */
export function catalogPage(
	api: ReturnType<typeof readCommerce>,
	filters: CatalogFilter,
) {
	const page = api.catalog(filters);
	const scope = catalogAll(api, {
		q: filters.q,
		categoryId: filters.categoryId,
		collection: filters.collection,
		minPrice: filters.minPrice,
		maxPrice: filters.maxPrice,
	});
	const specs = specFilterOf(filters);
	return {
		...page,
		facets: facetRows(scope.filter((p) => matchesSpecs(p, specs))),
		specOptions: specOptions(scope),
	};
}
