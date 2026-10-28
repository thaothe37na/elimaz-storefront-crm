import { slugify } from "../text";

/**
 * Product specifications ("thông số": Chất liệu, Kiểu cổ, Form dáng…) as staff enter them as attributes in Nhanh.
 * Nothing here names an attribute: any attribute staff add shows up and can be filtered on. Keys are URL-safe
 * slugs of the names and values, so links stay readable ("?tt.chat-lieu=linen") and survive accents.
 */
export type ProductSpec = {
	/** Slug of the attribute name, e.g. "chat-lieu". */
	key: string;
	/** Attribute name as staff typed it in Nhanh (or as renamed in the admin). */
	name: string;
	/** Values in Nhanh's order, e.g. ["Linen"]; several when the SKUs differ. */
	values: string[];
	/** Admin: not shown in "Thông tin sản phẩm" (may still be a filter). */
	hidden?: true;
	/** Admin: not offered as a catalogue filter. */
	noFilter?: true;
};
export const specKey = (name: string) => slugify(name, 60) || "thuoc-tinh";
export const specValueKey = (value: string) => slugify(value, 80) || "khac";

/** Selected filters: attribute key → value keys (any of them matches; every attribute must match). */
export type SpecFilter = Record<string, string[]>;
export function matchesSpecs(
	product: { specs?: ProductSpec[] },
	filter: SpecFilter,
) {
	return Object.entries(filter).every(([key, wanted]) => {
		if (!wanted.length) return true;
		const spec = product.specs?.find((s) => s.key === key);
		return !!spec?.values.some((v) => wanted.includes(specValueKey(v)));
	});
}

export type SpecOption = {
	key: string;
	name: string;
	values: { value: string; key: string; count: number }[];
};
/**
 * Filter choices for a set of products: attributes with at least two values among them (one value narrows
 * nothing), most common value first. Attributes keep the order they first appear in (Nhanh's order).
 */
export function specOptions(
	products: { specs?: ProductSpec[] }[],
	filterable: (key: string) => boolean = () => true,
): SpecOption[] {
	const byKey = new Map<
		string,
		{ name: string; values: Map<string, { value: string; count: number }> }
	>();
	for (const p of products)
		for (const s of p.specs ?? []) {
			if (s.noFilter || !filterable(s.key)) continue;
			const entry = byKey.get(s.key) ?? { name: s.name, values: new Map() };
			byKey.set(s.key, entry);
			for (const value of new Set(s.values)) {
				const k = specValueKey(value);
				const v = entry.values.get(k) ?? { value, count: 0 };
				v.count++;
				entry.values.set(k, v);
			}
		}
	return [...byKey]
		.filter(([, e]) => e.values.size >= 2)
		.map(([key, e]) => ({
			key,
			name: e.name,
			values: [...e.values]
				.map(([k, v]) => ({ value: v.value, key: k, count: v.count }))
				.sort(
					(a, b) => b.count - a.count || a.value.localeCompare(b.value, "vi"),
				),
		}));
}
