/**
 * Order "Có thể bạn thích": products from the categories of what this shopper viewed or saved come first (newest
 * first inside each group), the ones already seen are pushed back; a new visitor gets the newest products.
 */
export function rankForYou<T extends { slug: string; categoryId: string }>(
	items: T[],
	seen: string[],
) {
	const categories = new Set(
		seen.flatMap(
			(slug) => items.find((p) => p.slug === slug)?.categoryId ?? [],
		),
	);
	const score = (p: T) =>
		(categories.has(p.categoryId) ? 0 : 1) + (seen.includes(p.slug) ? 2 : 0);
	return items
		.map((p, i) => ({ p, i }))
		.sort((a, b) => score(a.p) - score(b.p) || a.i - b.i)
		.map((x) => x.p);
}
