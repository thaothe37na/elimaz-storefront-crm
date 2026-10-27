import { expect, it } from "vitest";
import { percentOff, variantSale } from "../src/features/promotions/client";

it("prefers the server campaign sale to a different client flash price", () => {
	expect(
		variantSale(
			{
				flags: { flash: true, voucher: false, loyalty: false },
				now: "",
				programs: [
					{
						id: "flash",
						name: "Flash",
						startsAt: "2026-01-01T00:00:00Z",
						endsAt: "2027-01-01T00:00:00Z",
						prices: { v: 70 },
					},
				],
			},
			{
				id: "v",
				unitPrice: 100,
				saleUnitPrice: 80,
				saleEndsAt: "2027-01-01T00:00:00Z",
			},
			Date.parse("2026-10-26T00:00:00Z"),
		)?.price,
	).toBe(80);
});
it("does not display an expired server price", () => {
	expect(
		variantSale(
			null,
			{
				id: "v",
				unitPrice: 100,
				saleUnitPrice: 80,
				saleEndsAt: "2026-01-01T00:00:00Z",
			},
			Date.parse("2026-10-26T00:00:00Z"),
		),
	).toBeUndefined();
});

it("displays the rounded effective discount rather than the campaign nominal percentage", () => {
	const variant = { id: "v", unitPrice: 499000, saleUnitPrice: 399200 };
	const sale = variantSale(null, variant)!;
	expect(percentOff(variant.unitPrice, sale.price)).toBe(20);
	expect(percentOff(499000, 449000)).toBe(10);
});
