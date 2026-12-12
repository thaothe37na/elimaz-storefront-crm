import { describe, expect, it } from "vitest";
import {
	applyPurchasedLines,
	parseCartState,
} from "../src/features/cart/model";
import { parseSkip, selectedLines } from "../src/features/cart/selection";

const lines = [
	{ variantId: "skirt-m", quantity: 1 },
	{ variantId: "shirt-s", quantity: 2 },
	{ variantId: "pants-l", quantity: 1 },
];

describe("cart selection (tick what to buy)", () => {
	it("reads only a list of variant ids and ignores anything else", () => {
		expect([...parseSkip('["shirt-s",3,null,"pants-l"]')]).toEqual([
			"shirt-s",
			"pants-l",
		]);
		expect(parseSkip("not json").size).toBe(0);
		expect(parseSkip('{"a":1}').size).toBe(0);
		expect(parseSkip(null).size).toBe(0);
		expect(parseSkip(JSON.stringify(["x".repeat(81)])).size).toBe(0);
	});
	it("orders the ticked lines that can be bought, in cart order", () => {
		expect(selectedLines(lines, new Set())).toEqual(lines);
		expect(selectedLines(lines, new Set(["shirt-s"]))).toEqual([
			lines[0],
			lines[2],
		]);
		// A sold-out line stays out even when ticked.
		expect(
			selectedLines(lines, new Set(["shirt-s"]), (id) => id === "pants-l"),
		).toEqual([lines[0]]);
		expect(
			selectedLines(lines, new Set(lines.map((l) => l.variantId))),
		).toEqual([]);
	});
	it("after an order of the ticked lines, the unticked ones stay in the cart", () => {
		const state = parseCartState(JSON.stringify({ version: 1, lines }));
		const bought = selectedLines(lines, new Set(["shirt-s"]));
		const after = applyPurchasedLines(state, "TEST-ORDER-pick", bought);
		expect(after.lines).toEqual([{ variantId: "shirt-s", quantity: 2 }]);
	});
});
