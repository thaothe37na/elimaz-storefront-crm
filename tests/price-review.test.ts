import { expect, it } from "vitest";
import { priceDifferences } from "../src/features/checkout/price-review";

it("compares server snapshots for existing SKUs, at current quantities, without pricing a quote", () => {
	const before = [
		{ variantId: "a", unitPrice: 399000 },
		{ variantId: "b", unitPrice: 0 },
	];
	expect(
		priceDifferences(before, [
			{ variantId: "a", unitPrice: 499000, quantity: 2 },
			{ variantId: "b", unitPrice: 0, quantity: 1 },
			{ variantId: "new", unitPrice: 90000, quantity: 1 },
		]),
	).toEqual([
		{
			variantId: "a",
			previousPrice: 399000,
			currentPrice: 499000,
			quantity: 2,
		},
	]);
	expect(
		priceDifferences(before, [
			{ variantId: "a", unitPrice: 399000, quantity: 3 },
		]),
	).toEqual([]);
	expect(
		priceDifferences(before, [
			{ variantId: "a", unitPrice: 299000, quantity: 1 },
		])[0].currentPrice,
	).toBe(299000);
});
