import { lowerVi } from "../text";

/**
 * Search suggestions from what the shop sells now (owner 29/10: the fixed five words missed most products and
 * categories): the names of this month's best sellers, then the category names, so the hint in the search box and the
 * suggestion chips follow the shop's data. Names with codes or digits ("251122 set bộ") and repeats are left out.
 */
export function searchKeywords(
	bestSellers: { name: string; categoryId?: string }[],
	categoryNames: string[],
	max = 6,
) {
	const seen = new Set<string>();
	const out: string[] = [];
	const take = (raw: string) => {
		const name = raw.replace(/\s+/g, " ").trim();
		if (!name || /\d/.test(name) || name.split(" ").length > 6) return false;
		const key = lowerVi(name);
		if (seen.has(key)) return false;
		seen.add(key);
		out.push(name.charAt(0).toLocaleUpperCase("vi") + name.slice(1));
		return true;
	};
	// At most two per category first, so a shirt-heavy month still suggests skirts, trousers and sets.
	const perCategory = new Map<string, number>();
	for (const p of bestSellers) {
		if (out.length >= max) break;
		const n = perCategory.get(p.categoryId ?? "") ?? 0;
		if (n < 2 && take(p.name)) perCategory.set(p.categoryId ?? "", n + 1);
	}
	// Then categories without a best seller among the names (Set bộ, Đẹp ở nhà…), then more best sellers.
	for (const c of categoryNames) {
		if (out.length >= max) break;
		take(c);
	}
	for (const p of bestSellers) {
		if (out.length >= max) break;
		take(p.name);
	}
	return out;
}
