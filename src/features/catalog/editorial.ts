import type { PublicProduct } from "../commerce/contracts";
/** Editorial order from the approved Home/Catalog prototype; unknown models keep source order after these. */
export const NEW_ARRIVALS = [
	"EA26.150",
	"EA26.149",
	"EA26.148",
	"ECV26.002",
	"EQ26.002",
	"BD2026",
];
export const CURATED = ["EA26.150", "ECV26.002", "EQ26.002", "EA26.149"];
export function editorialSort(items: PublicProduct[], order: string[]) {
	const rank = (p: PublicProduct) => {
		const at = order.indexOf(p.code ?? "");
		return at < 0 ? order.length : at;
	};
	return [...items].sort((a, b) => rank(a) - rank(b));
}
