import { lowerVi } from "../text";

/**
 * Kiểu dáng read from the product name staff write in Nhanh ("Sơ mi dài tay cổ đức" → Dài tay, Cổ đức), owner 28/10:
 * Nhanh has no style field, and the names already say it. Shown on the product page and offered as a filter.
 * Order here is display order (sleeve, collar, then fit); add a phrase when a new style appears in the names.
 * Patterns (kẻ, chấm bi, trơn) are not styles and are left out.
 */
const terms: [label: string, phrases: string[]][] = [
	["Dài tay", ["dài tay", "tay dài"]],
	["Ngắn tay", ["ngắn tay", "tay ngắn", "cộc tay", "tay cộc"]],
	["Sát nách", ["sát nách"]],
	["Hai dây", ["hai dây"]],
	["Vai bồng", ["vai bồng", "tay bồng", "tay phồng"]],
	["Cổ đức", ["cổ đức"]],
	// "cô sen" is a typo staff have used for "cổ sen".
	["Cổ sen", ["cổ sen", "cô sen"]],
	["Cổ V", ["cổ v"]],
	["Cổ tròn", ["cổ tròn"]],
	["Cổ vest", ["cổ vest"]],
	["Cổ nơ", ["cổ nơ", "cổ thắt nơ"]],
	["Chữ A", ["chữ a"]],
	["Xòe", ["xòe", "xoè", "xoe"]],
	["Bút chì", ["bút chì"]],
	["Dáng suông", ["dáng suông", "suông"]],
	["Dáng ôm", ["dáng ôm", "ôm body"]],
	["Dáng dài", ["dáng dài"]],
	["Cạp cao", ["cạp cao", "lưng cao"]],
	["Ống loe", ["ống loe"]],
	["Ống đứng", ["ống đứng"]],
];
// Composed and decomposed Vietnamese both arrive from Nhanh; compare whole words only ("cổ v" ≠ "cổ vest").
const words = (s: string) =>
	` ${lowerVi(s)
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim()} `;
const phraseTerms = terms.map(
	([label, phrases]) => [label, phrases.map(words)] as const,
);

export function productStyles(name: string): string[] {
	const text = words(name);
	return phraseTerms
		.filter(([, phrases]) => phrases.some((p) => text.includes(p)))
		.map(([label]) => label);
}
