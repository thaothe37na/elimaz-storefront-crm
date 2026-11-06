/**
 * Lists the website fills by itself from Nhanh and the admin (boss's brief, 29/10): no sub-categories, nobody files
 * products into them. "Sản phẩm mới" = models created in Nhanh lately, "Dành cho bạn" = best sellers of the last
 * 30 days, "Flash Sale" (owner 29/10, third in the menu) = models on a running time-limited sale that is not
 * clearance, "Siêu ưu đãi" = models in a running discount campaign ticked "Hàng cắt mã" (clearance) in the admin.
 * They are not Nhanh categories: a Nhanh product has one category, and filing a shirt under "Sản phẩm mới" would take
 * it out of "Sơ mi nữ".
 */
export const COLLECTIONS = [
	{ key: "moi", name: "Sản phẩm mới" },
	{ key: "danh-cho-ban", name: "Dành cho bạn" },
	{ key: "flash-sale", name: "Flash sale" }, // 07/11 audit: one spelling, as on the home strip and product pages
	{ key: "sieu-uu-dai", name: "Siêu ưu đãi" },
] as const;
export type CollectionKey = (typeof COLLECTIONS)[number]["key"];
export const COLLECTION_KEYS = COLLECTIONS.map((c) => c.key) as [
	CollectionKey,
	...CollectionKey[],
];
/** A list shown in the menus: only lists that have models right now. */
export type CollectionLink = { key: CollectionKey; name: string };
export const collectionHref = (key: CollectionKey) =>
	"/san-pham?collection=" + key;
export const collectionName = (key: string | undefined) =>
	COLLECTIONS.find((c) => c.key === key)?.name;

type Row = {
	id: string;
	listedAt?: string;
	soldRecently?: number;
	variants: { available: number; saleUnitPrice?: number }[];
};
export type CollectionRules = {
	/** "Sản phẩm mới": created in Nhanh within this many days (CATALOG_NEW_DAYS, default 7). */
	newDays: number;
	/** …but never fewer than this many newest models, so a quiet week still shows a full first row or two. */
	newMin: number;
	/** "Dành cho bạn": at most this many best sellers. */
	bestMax: number;
};
export function collectionRules(
	env: Record<string, string | undefined> = process.env,
): CollectionRules {
	const days = Number(env.CATALOG_NEW_DAYS);
	return {
		newDays: Number.isInteger(days) && days >= 1 && days <= 90 ? days : 7,
		newMin: 12,
		bestMax: 40,
	};
}
/** The models of one list, from the catalogue rows (already filtered by category, search…). */
export function collectionRows<T extends Row>(
	key: CollectionKey,
	rows: T[],
	context: { now: number; rules: CollectionRules; clearanceIds: Set<string> },
): T[] {
	const { now, rules } = context;
	const inStock = (p: T) => p.variants.some((v) => v.available > 0);
	if (key === "moi") {
		const dated = rows
			.filter((p) => p.listedAt)
			.sort((a, b) => Date.parse(b.listedAt!) - Date.parse(a.listedAt!));
		const since = now - rules.newDays * 86_400_000;
		const recent = dated.filter((p) => Date.parse(p.listedAt!) >= since);
		return recent.length >= rules.newMin
			? recent
			: dated.slice(0, rules.newMin);
	}
	if (key === "danh-cho-ban")
		return rows
			.filter((p) => (p.soldRecently ?? 0) > 0 && inStock(p))
			.sort((a, b) => (b.soldRecently ?? 0) - (a.soldRecently ?? 0))
			.slice(0, rules.bestMax);
	const onSale = (p: T) =>
		p.variants.some((v) => v.saleUnitPrice !== undefined);
	if (key === "flash-sale")
		return rows.filter((p) => onSale(p) && !context.clearanceIds.has(p.id));
	return rows.filter((p) => onSale(p) && context.clearanceIds.has(p.id));
}
