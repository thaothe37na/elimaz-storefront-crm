import { describe, expect, it } from "vitest";
import { countMatches, facetRows } from "../src/features/catalog/facets";
import { filterValues } from "../src/features/catalog/filters";
import { soldLabel } from "../src/features/catalog/sold";
import type { PublicProduct } from "../src/features/commerce/contracts";
import { unitsSold } from "../src/server/nhanh/mapping";

const order = (
	status: number,
	products: [number, number][],
	description = "",
) => ({
	info: { status, description },
	products: products.map(([id, quantity]) => ({ id, quantity })),
});

describe("units sold (Nhanh orders, last 30 days)", () => {
	it("adds every channel's units per SKU", () => {
		expect(
			unitsSold([
				order(54, [
					[2168, 2],
					[2169, 1],
				]),
				order(60, [[2168, 3]]),
			]),
		).toEqual({ 2168: 5, 2169: 1 });
	});
	it("skips cancelled, returned and stock-issue orders", () => {
		expect(
			unitsSold([
				order(63, [[1, 4]]),
				order(64, [[1, 4]]),
				order(58, [[1, 4]]),
				order(68, [[1, 4]]),
				order(72, [[1, 4]]),
				order(56, [[1, 1]]),
			]),
		).toEqual({ 1: 1 });
	});
	it("skips the website's own test orders and unreadable rows", () => {
		const note = "ĐƠN TEST TỪ WEBSITE – KHÔNG GIAO HÀNG.";
		expect(
			unitsSold(
				[
					order(54, [[7, 2]], note + " Sale vui lòng hủy"),
					order(54, [[7, 1]]),
					{ junk: 1 },
				],
				note,
			),
		).toEqual({ 7: 1 });
	});
});

describe("“Đã bán …” label", () => {
	it("shows nothing under 100 and rounds down by 50", () => {
		expect(soldLabel(undefined)).toBeUndefined();
		expect(soldLabel(99)).toBeUndefined();
		expect(soldLabel(100)).toBe("Đã bán 100+ trong 30 ngày");
		expect(soldLabel(251)).toBe("Đã bán 250+ trong 30 ngày");
		expect(soldLabel(580)).toBe("Đã bán 550+ trong 30 ngày");
	});
});

const product = (
	id: string,
	variants: [string, string, number][],
): PublicProduct => ({
	id,
	slug: id,
	name: id,
	categoryId: "c",
	mediaStatus: "AVAILABLE",
	galleryByColor: {},
	variants: variants.map(([color, size, available], i) => ({
		id: `${id}-${i}`,
		color,
		size,
		unitPrice: 100000,
		available,
	})),
});

describe("Size / Màu quick-filter counts", () => {
	const rows = facetRows([
		product("a", [
			["ĐEN", "M", 3],
			["TRẮNG", "L", 0],
		]),
		product("b", [
			["TRẮNG", "M", 1],
			["ĐEN", "XL", 2],
		]),
		product("c", [["TÍM", "S", 5]]),
	]);
	it("counts only what is in stock", () => {
		expect(countMatches(rows, ["L"], [])).toBe(0);
		expect(countMatches(rows, ["M"], [])).toBe(2);
	});
	it("needs one variant in a chosen colour and a chosen size", () => {
		expect(countMatches(rows, ["M"], ["ĐEN"])).toBe(1);
		expect(countMatches(rows, ["XL"], ["TRẮNG"])).toBe(0);
		expect(countMatches(rows, ["M", "XL"], ["ĐEN"])).toBe(2);
		expect(countMatches(rows, [], ["TÍM", "TRẮNG"])).toBe(2);
	});
	it("reads several values from the URL", () => {
		expect(filterValues("M, L,")).toEqual(["M", "L"]);
		expect(filterValues(undefined)).toEqual([]);
	});
});
