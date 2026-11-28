// Task 215 (M5-32): Nhanh → CRM id map, read from the website's Nhanh snapshot and the (fake) CRM catalogue.
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { slugify as srcSlugify } from "../src/features/text";
import { mapCrmCatalog } from "../src/server/crm/mapping";
import {
	crmProduct,
	categoryId,
	crmVariant,
	productId,
	sampleTaxonomy,
	variantId,
} from "../tests/support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../tests/support/fake-crm";
import { createCrmStore } from "../src/server/crm/store";
import {
	buildIdMap,
	type CrmCategoryLite,
	crmSlug,
	fetchCrmCatalog,
	fetchCrmCategories,
	matchCategories,
	type NhanhCategory,
	type NhanhModel,
	type NhanhSku,
	productCode,
	readCrmCopyCategories,
	readNhanhSnapshot,
	slugify,
	summary,
	writeMap,
} from "./crm-id-map";

/**
 * Task 222: the website's own Nhanh store is gone, so the test writes nhanh.sqlite itself, with the tables and payload
 * fields the old store wrote (crm/m5 c720a46, src/server/nhanh/store.ts) and readNhanhSnapshot reads.
 */
function writeNhanhCopy(
	dir: string,
	data: {
		models?: { id: number; name: string; code: string }[];
		variants?: {
			id: number;
			modelId: number;
			code: string;
			publication: "SELLABLE" | "HIDDEN";
			color: string | null;
			size: string | null;
		}[];
		categories?: NhanhCategory[];
	},
) {
	const db = new Database(join(dir, "nhanh.sqlite"));
	db.exec(`CREATE TABLE nhanh_models(id INTEGER PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)));
CREATE TABLE nhanh_variants(id INTEGER PRIMARY KEY, model_id INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)));
CREATE TABLE nhanh_categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER, payload TEXT NOT NULL DEFAULT '{}');`);
	for (const m of data.models ?? [])
		db.prepare("INSERT INTO nhanh_models VALUES(?,?)").run(
			m.id,
			JSON.stringify({ ...m, categoryId: 1, images: [] }),
		);
	for (const { modelId, ...v } of data.variants ?? [])
		db.prepare("INSERT INTO nhanh_variants VALUES(?,?,?)").run(
			v.id,
			modelId,
			JSON.stringify({ ...v, sourceVariantId: v.id, unitPrice: 100_000 }),
		);
	for (const c of data.categories ?? [])
		db.prepare("INSERT INTO nhanh_categories VALUES(?,?,?,?)").run(
			c.id,
			c.name,
			c.parentId,
			"{}",
		);
	db.close();
}

/** What buildIdMap gave for these models on crm/m5 (c720a46), where the test proved it equal to the served slugs. */
const PINNED_OLD_SLUGS = {
	"101": "ea26-101-sm-dai-tay-101",
	"102": "vay-cong-so-2-102",
	"103": "ao-khoac-3-103",
};

// Three Nhanh models: EA26.101 and EA26.102 exist in the CRM; the third was typed wrong in Nhanh (EA26.99).
const models: NhanhModel[] = [
	{ id: 101, name: "EA26.101 SM DÀI TAY", code: "EA26.101" },
	{ id: 102, name: "Váy công sở 2", code: "ea26 102" },
	{ id: 103, name: "Áo khoác 3", code: "EA26.99" },
];
const skus: NhanhSku[] = [
	{ id: 1011, modelId: 101, code: "SKU-101-S", shown: true },
	{ id: 1012, modelId: 101, code: "sku-101-m ", shown: true },
	{ id: 1021, modelId: 102, code: "SKU-102-S", shown: true },
	{ id: 1022, modelId: 102, code: "", shown: false },
	{ id: 1031, modelId: 103, code: "SKU-103-S", shown: true },
];
const crm = [
	crmProduct(1, {
		code: "EA26.101",
		name: "Sơ mi dài tay",
		variants: [
			crmVariant(1, 0, { sku: "SKU-101-S" }),
			crmVariant(1, 1, { sku: "SKU-101-M" }),
		],
	}),
	crmProduct(2, {
		code: "EA26.102",
		name: "Váy công sở 2",
		variants: [crmVariant(2, 0, { sku: "SKU-102-S" })],
	}),
	crmProduct(3, {
		code: "EA26.103",
		name: "Áo khoác 3",
		variants: [crmVariant(3, 0, { sku: "SKU-103-S" })],
	}),
];

let fake: FakeCrm | null = null;
afterEach(async () => {
	await fake?.close();
	fake = null;
});

describe("copies of the storefront's slug and code rules", () => {
	it("slugify gives the same answers as src/features/text.ts; productCode keeps the old naming rule", () => {
		for (const s of [
			"Sơ mi cổ Đức",
			"  ĐẦM   xòe ",
			"Áo khoác dạ (2026) #1",
			"x".repeat(120),
			"",
		])
			expect(slugify(s)).toBe(srcSlugify(s));
		// Task 222: src/server/nhanh/naming.ts is gone; these are the answers it gave on crm/m5 (c720a46).
		for (const [name, code, want] of [
			["EA26.150 SM DÀI TAY", "", "EA26.150"],
			["Sơ mi", "ea26 150", "EA26.150"],
			["EAB12345 Váy", null, "EAB12.345"],
			["Áo", "ABC-1", "ABC-1"],
			["Áo", "", undefined],
		] as const)
			expect(productCode(name, code)).toBe(want);
	});
	it("crmSlug is the slug the CRM mapping gives the product", () => {
		const built = mapCrmCatalog(
			crm,
			{ taxonomy: sampleTaxonomy, sold: [] },
			{ requireImages: false },
		);
		for (const p of crm)
			expect(built.products.find((x) => x.sourceModelId === p.id)?.slug).toBe(
				crmSlug(p),
			);
	});
});

describe("buildIdMap", () => {
	it("3 products, 1 with a wrong code: the report names that one, its SKU is left out", () => {
		const map = buildIdMap({ models, skus }, crm, new Date("2026-11-27T00:00:00Z"));
		expect(map.products).toEqual({ "101": productId(1), "102": productId(2) });
		expect(map.unmatched.products).toEqual([
			{
				nhanhId: 103,
				code: "EA26.99",
				name: "Áo khoác 3",
				shown: true,
				reason: "not_found",
			},
		]);
		expect(map.variants).toEqual({
			"1011": variantId(1, 0),
			"1012": variantId(1, 1),
			"1021": variantId(2, 0),
		});
		expect(map.unmatched.variants.map((v) => [v.nhanhId, v.reason])).toEqual([
			[1022, "no_code"],
			[1031, "product_unmatched"],
		]);
		expect(map.variantProducts[variantId(2, 0)]).toBe(productId(2));
		expect(map.productSlugs).toEqual({
			[productId(1)]: "so-mi-dai-tay-ea26-101",
			[productId(2)]: "vay-cong-so-2-ea26-102",
		});
		const lines = summary(map, { models: 3, skus: 5 });
		expect(lines[0]).toBe(
			"Products: 2/3 matched, 1 unmatched (1 on the website now)",
		);
		expect(lines.some((l) => l.includes("nhanh 103") && l.includes("not_found"))).toBe(
			true,
		);
	});
	it("two CRM products with one code, or a SKU under another product, are reported, never guessed", () => {
		const twin = crmProduct(4, {
			code: "EA26.102",
			variants: [crmVariant(4, 0, { sku: "SKU-OTHER" })],
		});
		const moved = crmProduct(1, {
			code: "EA26.101",
			name: "Sơ mi dài tay",
			variants: [crmVariant(1, 0, { sku: "SKU-101-S" })],
		});
		const elsewhere = crmProduct(5, {
			code: "EA26.105",
			variants: [crmVariant(5, 0, { sku: "SKU-101-M" })],
		});
		const map = buildIdMap({ models, skus }, [moved, crm[1], twin, elsewhere]);
		expect(map.unmatched.products.find((p) => p.nhanhId === 102)?.reason).toBe(
			"ambiguous",
		);
		expect(map.unmatched.variants.find((v) => v.nhanhId === 1012)?.reason).toBe(
			"other_product",
		);
		expect(map.variants["1012"]).toBeUndefined();
	});
	it("one code on an old copy and on the product on sale: the one on sale wins", () => {
		const old = crmProduct(9, {
			code: "EA26.102",
			status: "discontinued",
			variants: [crmVariant(9, 0, { sku: "SKU-102-OLD" })],
		});
		const map = buildIdMap({ models, skus }, [...crm, old]);
		expect(map.products["102"]).toBe(productId(2));
		const two = buildIdMap({ models, skus }, [
			...crm,
			crmProduct(9, { code: "EA26.102" }),
		]);
		expect(two.unmatched.products.find((p) => p.nhanhId === 102)?.reason).toBe(
			"ambiguous",
		);
	});
	it("an old Nhanh slug that is also a CRM page on sale is left out of nhanhSlugs", () => {
		const clash = crmProduct(7, { code: "103", name: "Áo khoác 3" }); // CRM slug "ao-khoac-3-103"
		const map = buildIdMap({ models, skus }, [...crm, clash]);
		expect(map.nhanhSlugs["103"]).toBeUndefined();
		expect(map.nhanhSlugs["101"]).toBe("ea26-101-sm-dai-tay-101");
	});
	it("a slug two shown CRM products share is left out of productSlugs", () => {
		const a = crmProduct(1, { code: "", name: "Áo" });
		const b = crmProduct(2, { code: "", name: "Áo", id: `${productId(1).slice(0, 8)}-0000-4000-8001-00000000aaaa` });
		const map = buildIdMap(
			{ models: [{ id: 9, name: "Áo", code: "" }], skus: [] },
			[a, b],
		);
		expect(map.productSlugs).toEqual({});
	});
});

describe("reading the website's data and the CRM", () => {
	it("reads models and SKUs from nhanh.sqlite and every page of webCatalogProducts", async () => {
		const dir = await mkdtemp(join(tmpdir(), "elimaz-idmap-"));
		writeNhanhCopy(dir, {
			models,
			variants: skus.map((s) => ({
				id: s.id,
				modelId: s.modelId,
				code: s.code,
				publication: s.shown ? "SELLABLE" : "HIDDEN",
				color: "Đen",
				size: "M",
			})),
		});
		const snapshot = readNhanhSnapshot(dir);
		// nhanhSlugs are the slugs the website served in Nhanh mode (the old URLs). Task 222: the website's projection
		// is gone; on crm/m5 (c720a46) this test checked them against it, and these are the values it served.
		const oldSlugs = buildIdMap(snapshot, crm).nhanhSlugs;
		expect(oldSlugs).toEqual(PINNED_OLD_SLUGS);
		expect(snapshot.models.map((m) => [m.id, m.code])).toEqual([
			[101, "EA26.101"],
			[102, "ea26 102"],
			[103, "EA26.99"],
		]);
		expect(snapshot.skus.find((s) => s.id === 1022)?.shown).toBe(false);

		fake = await startFakeCrm();
		// 205 products: two pages; one busy answer first (resent).
		fake.state.products = [
			...crm,
			...Array.from({ length: 202 }, (_, i) => crmProduct(100 + i)),
		];
		fake.script("webCatalogProducts", {
			kind: "error",
			status: 503,
			error: "retry_later",
		});
		const items = await fetchCrmCatalog(fake.url, fake.serviceKey, {
			sleep: async () => {},
		});
		expect(items).toHaveLength(205);
		const pages = fake.requests.filter((r) => r.operation === "webCatalogProducts");
		expect(pages).toHaveLength(3);
		expect(pages[0].headers.authorization).toBe(`Bearer ${fake.serviceKey}`);
		const map = buildIdMap(snapshot, items);
		expect(Object.keys(map.products)).toEqual(["101", "102"]);
		const out = join(dir, "crm-id-map.json");
		writeMap(out, map);
		expect(JSON.parse(await readFile(out, "utf8"))).toEqual(map);
	});
	it("a refused key stops the run with the status only", async () => {
		fake = await startFakeCrm();
		await expect(
			fetchCrmCatalog(fake.url, "ek_wrong", { sleep: async () => {} }),
		).rejects.toThrow(/^CRM catalogue page 1: http_401$/);
	});
});

// Task 215b: Nhanh categories → CRM categories by name path.
const nhanhCats: NhanhCategory[] = [
	{ id: 7, name: "Áo", parentId: null },
	{ id: 12, name: "Áo sơ mi", parentId: 7 },
	{ id: 13, name: "  ÁO   SƠ MI ", parentId: 20 }, // under "Váy đầm" in Nhanh: a different path
	{ id: 20, name: "Váy đầm", parentId: null },
	{ id: 21, name: "Váy công sở", parentId: 20 },
	{ id: 30, name: "Phụ kiện", parentId: null }, // not in the CRM
	{ id: 40, name: "Quần", parentId: null }, // two CRM categories have this path
	{ id: 50, name: "Áo khoác", parentId: 999 }, // parent deleted in Nhanh → top level, as the website lists it
	{ id: 60, name: "A", parentId: 61 },
	{ id: 61, name: "B", parentId: 60 }, // parent loop
];
const crmCats: CrmCategoryLite[] = [
	{ id: categoryId(1), name: "Áo" },
	{ id: categoryId(2), name: "áo sơ mi", parentId: categoryId(1) },
	{ id: categoryId(3), name: "Váy đầm" },
	{ id: categoryId(4), name: "Váy công sở", parentId: categoryId(3) },
	{ id: categoryId(5), name: "Áo sơ mi", parentId: categoryId(3) },
	{ id: categoryId(6), name: "Quần" },
	{ id: categoryId(7), name: "Quần " },
	{ id: categoryId(8), name: "Áo khoác" },
	{ id: categoryId(9), name: "Áo sơ mi" }, // top-level "Áo sơ mi": not Nhanh 12's path
];

describe("matchCategories (Task 215b)", () => {
	it("matches by the whole name path (case and spaces aside), sub-categories under the right parent", () => {
		const { categories } = matchCategories(nhanhCats, crmCats);
		expect(categories).toEqual({
			"7": categoryId(1),
			"12": categoryId(2),
			"13": categoryId(5),
			"20": categoryId(3),
			"21": categoryId(4),
			"50": categoryId(8),
		});
	});
	it("a path two CRM categories share, a missing one and a Nhanh parent loop are reported, never guessed", () => {
		const { categories, unmatched } = matchCategories(nhanhCats, crmCats);
		expect(categories["40"]).toBeUndefined();
		expect(unmatched).toEqual([
			{ nhanhId: 30, path: ["Phụ kiện"], reason: "not_found" },
			{ nhanhId: 40, path: ["Quần"], reason: "ambiguous" },
			{ nhanhId: 60, path: ["A"], reason: "parent_loop" },
			{ nhanhId: 61, path: ["B"], reason: "parent_loop" },
		]);
	});
	it("a CRM category in a parent loop never matches; a CRM parent that is missing means top level", () => {
		const { categories } = matchCategories(
			[
				{ id: 1, name: "X", parentId: null },
				{ id: 2, name: "Y", parentId: null },
			],
			[
				{ id: categoryId(1), name: "X", parentId: categoryId(2) },
				{ id: categoryId(2), name: "Z", parentId: categoryId(1) },
				{ id: categoryId(3), name: "Y", parentId: categoryId(99) },
				// Malformed entries are left out, not a crash.
				{ id: categoryId(4) } as unknown as CrmCategoryLite,
				null as unknown as CrmCategoryLite,
			],
		);
		expect(categories).toEqual({ "2": categoryId(3) });
	});
	it("goes into crm-id-map.json and the printed report; no categories → an empty part", () => {
		const map = buildIdMap(
			{ models, skus, categories: nhanhCats },
			crm,
			new Date(),
			crmCats,
		);
		expect(Object.keys(map.categories)).toHaveLength(6);
		expect(map.unmatched.categories).toHaveLength(4);
		const lines = summary(map, { models: 3, skus: 5, categories: 10 });
		expect(lines).toContain("Categories: 6/10 matched, 4 unmatched");
		expect(lines).toContain('  category nhanh 40 "Quần": ambiguous');
		const none = buildIdMap({ models, skus }, crm);
		expect(none.categories).toEqual({});
		expect(none.unmatched.categories).toEqual([]);
	});
});

describe("reading categories (Task 215b)", () => {
	it("from nhanh.sqlite, the fake CRM taxonomy (key in the header only) and the website's CRM copy", async () => {
		const dir = await mkdtemp(join(tmpdir(), "elimaz-idmap-cat-"));
		writeNhanhCopy(dir, { categories: nhanhCats });
		const snapshot = readNhanhSnapshot(dir);
		expect(snapshot.categories).toEqual(nhanhCats);

		fake = await startFakeCrm();
		fake.state.taxonomy = {
			categories: crmCats.map((c, i) => ({
				...c,
				slug: `c-${i}`,
				depth: c.parentId ? 1 : 0,
				position: i,
			})),
			attributes: [],
			tags: [],
		};
		fake.script("webCatalogTaxonomy", {
			kind: "error",
			status: 503,
			error: "retry_later",
		});
		const fetched = await fetchCrmCategories(fake.url, fake.serviceKey, {
			sleep: async () => {},
		});
		const calls = fake.requests.filter((r) => r.operation === "webCatalogTaxonomy");
		expect(calls).toHaveLength(2);
		expect(calls[1].headers.authorization).toBe(`Bearer ${fake.serviceKey}`);
		expect(JSON.stringify(calls[1].query)).not.toContain(fake.serviceKey);
		expect(buildIdMap(snapshot, [], new Date(), fetched).categories["12"]).toBe(
			categoryId(2),
		);
		await expect(
			fetchCrmCategories(fake.url, "ek_wrong", { sleep: async () => {} }),
		).rejects.toThrow(/^CRM taxonomy: http_401$/);

		const copy = createCrmStore(dir);
		copy.getState("taxonomy"); // opens (creates) crm.sqlite, still without a taxonomy
		expect(readCrmCopyCategories(dir)).toBeNull();
		copy.setData("taxonomy", JSON.stringify(fake.state.taxonomy));
		expect(readCrmCopyCategories(dir)?.map((c) => c.id)).toEqual(
			crmCats.map((c) => c.id),
		);
	});
});
