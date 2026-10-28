import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brandName } from "../src/features/catalog/brand";
import { projectCatalog } from "../src/server/catalog/nhanh-projection";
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
	parentId: null,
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
		{ tagNames: new Map(), brandNames: new Map(), sold: {} },
		{ requireImages: true },
	);

describe("catalogue display rules from Nhanh", () => {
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
