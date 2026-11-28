import { z } from "zod";
import { COLLECTION_KEYS } from "./collections";
import type { SpecFilter } from "./specs";

/** URL parameter prefix of attribute filters: "?tt.chat-lieu=linen,tho-han". */
export const SPEC_PARAM = "tt.";
const slug = /^[a-z0-9-]{1,80}$/;
export const catalogFilterSchema = z
	.strictObject({
		q: z.string().trim().max(100).optional(),
		categoryId: z.string().max(80).optional(),
		/** A list the site fills by itself (features/catalog/collections.ts): moi, danh-cho-ban, flash-sale, sieu-uu-dai. */
		collection: z.enum(COLLECTION_KEYS).optional(),
		/** One discount campaign's models (its own page, /uu-dai/<slug>): the campaign id. */
		campaign: z.string().uuid().optional(),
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
		/** Attribute filters (features/catalog/specs.ts): attribute key → value keys joined by ",". */
		specs: z
			.record(
				z.string().regex(slug),
				z
					.string()
					.max(400)
					.refine((v) => v.split(",").every((x) => slug.test(x))),
			)
			.refine((r) => Object.keys(r).length <= 12)
			.optional(),
	})
	.refine(
		(x) =>
			x.minPrice === undefined ||
			x.maxPrice === undefined ||
			x.minPrice <= x.maxPrice,
	);
export type CatalogFilter = z.infer<typeof catalogFilterSchema>;
const plainKeys = [
	"q",
	"categoryId",
	"collection",
	"campaign",
	"cursor",
	"size",
	"color",
	"variantSize",
	"minPrice",
	"maxPrice",
	"sort",
] as const;
// Filter parameters from before attributes came from the shop data ("?form=Dài tay"): the page drops them (redirect).
const legacy = ["form", "material", "length"];
/** True when the query uses the old attribute parameters; pages redirect those to the current form. */
export const hasLegacyParams = (search: URLSearchParams) =>
	legacy.some((k) => search.has(k));
export function catalogFiltersFromSearch(
	search: URLSearchParams,
): CatalogFilter {
	const raw: Record<string, unknown> = {};
	const specs: Record<string, string> = {};
	for (const [key, value] of search) {
		if (value === "") continue;
		if (key.startsWith(SPEC_PARAM)) specs[key.slice(SPEC_PARAM.length)] = value;
		else if (legacy.includes(key)) continue;
		else if ((plainKeys as readonly string[]).includes(key))
			raw[key] = ["size", "minPrice", "maxPrice"].includes(key)
				? Number(value)
				: value;
		else throw new Error("INVALID_FILTER");
	}
	if (Object.keys(specs).length) raw.specs = specs;
	return catalogFilterSchema.parse(raw);
}
/**
 * Pages (list, search, campaign): the same filter, but forgiving. Links from ads and posts carry their own parameters
 * (fbclid, utm_*, gclid) and old or hand-edited links can carry a bad value; those used to show the error page (07/11
 * audit). Unknown keys are ignored and an invalid value is dropped on its own. The JSON API stays strict.
 */
export function pageFiltersFromSearch(search: URLSearchParams): CatalogFilter {
	const known = new URLSearchParams();
	for (const [key, value] of search)
		if (
			key.startsWith(SPEC_PARAM) ||
			legacy.includes(key) ||
			(plainKeys as readonly string[]).includes(key)
		)
			known.append(key, value);
	try {
		return catalogFiltersFromSearch(known);
	} catch {
		const kept = new URLSearchParams();
		for (const [key, value] of known) {
			const trial = new URLSearchParams(kept);
			trial.set(key, value);
			try {
				catalogFiltersFromSearch(trial);
				kept.set(key, value);
			} catch {
				/* this value is invalid: leave it out */
			}
		}
		return catalogFiltersFromSearch(kept);
	}
}
/** The URL query of a filter; catalogFiltersFromSearch reads it back unchanged. */
export function catalogSearch(filter: Partial<CatalogFilter>) {
	const query = new URLSearchParams();
	for (const key of plainKeys) {
		const v = filter[key];
		if (v !== undefined && v !== "") query.set(key, String(v));
	}
	for (const [key, value] of Object.entries(filter.specs ?? {}))
		if (value) query.set(SPEC_PARAM + key, value);
	return query;
}
/** "M,L" → ["M", "L"]; empty or absent → []. */
export const filterValues = (value: string | undefined) =>
	(value ?? "")
		.split(",")
		.map((x) => x.trim())
		.filter(Boolean);
/** The filter's attribute part as lists. */
export const specFilterOf = (filter: Pick<CatalogFilter, "specs">) =>
	Object.fromEntries(
		Object.entries(filter.specs ?? {}).map(([k, v]) => [k, filterValues(v)]),
	) as SpecFilter;
