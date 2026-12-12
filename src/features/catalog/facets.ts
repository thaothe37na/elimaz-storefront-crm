import type { PublicProduct } from "../commerce/contracts";

/**
 * Per product: its in-stock colour/size pairs ("ĐEN|M"). The quick filters count from these, so every number shown
 * ("M · 64", "Xem 64 sản phẩm") matches what the server filter returns, before the shopper applies it.
 */
export type FacetRow = string[];
export function facetRows(items: PublicProduct[]): FacetRow[] {
	return items.map((p) => [
		...new Set(
			p.variants
				.filter((v) => v.available > 0)
				.map((v) => v.color + "|" + v.size),
		),
	]);
}
/** Like the server: one in-stock variant in any chosen colour and any chosen size. */
export function matches(row: FacetRow, sizes: string[], colors: string[]) {
	return row.some((pair) => {
		const [color, size] = pair.split("|");
		return (
			(!sizes.length || sizes.includes(size)) &&
			(!colors.length || colors.includes(color))
		);
	});
}
export const countMatches = (
	rows: FacetRow[],
	sizes: string[],
	colors: string[],
) => rows.filter((r) => matches(r, sizes, colors)).length;
