import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brandName } from "../src/features/catalog/brand";
import {
	measureOf,
	projectCatalog,
	weightOf,
} from "../src/server/catalog/nhanh-projection";
import { createCommerce } from "../src/server/commerce/service";

const variant = (id: number, color: string) => ({
	modelId: 1,
	variant: {
		sourceVariantId: id,
		sourceParentId: 1,
		code: `EA-${id}`,
		name: "Sơ mi",
		categoryId: 1,
		color,
		size: "M",
		unitPrice: 399000,
		available: 3,
		publication: "SELLABLE" as const,
		weightGrams: 200,
		images: ["https://pos.nvncdn.com/a.jpg"],
		sourceUpdatedAt: null,
		syncedAt: 1,
	},
});
const category = (id: number, name: string, order = 0, image = "") => ({
	id,
	name,
	parentId: null as number | null,
	order,
	image,
	content: "",
	status: 1,
});
const project = (categories: ReturnType<typeof category>[]) =>
	projectCatalog(
		{
			models: [
				{
					id: 1,
					name: "EA26.1 Sơ mi",
					code: "EA26.1",
					categoryId: 2,
					images: [],
				},
			],
			variants: [variant(11, "Đen")],
			categories,
			descriptions: new Map(),
		},
		{ brandNames: new Map(), sold: {} },
		{ requireImages: true },
	);

describe("catalogue display rules from Nhanh", () => {
	it("weight and package size show as staff entered them (owner 29/10)", () => {
		const v = (
			weightGrams: number | null,
			dimensions: {
				length: number;
				width: number;
				height: number;
			} | null = null,
		) => ({ variant: { weightGrams, dimensions } });
		expect(weightOf([v(300), v(300)])).toEqual({ weightGrams: [300] });
		expect(weightOf([v(350), v(300), v(null)])).toEqual({
			weightGrams: [300, 350],
		});
		expect(weightOf([v(null)])).toEqual({});
		const box = { length: 30, width: 25, height: 3 };
		expect(measureOf(box, [])).toEqual({ measureCm: box });
		// Not entered on the parent: a SKU's figures.
		expect(
			measureOf({ length: 0, width: 0, height: 0 }, [v(300, box)]),
		).toEqual({ measureCm: box });
		// Trousers (owner 17/11): length and width without height still show.
		expect(measureOf({ length: 88, width: 20, height: 0 }, [v(300)])).toEqual({
			measureCm: { length: 88, width: 20 },
		});
		expect(measureOf({ length: 0, width: 0, height: 0 }, [v(300)])).toEqual({});
	});
	it("one brand rule everywhere: Nhanh's brand, else the shop's label", () => {
		expect(brandName({ brand: "Vũ Gia" })).toBe("Vũ Gia");
		expect(brandName({})).toBe("ELIMAZ");
	});
	it("orders categories by Nhanh 'Thứ tự' (unset after, in id order) and keeps the category image", () => {
		const built = project([
			category(1, "Sơ mi nữ"),
			category(2, "Chân váy nữ", 2, "https://pos.nvncdn.com/c.jpg"),
			category(3, "Quần dài nữ", 1),
			category(4, "Đầm"),
		]);
		expect(built.categories).toEqual([
			{
				id: "nhanh-cat-2",
				name: "Chân váy nữ",
				image: "https://pos.nvncdn.com/c.jpg",
			},
		]);
		expect(built.upcoming.map((c) => c.name)).toEqual([
			"Quần dài nữ",
			"Sơ mi nữ",
			"Đầm",
		]);
	});
	it("a Nhanh parent category (Áo nữ) is listed once a sub-category has products; a missing parent is ignored", () => {
		const child = (id: number, name: string, parentId: number, order = 0) => ({
			...category(id, name, order),
			parentId,
		});
		const built = project([
			category(10, "Váy", 2),
			child(2, "Chân váy nữ", 10),
			child(3, "Đầm công sở nữ", 10),
			category(11, "Áo nữ", 1),
			child(1, "Sơ mi nữ", 11),
			child(4, "Set bộ", 99),
		]);
		// The model is in Chân váy nữ (2): Váy (its parent) and Chân váy nữ are listed, Áo nữ is upcoming.
		expect(built.categories).toEqual([
			{ id: "nhanh-cat-10", name: "Váy" },
			{ id: "nhanh-cat-2", name: "Chân váy nữ", parentId: "nhanh-cat-10" },
		]);
		expect(built.upcoming).toEqual([
			{ id: "nhanh-cat-11", name: "Áo nữ" },
			{ id: "nhanh-cat-1", name: "Sơ mi nữ", parentId: "nhanh-cat-11" },
			{ id: "nhanh-cat-3", name: "Đầm công sở nữ", parentId: "nhanh-cat-10" },
			{ id: "nhanh-cat-4", name: "Set bộ" },
		]);
	});
	it("gives every listed product its category name, so the size chart follows the category everywhere", async () => {
		const api = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir: await mkdtemp(join(tmpdir(), "elimaz-display-")),
		});
		const items = api.catalog({ size: 100 }).items;
		expect(items.every((p) => p.categoryName)).toBe(true);
		expect(
			items.find((p) => p.slug === "so-mi-co-duc-dai-tay")?.categoryName,
		).toBe("Sơ mi nữ");
	});
});
