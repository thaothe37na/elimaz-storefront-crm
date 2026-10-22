const order = ["XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL"];
/** Garment sizes in the customer-facing order S → XL; unknown labels keep source order at the end. */
export function sortSizes(sizes: Iterable<string>) {
	const rank = (size: string) => {
		const at = order.indexOf(size.trim().toUpperCase());
		return at < 0 ? order.length : at;
	};
	return [...new Set(sizes)].sort((a, b) => rank(a) - rank(b));
}
