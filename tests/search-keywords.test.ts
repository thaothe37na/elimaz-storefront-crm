import { describe, expect, it } from "vitest";
import { searchKeywords } from "../src/features/catalog/search-keywords";

describe("search suggestions follow the shop's data", () => {
	it("best-seller names first, then categories; no codes, digits or repeats", () => {
		expect(
			searchKeywords(
				[
					{ name: "Sơ mi dài tay cổ đức" },
					{ name: "251122 set bộ" },
					{ name: "sơ mi dài tay cổ đức" },
					{ name: "Chân váy bút chì dáng dài" },
				],
				["Áo nữ", "Sơ mi nữ", "Chân váy nữ"],
				4,
			),
		).toEqual([
			"Sơ mi dài tay cổ đức",
			"Chân váy bút chì dáng dài",
			"Áo nữ",
			"Sơ mi nữ",
		]);
	});
	it("at most two per category before the rest, so one category cannot fill the list", () => {
		const shirt = (n: string) => ({ name: "Sơ mi " + n, categoryId: "shirts" });
		expect(
			searchKeywords(
				[
					shirt("cổ đức"),
					shirt("cổ sen"),
					shirt("nhún vai"),
					{ name: "Quần suông", categoryId: "pants" },
				],
				[],
				3,
			),
		).toEqual(["Sơ mi cổ đức", "Sơ mi cổ sen", "Quần suông"]);
	});
	it("long names are skipped; nothing sold yet falls back to the categories", () => {
		expect(
			searchKeywords(
				[{ name: "Áo sơ mi nữ dài tay cổ đức tơ gấm Nhật cao cấp" }],
				["Quần nữ"],
			),
		).toEqual(["Quần nữ"]);
	});
});
