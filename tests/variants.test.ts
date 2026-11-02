import { describe, expect, it } from "vitest";
import {
	addCartLine,
	parseCart,
	removeCartLine,
	setCartLine,
} from "../src/features/cart/model";
import {
	chooseColor,
	galleryFrames,
	resolveVariant,
} from "../src/features/catalog/variant-selection";

const variants = [
	{
		id: "navy-xl",
		color: "Xanh than",
		size: "XL",
		unitPrice: 499000,
		available: 3,
	},
	{
		id: "navy-l",
		color: "Xanh than",
		size: "L",
		unitPrice: 499000,
		available: 0,
	},
	{ id: "black-m", color: "Đen", size: "M", unitPrice: 499000, available: 2 },
];
describe("variant and guest cart rules", () => {
	it("clears incompatible size when color changes, never substitutes another SKU", () => {
		expect(chooseColor(variants, "Đen", "XL")).toEqual({
			color: "Đen",
			size: "",
		});
		expect(resolveVariant(variants, "Đen", "XL")).toBeUndefined();
		expect(resolveVariant(variants, "Xanh than", "L")?.available).toBe(0);
	});
	it("stores only validated SKU quantities, merges duplicates and rejects corrupted/untrusted storage", () => {
		const cart = addCartLine([], { variantId: "navy-xl", quantity: 1 });
		expect(addCartLine(cart, { variantId: "navy-xl", quantity: 2 })).toEqual([
			{ variantId: "navy-xl", quantity: 3 },
		]);
		expect(parseCart("{broken")).toEqual([]);
		expect(
			parseCart(
				JSON.stringify({
					version: 1,
					lines: [
						{
							variantId: "navy-xl",
							quantity: 1,
							price: 1,
							recipient: "secret",
						},
					],
				}),
			),
		).toEqual([]);
		expect(() =>
			addCartLine(cart, { variantId: "navy-xl", quantity: 20 }),
		).toThrow();
		expect(removeCartLine(cart, "navy-xl")).toEqual([]);
	});
});

it("preserves distinct source frames and color ownership, removes only identical URLs within a color", () => {
	const frames = galleryFrames({
		Hồng: [
			{ url: "/pink-front.jpg", alt: "Mặt trước" },
			{ url: "/pink-back.jpg", alt: "Mặt sau" },
			{ url: "/pink-front.jpg", alt: "Ảnh trùng" },
		],
		Đen: [{ url: "/black.jpg", alt: "Màu đen" }],
	});
	expect(frames.map((f) => [f.color, f.image.url])).toEqual([
		["Hồng", "/pink-front.jpg"],
		["Hồng", "/pink-back.jpg"],
		["Đen", "/black.jpg"],
	]);
	expect(galleryFrames({ Hồng: [] })).toEqual([]);
});

it("buy now sets the line to the chosen quantity instead of adding to it", () => {
	const cart = [
		{ variantId: "pink-m", quantity: 1 },
		{ variantId: "navy-xl", quantity: 3 },
	];
	expect(setCartLine(cart, { variantId: "navy-xl", quantity: 1 })).toEqual([
		{ variantId: "pink-m", quantity: 1 },
		{ variantId: "navy-xl", quantity: 1 },
	]);
	expect(setCartLine(cart, { variantId: "grey-s", quantity: 2 })).toEqual([
		...cart,
		{ variantId: "grey-s", quantity: 2 },
	]);
});
