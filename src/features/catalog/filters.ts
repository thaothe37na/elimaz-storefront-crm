import { z } from "zod";
export const catalogFilterSchema = z
	.strictObject({
		q: z.string().trim().max(100).optional(),
		categoryId: z.string().max(80).optional(),
		cursor: z.string().max(2048).optional(),
		size: z.number().int().min(1).max(100).optional(),
		/** One colour, or several joined by "," (quick filter chips). */
		color: z.string().max(240).optional(),
		/** One size, or several joined by ",". */
		variantSize: z.string().max(60).optional(),
		minPrice: z.number().int().safe().nonnegative().optional(),
		maxPrice: z.number().int().safe().nonnegative().optional(),
		sort: z
			.enum([
				"default",
				"newest",
				"price-asc",
				"price-desc",
				"name-asc",
				"best-selling",
			])
			.optional(),
	})
	.refine(
		(x) =>
			x.minPrice === undefined ||
			x.maxPrice === undefined ||
			x.minPrice <= x.maxPrice,
	);
export type CatalogFilter = z.infer<typeof catalogFilterSchema>;
export function catalogFiltersFromSearch(
	search: URLSearchParams,
): CatalogFilter {
	const raw: Record<string, unknown> = {};
	for (const [key, value] of search) {
		if (
			![
				"q",
				"categoryId",
				"cursor",
				"size",
				"color",
				"variantSize",
				"minPrice",
				"maxPrice",
				"sort",
			].includes(key)
		)
			throw new Error("INVALID_FILTER");
		if (value !== "")
			raw[key] = ["size", "minPrice", "maxPrice"].includes(key)
				? Number(value)
				: value;
	}
	return catalogFilterSchema.parse(raw);
}
/** "M,L" → ["M", "L"]; empty or absent → []. */
export const filterValues = (value: string | undefined) =>
	(value ?? "")
		.split(",")
		.map((x) => x.trim())
		.filter(Boolean);
