import { departmentOf } from "../../features/catalog/departments";

/**
 * Catalog search the way shoppers type (owner brief: search-first): accents optional, word order free, colours and
 * in-stock sizes count, department words ("áo sơ mi", "quần âu") match their products, and words that describe the
 * whole shop ("công sở", "đi dạy", "nữ") never narrow the result.
 */
export const fold = (s: string) =>
	s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
const words = (s: string) =>
	fold(s)
		.split(/[^a-z0-9.]+/)
		.filter(Boolean);
// Phrases true of every ELIMAZ product; removed before matching.
const shopWide =
	/\b(cong so|van phong|di lam|di day|giao vien|nu|dep|moi|mau|size)\b/g;
const SIZES = new Set(["xs", "s", "m", "l", "xl", "xxl", "2xl", "3xl"]);

type Searchable = {
	name: string;
	code?: string;
	variants: { color: string; size: string; available: number }[];
};

export function searchMatcher(query: string) {
	const q = fold(query).trim();
	const tokens = words(q.replace(shopWide, " "));
	const sizes = tokens.filter((t) => SIZES.has(t));
	const terms = tokens.filter((t) => !SIZES.has(t));
	return (product: Searchable, categoryName = "") => {
		// Product codes and exact name fragments keep working as before.
		if (q && fold(`${product.name} ${product.code ?? ""}`).includes(q))
			return true;
		if (
			sizes.length &&
			!product.variants.some(
				(v) => v.available > 0 && sizes.includes(fold(v.size)),
			)
		)
			return false;
		const department = departmentOf(categoryName);
		const haystack = words(
			[
				product.name,
				product.code ?? "",
				categoryName,
				department?.label ?? "",
				department?.aliases ?? "",
				...product.variants.map((v) => v.color),
			].join(" "),
		);
		return terms.every((t) => haystack.some((w) => w.startsWith(t)));
	};
}
