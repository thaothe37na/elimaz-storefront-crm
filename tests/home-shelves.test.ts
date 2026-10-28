import { describe, expect, it } from "vitest";
import { rankForYou } from "../src/features/catalog/for-you";
import { shelfProducts, shelves } from "../src/features/catalog/shelves";
import { labelsOf } from "../src/server/catalog/nhanh-projection";
import { splitProducts } from "../src/server/nhanh/sync";

const [mustHave, mustTry] = shelves;
const p = (slug: string, categoryId = "c1", labels?: string[]) => ({
	slug,
	categoryId,
	...(labels ? { labels } : {}),
});

describe("homepage shelves from Nhanh labels", () => {
	it("reads tagIds sent as an array or as a JSON string", () => {
		const rows = [
			{ id: 1, parentId: -2, name: "Sơ mi", tagIds: [7, 9] },
			{ id: 2, parentId: -2, name: "Quần", tagIds: "[9]" },
			{ id: 3, parentId: -2, name: "Váy", tagIds: "không hợp lệ" },
		];
		const { models } = splitProducts(rows, 1);
		// A full product/list scan describes the labels: unreadable or missing means none (the label was removed).
		expect(models.map((m) => m.tagIds)).toEqual([[7, 9], [9], []]);
		// A webhook may omit the field: then the stored labels are kept (null = unknown).
		expect(
			splitProducts([{ id: 4, parentId: -2, name: "Áo" }], 1, false).models[0]
				.tagIds,
		).toBeNull();
		// "12,15" and a broken "[12," never stop the sync.
		expect(
			splitProducts(
				[
					{ id: 5, parentId: -2, name: "Áo", tagIds: "12,15" },
					{ id: 6, parentId: -2, name: "Áo", tagIds: "[12," },
				],
				1,
			).models.map((m) => m.tagIds),
		).toEqual([[12, 15], []]);
	});
	it("names labels and drops ids of labels deleted in Nhanh", () => {
		const names = new Map([[7, "Must have"]]);
		expect(labelsOf([7, 99], names)).toEqual({ labels: ["Must have"] });
		expect(labelsOf(null, names)).toEqual({});
	});
	it("matches the label however staff spell it", () => {
		const items = [
			p("a", "c1", ["MUST HAVE"]),
			p("b", "c1", ["must-have"]),
			p("c", "c1", ["Must try"]),
			p("d"),
		];
		expect(shelfProducts(mustHave, items).map((x) => x.slug)).toEqual([
			"a",
			"b",
		]);
		expect(shelfProducts(mustTry, items).map((x) => x.slug)).toEqual(["c"]);
	});
	it("shows the newest for Mẫu mới nên thử until staff label any, never guesses Giá tốt", () => {
		const items = [p("new"), p("old")];
		expect(shelfProducts(mustTry, items).map((x) => x.slug)).toEqual([
			"new",
			"old",
		]);
		expect(shelfProducts(mustHave, items)).toEqual([]);
	});
});

describe("Có thể bạn thích", () => {
	const items = [p("s1", "shirts"), p("q1", "trousers"), p("s2", "shirts")];
	it("keeps the newest order for a new visitor", () => {
		expect(rankForYou(items, []).map((x) => x.slug)).toEqual([
			"s1",
			"q1",
			"s2",
		]);
	});
	it("puts the viewed category first and the viewed product after it", () => {
		expect(rankForYou(items, ["s1"]).map((x) => x.slug)).toEqual([
			"s2",
			"q1",
			"s1",
		]);
	});
});
