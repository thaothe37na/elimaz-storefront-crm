import type { ProductSpec } from "../../features/catalog/specs";
import type { SpecSettings } from "./spec-settings";

type Listed = {
	id: string;
	slug: string;
	name: string;
	code?: string;
	categoryId: string;
	/** Specifications exactly as Nhanh has them (before the admin settings). */
	specs?: ProductSpec[];
};
/**
 * What the admin "Thuộc tính sản phẩm" screen shows: every attribute staff have entered in Nhanh (with its values
 * and how many products carry it), the saved display settings, and the products on sale that have none yet.
 */
export function specOverview(
	products: Listed[],
	categories: { id: string; name: string }[],
	settings: SpecSettings,
) {
	const attributes = new Map<
		string,
		{ key: string; name: string; products: number; values: Map<string, number> }
	>();
	for (const p of products)
		for (const s of p.specs ?? []) {
			const a = attributes.get(s.key) ?? {
				key: s.key,
				name: s.name,
				products: 0,
				values: new Map<string, number>(),
			};
			attributes.set(s.key, a);
			a.products++;
			for (const v of s.values) a.values.set(v, (a.values.get(v) ?? 0) + 1);
		}
	const categoryName = new Map(categories.map((c) => [c.id, c.name]));
	const missing = products.filter((p) => !p.specs?.length);
	return {
		revision: settings.revision,
		nameStyles: settings.nameStyles,
		settings: settings.specs,
		attributes: [...attributes.values()].map((a) => ({
			key: a.key,
			name: a.name,
			products: a.products,
			values: [...a.values]
				.map(([value, count]) => ({ value, count }))
				.sort(
					(x, y) => y.count - x.count || x.value.localeCompare(y.value, "vi"),
				),
		})),
		onSale: products.length,
		missing: {
			total: missing.length,
			items: missing.slice(0, 300).map((p) => ({
				id: p.id,
				slug: p.slug,
				name: p.name,
				...(p.code ? { code: p.code } : {}),
				category: categoryName.get(p.categoryId) ?? "",
			})),
		},
	};
}
