import { expect, it } from "vitest";
import {
	reduceCartLine,
	removeCartLineChecked,
	replaceCartLine,
} from "../src/features/cart/model";

it("replaces only the expected line and merges an existing target SKU", () => {
	const lines = [
		{ variantId: "navy", quantity: 2 },
		{ variantId: "black", quantity: 1 },
		{ variantId: "shirt", quantity: 1 },
	];
	expect(
		replaceCartLine(lines, lines[0], { variantId: "black", quantity: 2 }, 5),
	).toEqual([
		{ variantId: "black", quantity: 3 },
		{ variantId: "shirt", quantity: 1 },
	]);
	expect(lines[0].variantId).toBe("navy");
	expect(
		replaceCartLine(lines, lines[0], { variantId: "navy", quantity: 1 }, 5)[0]
			.quantity,
	).toBe(1);
});
it("rejects stale edit/removal and stock/quantity violations without changing any line", () => {
	const lines = [
		{ variantId: "navy", quantity: 3 },
		{ variantId: "black", quantity: 2 },
	];
	expect(() =>
		replaceCartLine(
			lines,
			{ variantId: "navy", quantity: 2 },
			{ variantId: "black", quantity: 2 },
			8,
		),
	).toThrow(/CART_CHANGED/);
	expect(() =>
		removeCartLineChecked(lines, { variantId: "navy", quantity: 2 }),
	).toThrow(/CART_CHANGED/);
	expect(() =>
		replaceCartLine(lines, lines[0], { variantId: "black", quantity: 3 }, 4),
	).toThrow(/INSUFFICIENT_AVAILABLE/);
	expect(() =>
		replaceCartLine(lines, lines[0], { variantId: "black", quantity: 20 }, 50),
	).toThrow();
	expect(removeCartLineChecked(lines, lines[1])).toEqual([lines[0]]);
	expect(lines).toHaveLength(2);
});

it("draft reduction does not invent source availability and still rejects a stale line", () => {
	const lines = [{ variantId: "navy", quantity: 4 }];
	expect(reduceCartLine(lines, lines[0])).toEqual([
		{ variantId: "navy", quantity: 3 },
	]);
	expect(() =>
		reduceCartLine(lines, { variantId: "navy", quantity: 3 }),
	).toThrow(/CART_CHANGED/);
});
it("purchase cleanup records its receipt with the new cart and cannot subtract twice", async () => {
	const { parseCartState, applyPurchasedLines } = await import(
		"../src/features/cart/model"
	);
	const original = parseCartState(
		JSON.stringify({
			version: 1,
			lines: [
				{ variantId: "navy", quantity: 3 },
				{ variantId: "shirt", quantity: 1 },
			],
		}),
	);
	const once = applyPurchasedLines(original, "TEST-ORDER-once", [
		{ variantId: "navy", quantity: 1 },
	]);
	expect(once.lines).toEqual([
		{ variantId: "navy", quantity: 2 },
		{ variantId: "shirt", quantity: 1 },
	]);
	const added = {
		...once,
		lines: [
			{ variantId: "navy", quantity: 3 },
			{ variantId: "shirt", quantity: 1 },
		],
	};
	expect(
		applyPurchasedLines(added, "TEST-ORDER-once", [
			{ variantId: "navy", quantity: 1 },
		]),
	).toEqual(added);
	expect(() => parseCartState("{corrupt")).toThrow();
});

it("lets writers replace an unreadable saved cart instead of failing every add", async () => {
	const { writableCartState } = await import("../src/features/cart/model");
	for (const raw of [
		"{corrupt",
		'{"version":1,"lines":[{"variantId":"a","quantity":99}]}',
		"[]",
	])
		expect(writableCartState(raw)).toEqual({
			version: 1,
			lines: [],
			appliedOrders: [],
		});
	const good =
		'{"version":1,"lines":[{"variantId":"a","quantity":2}],"appliedOrders":["R1"]}';
	expect(writableCartState(good).lines).toEqual([
		{ variantId: "a", quantity: 2 },
	]);
});
