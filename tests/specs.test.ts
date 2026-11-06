import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	catalogFiltersFromSearch,
	catalogSearch,
	hasLegacyParams,
	pageFiltersFromSearch,
	specFilterOf,
} from "../src/features/catalog/filters";
import {
	matchesSpecs,
	type ProductSpec,
	specKey,
	specOptions,
} from "../src/features/catalog/specs";
import { specsOf } from "../src/server/catalog/nhanh-projection";
import { createCommerce } from "../src/server/commerce/service";

const spec = (name: string, ...values: string[]): ProductSpec => ({
	key: specKey(name),
	name,
	values,
});

describe("specifications from Nhanh attributes", () => {
	it("takes the parent's attributes, else the SKUs', without colour and size, in Nhanh's order", () => {
		const parent = {
			attributes: [
				{ name: "Kiểu cổ", value: "Cổ đức", order: 4 },
				{ name: "Màu sắc", value: "BE", order: 1 },
				{ name: "Chất liệu", value: "Linen", order: 3 },
			],
		};
		expect(specsOf(parent, [])).toEqual([
			spec("Chất liệu", "Linen"),
			spec("Kiểu cổ", "Cổ đức"),
		]);
		const skus = [
			{
				attributes: [
					{ name: "Kích thước", value: "S" },
					{ name: "Chất liệu", value: "Linen" },
				],
			},
			{ attributes: [{ name: "Chất liệu", value: "Tơ Hàn" }] },
			{ attributes: [{ name: "chất liệu", value: "linen" }] },
		];
		expect(specsOf({ attributes: [] }, skus)).toEqual([
			spec("Chất liệu", "Linen", "Tơ Hàn"),
		]);
		expect(specsOf({}, [{ attributes: null }])).toEqual([]);
	});
	it("orders attributes by their 'Thứ tự' in Nhanh even though product/list sends 0", () => {
		const fromList = {
			attributes: [
				{ name: "Kiểu cổ", value: "Cổ đức", order: 0 },
				{ name: "Chất liệu", value: "Linen", order: 0 },
				{ name: "Họa tiết", value: "Trơn màu", order: 0 },
			],
		};
		expect(
			specsOf(fromList, [], { "chất liệu": 1, "kiểu cổ": 2 }).map(
				(s) => s.name,
			),
		).toEqual(["Chất liệu", "Kiểu cổ", "Họa tiết"]);
		expect(specsOf(fromList, []).map((s) => s.name)).toEqual([
			"Kiểu cổ",
			"Chất liệu",
			"Họa tiết",
		]);
	});
	it("matches every chosen attribute, any of its chosen values", () => {
		const p = {
			specs: [spec("Chất liệu", "Linen", "Tơ Hàn"), spec("Kiểu cổ", "Cổ đức")],
		};
		expect(matchesSpecs(p, {})).toBe(true);
		expect(matchesSpecs(p, { "chat-lieu": ["to-han", "kate"] })).toBe(true);
		expect(
			matchesSpecs(p, { "chat-lieu": ["linen"], "kieu-co": ["co-sen"] }),
		).toBe(false);
		expect(matchesSpecs({}, { "chat-lieu": ["linen"] })).toBe(false);
	});
	it("offers an attribute once it has two values, most common first", () => {
		const products = [
			{ specs: [spec("Chất liệu", "Linen"), spec("Kiểu cổ", "Cổ đức")] },
			{ specs: [spec("Chất liệu", "Linen"), spec("Kiểu cổ", "Cổ đức")] },
			{ specs: [spec("Chất liệu", "Tơ Hàn")] },
		];
		expect(specOptions(products)).toEqual([
			{
				key: "chat-lieu",
				name: "Chất liệu",
				values: [
					{ value: "Linen", key: "linen", count: 2 },
					{ value: "Tơ Hàn", key: "to-han", count: 1 },
				],
			},
		]);
	});
});

describe("attribute filters in the URL", () => {
	it("reads tt.* parameters and writes them back unchanged", () => {
		const search = new URLSearchParams(
			"categoryId=test-shirts&tt.chat-lieu=linen,to-han&tt.kieu-co=co-duc&sort=price-asc",
		);
		const f = catalogFiltersFromSearch(search);
		expect(f.specs).toEqual({
			"chat-lieu": "linen,to-han",
			"kieu-co": "co-duc",
		});
		expect(specFilterOf(f)).toEqual({
			"chat-lieu": ["linen", "to-han"],
			"kieu-co": ["co-duc"],
		});
		expect(catalogFiltersFromSearch(catalogSearch(f))).toEqual(f);
	});
	it("drops filter parameters from before attributes came from Nhanh", () => {
		const old = new URLSearchParams("form=Cổ sen&categoryId=test-shirts");
		expect(hasLegacyParams(old)).toBe(true);
		expect(catalogSearch(catalogFiltersFromSearch(old)).toString()).toBe(
			"categoryId=test-shirts",
		);
	});
	it("refuses keys and values that are not URL slugs", () => {
		for (const bad of ["tt.Chất=x", "tt.chat-lieu=Lin en", "unknown=1"])
			expect(() =>
				catalogFiltersFromSearch(new URLSearchParams(bad)),
			).toThrow();
	});
});

describe("catalogue query with attribute filters", () => {
	it("filters inside the paged query: the cursor carries on and a changed filter is refused", async () => {
		const api = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir: await mkdtemp(join(tmpdir(), "elimaz-specs-")),
		});
		const filter = { specs: { "kieu-co": "co-duc" }, size: 1 };
		const first = api.catalog(filter);
		expect(first.total).toBe(2);
		expect(first.items[0].specs?.find((s) => s.key === "kieu-co")).toBeTruthy();
		const second = api.catalog({ ...filter, cursor: first.next ?? undefined });
		expect(second.items).toHaveLength(1);
		expect(second.items[0].id).not.toBe(first.items[0].id);
		expect(() =>
			api.catalog({
				specs: { "kieu-co": "co-sen" },
				size: 1,
				cursor: first.next ?? undefined,
			}),
		).toThrow("INVALID_INPUT");
	});
});

describe("forgiving page filters (07/11 audit: ad links crashed the list)", () => {
	it("ignores tracking parameters and drops invalid values", () => {
		expect(
			pageFiltersFromSearch(
				new URLSearchParams(
					"categoryId=test-shirts&fbclid=IwAR0x&utm_source=fb&utm_medium=cpc&gclid=abc",
				),
			),
		).toEqual({ categoryId: "test-shirts" });
		expect(
			pageFiltersFromSearch(
				new URLSearchParams("sort=zzz&minPrice=abc&color=Đen&variantColor=x"),
			),
		).toEqual({ color: "Đen" });
		// A minimum above the maximum keeps the first and drops the other.
		expect(
			pageFiltersFromSearch(
				new URLSearchParams("minPrice=500000&maxPrice=100000"),
			),
		).toEqual({ minPrice: 500000 });
		// The API parser stays strict.
		expect(() =>
			catalogFiltersFromSearch(new URLSearchParams("fbclid=x")),
		).toThrow();
	});
});
