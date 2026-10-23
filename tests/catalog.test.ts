import { describe, expect, it } from "vitest";
import { createCommerce } from "../src/server/commerce/service";

const api = createCommerce({
	mode: "fixture",
	deployment: "staging",
	origin: "http://127.0.0.1:4175",
	dataDir: "/tmp/elimaz-catalog-test",
});
describe("catalog filtering at the source boundary", () => {
	it("requires color and size to belong to the same child SKU", () => {
		expect(
			api.catalog({ q: "chữ A", color: "Xanh than", variantSize: "M" }).items,
		).toEqual([]);
		expect(
			api
				.catalog({ q: "chữ A", color: "Đen", variantSize: "M" })
				.items.map((x) => x.id),
		).toEqual(["test-skirt"]);
	});
	it("filters and sorts by server price, includes accents and rejects invalid ranges", () => {
		// Default order is newest first (design "Mới nhất"); "default" keeps the editorial order.
		expect(api.catalog({ maxPrice: 400000 }).items.map((x) => x.id)).toEqual([
			"test-shirt-147",
			"test-shirt-brown",
			"test-shirt-collar",
			"test-shirt",
		]);
		expect(
			api.catalog({ maxPrice: 400000, sort: "default" }).items.map((x) => x.id),
		).toEqual([
			"test-shirt",
			"test-shirt-collar",
			"test-shirt-brown",
			"test-shirt-147",
		]);
		expect(api.catalog({ sort: "price-asc" }).items[0].id).toBe("test-shirt");
		expect(() => api.catalog({ minPrice: 500000, maxPrice: 1 })).toThrow(
			/INVALID_INPUT/,
		);
		expect(() => api.catalog({ q: "a".repeat(101) })).toThrow(/INVALID_INPUT/);
	});
	it("binds a pagination cursor to every filter and sort", () => {
		const next = api.catalog({ sort: "price-asc", size: 1 }).next!;
		expect(
			api.catalog({ sort: "price-asc", size: 1, cursor: next }).items[0].id,
		).not.toBe("test-shirt");
		expect(() =>
			api.catalog({ sort: "price-desc", size: 1, cursor: next }),
		).toThrow(/INVALID_INPUT/);
	});
});
it("searches observed model codes without exposing internal fixture IDs", () => {
	expect(api.catalog({ q: "ECV26.002" }).items.map((p) => p.id)).toEqual([
		"test-skirt",
	]);
	expect(api.catalog({ q: "ea26.150" }).items.map((p) => p.code)).toEqual([
		"EA26.150",
	]);
});
