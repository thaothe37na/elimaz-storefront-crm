import { facetRows } from "../../features/catalog/facets";
import {
	type CatalogFilter,
	specFilterOf,
} from "../../features/catalog/filters";
import { matchesSpecs, specOptions } from "../../features/catalog/specs";
import { catalogAll, type readCommerce } from "./read";

/**
 * What a product list page shows (/san-pham, /tim-kiem, /uu-dai/<campaign>): one page of results through the paged catalogue query,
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
		campaign: filters.campaign,
		minPrice: filters.minPrice,
		maxPrice: filters.maxPrice,
	});
	const specs = specFilterOf(filters);
	// One photo per colour name (the first product that has it), for the colour thumbnails in the filters.
	const colorImages: Record<string, string> = {};
	for (const p of scope)
		for (const [color, photos] of Object.entries(p.galleryByColor))
			if (!colorImages[color] && photos[0]) colorImages[color] = photos[0].url;
	return {
		...page,
		colorImages,
		facets: facetRows(scope.filter((p) => matchesSpecs(p, specs))),
		specOptions: specOptions(scope),
	};
}
