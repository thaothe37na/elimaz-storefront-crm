import { lowerVi } from "../text";
/**
 * Homepage shelves driven by Nhanh product labels (owner brief: Must have = best quality and price, Must try = the
 * new collection). Staff put a label on a product in Nhanh; the website only reads it.
 */
export const shelves = [
	{
		slug: "gia-tot-moi-ngay",
		title: "Giá tốt mỗi ngày",
		label: "must have",
		empty: "ELIMAZ đang chọn những mẫu giá tốt nhất. Bạn quay lại sau nhé.",
	},
	{
		slug: "mau-moi-nen-thu",
		title: "Mẫu mới nên thử",
		label: "must try",
		empty: "Mẫu mới đang được cập nhật.",
	},
] as const;
export type Shelf = (typeof shelves)[number];

const fold = (s: string) => lowerVi(s).replace(/[\s_-]+/g, " ");

/**
 * Products carrying the shelf's label, in catalogue order. "Mẫu mới nên thử" falls back to the newest products
 * until staff label any; "Giá tốt mỗi ngày" stays empty (and hidden on the homepage) instead of guessing.
 */
export function shelfProducts<T extends { labels?: string[] }>(
	shelf: Shelf,
	items: T[],
) {
	const tagged = items.filter((p) =>
		p.labels?.some((l) => fold(l).trim() === shelf.label),
	);
	if (tagged.length || shelf.slug !== "mau-moi-nen-thu") return tagged;
	return items;
}
