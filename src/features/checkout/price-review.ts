export type PriceChange = {
	variantId: string;
	previousPrice: number;
	currentPrice: number;
	quantity: number;
};
// Compare read/quote snapshots for review only; never calculate or submit authoritative prices.
export function priceDifferences(
	previous: { variantId: string; unitPrice: number }[],
	current: { variantId: string; unitPrice: number; quantity: number }[],
): PriceChange[] {
	const before = new Map(
		previous.map((line) => [line.variantId, line.unitPrice]),
	);
	return current.flatMap((line) => {
		const price = before.get(line.variantId);
		return price !== undefined && price !== line.unitPrice
			? [
					{
						variantId: line.variantId,
						previousPrice: price,
						currentPrice: line.unitPrice,
						quantity: line.quantity,
					},
				]
			: [];
	});
}
