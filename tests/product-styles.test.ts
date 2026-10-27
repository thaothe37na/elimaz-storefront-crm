import { describe, expect, it } from "vitest";
import { productStyles } from "../src/features/catalog/styles";
import {
	attributeOptions,
	attributeValues,
	matchesAttributes,
} from "../src/features/content/products";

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

describe("Kiểu dáng filter", () => {
	const products = [
		{ code: "A", name: "Sơ mi dài tay cổ đức" },
		{ code: "B", name: "Sơ mi dài tay cổ đức" },
		{ code: "C", name: "Sơ mi dài tay vai bồng cô sen" },
		{ code: "D", name: "Set bộ" },
	];
	it("offers each style once, most common first", () => {
		expect(attributeOptions(products).form).toEqual([
			"Dài tay",
			"Cổ đức",
			"Cổ sen",
			"Vai bồng",
		]);
	});
	it("hides the filter when only one style exists", () => {
		expect(
			attributeOptions([{ name: "Sơ mi cổ đức" }, { name: "Set bộ" }]).form,
		).toBeUndefined();
	});
	it("keeps a product that has the chosen style among several", () => {
		const pick = (form: string) =>
			products.filter((p) => matchesAttributes(p, { form })).map((p) => p.code);
		expect(pick("Cổ sen")).toEqual(["C"]);
		expect(pick("Dài tay")).toEqual(["A", "B", "C"]);
		expect(pick("Cổ đức")).toEqual(["A", "B"]);
		expect(products.filter((p) => matchesAttributes(p, {}))).toHaveLength(4);
		expect(attributeValues(products[3], "form")).toEqual([]);
	});
});
