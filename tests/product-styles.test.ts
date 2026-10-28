import { describe, expect, it } from "vitest";
import { productStyles } from "../src/features/catalog/styles";
import { matchesSpecs, specOptions } from "../src/features/catalog/specs";
import {
	defaultSpecSettings,
	displaySpecs,
} from "../src/server/catalog/spec-settings";

describe("Kiểu dáng from the Nhanh product name (owner 28/10)", () => {
	it.each([
		["Sơ mi dài tay cổ đức", ["Dài tay", "Cổ đức"]],
		["Sơ mi dài dài tay cổ sen", ["Dài tay", "Cổ sen"]],
		["Sơ mi dài tay kẻ cổ đức", ["Dài tay", "Cổ đức"]],
		["Sơ mi dài tay cổ sen chấm bi", ["Dài tay", "Cổ sen"]],
		["Sơ mi dài tay vai bồng cô sen", ["Dài tay", "Vai bồng", "Cổ sen"]],
		["Chân váy chữ A xòe", ["Chữ A", "Xòe"]],
		["Chân váy dáng dài cạp cao 3 đĩa", ["Dáng dài", "Cạp cao"]],
		["Quần ống loe lưng cao", ["Cạp cao", "Ống loe"]],
		["Đầm cổ V sát nách", ["Sát nách", "Cổ V"]],
	])("%s → %j", (name, styles) => {
		expect(productStyles(name)).toEqual(styles);
	});

	it("finds nothing when the name says no style", () => {
		expect(productStyles("Set bộ")).toEqual([]);
		expect(productStyles("261003 set bộ")).toEqual([]);
		expect(productStyles("Bộ đồ ngủ lụa cao cấp")).toEqual([]);
	});

	it("matches whole words only, in any letter case and Unicode form", () => {
		expect(productStyles("Áo cổ vest")).toEqual(["Cổ vest"]);
		expect(productStyles("SƠ MI CỔ ĐỨC")).toEqual(["Cổ đức"]);
		expect(productStyles("Sơ mi cổ đức".normalize("NFD"))).toEqual(["Cổ đức"]);
		expect(productStyles("Áo tay dàiii")).toEqual([]);
		expect(productStyles("Váy xoèn")).toEqual([]);
	});
});

describe("Kiểu dáng filter (name fallback for products without Nhanh specifications)", () => {
	const products = [
		{ code: "A", name: "Sơ mi dài tay cổ đức" },
		{ code: "B", name: "Sơ mi dài tay cổ đức" },
		{ code: "C", name: "Sơ mi dài tay vai bồng cô sen" },
		{ code: "D", name: "Set bộ" },
	].map((p) => ({ ...p, specs: displaySpecs(p, defaultSpecSettings) }));
	it("offers each style once, most common first", () => {
		expect(specOptions(products)[0].values.map((v) => v.value)).toEqual([
			"Dài tay",
			"Cổ đức",
			"Cổ sen",
			"Vai bồng",
		]);
	});
	it("hides the filter when only one style exists", () => {
		const one = { name: "Sơ mi cổ đức" };
		expect(
			specOptions([
				{ ...one, specs: displaySpecs(one, defaultSpecSettings) },
				products[3],
			]),
		).toEqual([]);
	});
	it("keeps a product that has the chosen style among several", () => {
		const pick = (value: string) =>
			products
				.filter((p) => matchesSpecs(p, { "kieu-dang": [value] }))
				.map((p) => p.code);
		expect(pick("co-sen")).toEqual(["C"]);
		expect(pick("dai-tay")).toEqual(["A", "B", "C"]);
		expect(pick("co-duc")).toEqual(["A", "B"]);
		expect(products.filter((p) => matchesSpecs(p, {}))).toHaveLength(4);
		expect(products[3].specs).toEqual([]);
	});
});
