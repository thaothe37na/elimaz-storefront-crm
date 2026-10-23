import { describe, expect, it } from "vitest";
import { searchMatcher } from "../src/server/commerce/search";

const shirt = {
	name: "Sơ mi dài tay cổ đức",
	code: "EA26.145",
	variants: [
		{ color: "TRẮNG", size: "S", available: 5 },
		{ color: "TRẮNG", size: "M", available: 0 },
		{ color: "XANH", size: "L", available: 2 },
	],
};
const trousers = {
	name: "Quần suông khóa sườn",
	code: "EQ26.002",
	variants: [{ color: "ĐEN", size: "M", available: 3 }],
};
const skirt = {
	name: "Chân váy bút chì dáng dài",
	code: "ECV25.001",
	variants: [{ color: "ĐEN", size: "S", available: 1 }],
};
const find = (q: string) =>
	[
		[shirt, "Áo"],
		[trousers, "Quần"],
		[skirt, "Chân váy"],
	]
		.filter(([p, c]) => searchMatcher(q)(p as typeof shirt, c as string))
		.map(([p]) => (p as typeof shirt).code);

describe("search the way shoppers type", () => {
	it("understands colours, with or without accents", () => {
		expect(find("sơ mi trắng")).toEqual(["EA26.145"]);
		expect(find("so mi trang")).toEqual(["EA26.145"]);
		expect(find("quần đen")).toEqual(["EQ26.002"]);
		expect(find("chân váy đen")).toEqual(["ECV25.001"]);
		expect(find("sơ mi đen")).toEqual([]);
	});
	it("matches department words shoppers use", () => {
		expect(find("áo sơ mi")).toEqual(["EA26.145"]);
		expect(find("áo")).toEqual(["EA26.145"]);
		expect(find("quần âu")).toEqual(["EQ26.002"]);
		expect(find("váy")).toEqual(["ECV25.001"]);
	});
	it("ignores words true of the whole shop", () => {
		expect(find("sơ mi công sở")).toEqual(["EA26.145"]);
		expect(find("đi dạy")).toHaveLength(3);
		expect(find("sơ mi nữ mẫu mới")).toEqual(["EA26.145"]);
	});
	it("filters by sizes that are actually in stock", () => {
		expect(find("size L")).toEqual(["EA26.145"]);
		expect(find("sơ mi trắng size S")).toEqual(["EA26.145"]);
		expect(find("quần size S")).toEqual([]);
	});
	it("keeps codes and name fragments working", () => {
		expect(find("EA26.145")).toEqual(["EA26.145"]);
		expect(find("cổ đức")).toEqual(["EA26.145"]);
		expect(find("bút chì")).toEqual(["ECV25.001"]);
	});
});
