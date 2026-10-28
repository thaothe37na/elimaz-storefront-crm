import { slugify } from "../text";
import { productStyles } from "./styles";

/**
 * Product specifications ("thông số": Chất liệu, Kiểu cổ, Form dáng…) as staff enter them as attributes in Nhanh.
 * Nothing here names an attribute: any attribute staff add shows up and can be filtered on. Keys are URL-safe
 * slugs of the names and values, so links stay readable ("?tt.chat-lieu=linen") and survive accents.
 */
export type ProductSpec = {
	/** Slug of the attribute name, e.g. "chat-lieu". */
	key: string;
	/** Attribute name exactly as staff typed it in Nhanh. */
	name: string;
	/** Values in Nhanh's order, e.g. ["Linen"]; several when the SKUs differ. */
	values: string[];
};
export const specKey = (name: string) => slugify(name, 60) || "thuoc-tinh";
export const specValueKey = (value: string) => slugify(value, 80) || "khac";

export const NAME_STYLE_KEY = specKey("Kiểu dáng");
/**
 * The specifications a product shows: its Nhanh attributes; until staff enter any, "Kiểu dáng" read from its name
 * ("Sơ mi dài tay cổ đức" → Dài tay, Cổ đức). Names, order and values are managed in Nhanh only (owner 28/10).
 */
export function shownSpecs(product: {
	name: string;
	specs?: ProductSpec[];
}): ProductSpec[] {
	if (product.specs?.length) return product.specs;
	const styles = productStyles(product.name);
	return styles.length
		? [{ key: NAME_STYLE_KEY, name: "Kiểu dáng", values: styles }]
		: [];
}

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
			if (!filterable(s.key)) continue;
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
