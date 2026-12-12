/** Every garment size the shop sells, smallest first (sorting, search). */
export const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL"];
/** Garment sizes in the customer-facing order S → XL; unknown labels keep source order at the end. */
export function sortSizes(sizes: Iterable<string>) {
	const rank = (size: string) => {
		const at = SIZE_ORDER.indexOf(size.trim().toUpperCase());
		return at < 0 ? SIZE_ORDER.length : at;
	};
	return [...new Set(sizes)].sort((a, b) => rank(a) - rank(b));
}
