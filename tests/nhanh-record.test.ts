import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	CATALOG_SCHEMA,
	MODEL_FIELDS,
	mergeRecord,
	modelFields,
	readCategory,
	VARIANT_FIELDS,
	variantFields,
} from "../src/server/nhanh/product-record";
import { productText } from "../src/server/nhanh/mapping";
import { createNhanhStore } from "../src/server/nhanh/store";
import { attributeOrder } from "../src/server/nhanh/state";
import { splitProducts, syncDescriptions } from "../src/server/nhanh/sync";

// product/list row as the live API sends it (28/10/2026), with fields staff may fill later.
const listRow = {
	id: 2284,
	parentId: 2283,
	code: "EA26.156-HỒNG-S",
	barcode: "2000000022888",
	name: "EA26.156 SM DÀI TAY CỔ SEN - HỒNG - S",
	status: 1,
	categoryId: 1,
	prices: { retail: 399000, retailVat: 0, import: 110000, old: 459000 },
	images: { avatar: "https://pos.nvncdn.com/a.jpg" },
	warranty: { month: 3, phone: "0900000000", address: "Hà Nội" },
	shipping: { weight: 100, length: 30, width: 20, height: 3 },
	inventory: { depots: [{ id: 228219, available: 7 }] },
	attributes: [
		{ id: 82, name: "Màu sắc", value: "HỒNG", order: 1, orderValue: 0 },
		{ id: 81, name: "Kích thước", value: "S", order: 2, orderValue: 1 },
		{ id: 90, name: "Chất liệu", value: "Thô Hàn mềm", order: 3 },
		{ id: 91, name: "Kiểu cổ", value: "" },
	],
	brandId: 1,
	countryName: "Việt Nam",
	tagIds: "[1]",
	createdAt: 1793086753,
};

describe("Nhanh product record", () => {
	it("reads every registry field from a product/list row, never costs", () => {
		const v = variantFields(listRow, true);
		expect(v).toEqual({
			origin: "Việt Nam",
			brandId: 1,
			attributes: [
				{ name: "Màu sắc", value: "HỒNG", order: 1, orderValue: 0 },
				{ name: "Kích thước", value: "S", order: 2, orderValue: 1 },
				{ name: "Chất liệu", value: "Thô Hàn mềm", order: 3 },
			],
			oldPrice: 459000,
			barcode: "2000000022888",
			warranty: { months: 3, phone: "0900000000", address: "Hà Nội" },
			dimensions: { length: 30, width: 20, height: 3 },
		});
		expect(JSON.stringify(v)).not.toMatch(/110000|import/);
		expect(modelFields(listRow, true)).toMatchObject({
			createdAt: 1793086753,
		}); // Trousers (owner 17/11): length and width only are kept; nothing entered stays empty.
		expect(
			variantFields(
				{ ...listRow, shipping: { weight: 100, length: 88, width: 20 } },
				true,
			).dimensions,
		).toEqual({ length: 88, width: 20, height: 0 });
		expect(
			variantFields({ ...listRow, shipping: { weight: 100 } }, true).dimensions,
		).toBeNull();
	});
	it("a full row without a field means 'not set'; a webhook without it means 'unknown'", () => {
		const bare = { id: 7, parentId: -2, name: "Áo", warranty: [] };
		expect(modelFields(bare, true)).toEqual({
			createdAt: null,
			origin: "",
			brandId: 0,
			attributes: [],
			oldPrice: 0,
			barcode: "",
			warranty: null,
			dimensions: null,
		});
		expect(modelFields({ id: 7, name: "Áo" }, false)).toEqual(
			Object.fromEntries(MODEL_FIELDS.map((k) => [k, null])),
		);
	});
	it("reads the brand webhooks send as an object", () => {
		expect(
			variantFields({ brand: { id: 4, name: "Vũ Gia" } }, false).brandId,
		).toBe(4);
	});
	it("keeps stored values a newer row does not know, and takes everything it does", () => {
		const stored = { id: 1, name: "Cũ", origin: "Việt Nam", brandId: 1 };
		expect(
			mergeRecord(stored, { id: 1, name: "Mới", origin: null, brandId: 0 }, [
				"origin",
				"brandId",
			]),
		).toEqual({ id: 1, name: "Mới", origin: "Việt Nam", brandId: 0 });
	});
	it("a webhook payload missing fields keeps them in the snapshot; the next full scan clears what staff removed", async () => {
		const store = createNhanhStore(
			await mkdtemp(join(tmpdir(), "elimaz-record-")),
		);
		const put = (rows: unknown[], full: boolean, at: number) => {
			const s = splitProducts(rows, 228219, full);
			store.upsertCatalog(s.models, s.variants, at);
		};
		put([listRow], true, 1);
		const { attributes, countryName, brandId, ...partial } = listRow;
		put([{ ...partial, prices: { retail: 401000, retailVat: 0 } }], false, 2);
		let v = store.readCatalog().variants[0].variant;
		expect(v).toMatchObject({
			unitPrice: 401000,
			origin: "Việt Nam",
			brandId: 1,
			oldPrice: 459000,
		});
		expect(v.attributes).toHaveLength(3);
		put([{ ...listRow, countryName: "", attributes: [] }], true, 3);
		v = store.readCatalog().variants[0].variant;
		expect(v).toMatchObject({ origin: "", attributes: [] });
		expect(VARIANT_FIELDS).not.toContain("createdAt");
	});
	it("reads categories with Nhanh's order, image and detailed description", () => {
		expect(
			readCategory({
				id: 1,
				name: " Sơ mi nữ ",
				parentId: 0,
				order: 2,
				image: "https://pos.nvncdn.com/c.jpg",
				content: "<p>Bảng size</p>",
				status: 1,
			}),
		).toEqual({
			id: 1,
			name: "Sơ mi nữ",
			parentId: null,
			order: 2,
			image: "https://pos.nvncdn.com/c.jpg",
			content: "<p>Bảng size</p>",
			status: 1,
		});
		expect(
			readCategory({ id: 2, name: "Quần", image: "/upload/x.jpg", status: 2 }),
		).toMatchObject({ order: 0, image: "", status: 2 });
		expect(readCategory({ id: 3 })).toBeNull();
	});
	it("ties the snapshot version to the registry, so a new field forces one rescan", () => {
		expect(CATALOG_SCHEMA).toContain("attributes");
		expect(CATALOG_SCHEMA.startsWith("9:")).toBe(true);
	});
	it("collects each attribute's 'Thứ tự' from product/detail (product/list sends 0)", async () => {
		const store = createNhanhStore(
			await mkdtemp(join(tmpdir(), "elimaz-record-")),
		);
		const s = splitProducts([{ ...listRow, parentId: -1 }], 228219, true);
		store.upsertCatalog(s.models, s.variants, 1);
		const client = {
			async call() {
				return {
					data: {
						description: "<p>Mô tả</p>",
						attributes: [
							{ id: 1, name: "Màu sắc", value: "HỒNG", order: 1 },
							{ id: 9, name: "Chất liệu", value: "Linen", order: 3 },
							{ id: 8, name: "Kiểu cổ", value: "", order: 0 },
						],
					},
				};
			},
		} as never;
		expect(await syncDescriptions(client, store)).toBe(1);
		expect(attributeOrder.get(store)).toEqual({
			"màu sắc": 1,
			"chất liệu": 3,
		});
	});
	it("shows Mô tả ngắn then Bài viết chi tiết, without repeats, and re-reads text stored under the old rule", async () => {
		expect(
			productText(
				"<p>[TEST] Mô tả ngắn</p><p>CHẤT LIỆU ĐŨI</p>",
				"<p>Bài viết chi tiết</p><p>chất liệu đũi</p><p>Form suông</p>",
			),
		).toEqual([
			"[TEST] Mô tả ngắn",
			"CHẤT LIỆU ĐŨI",
			"Bài viết chi tiết",
			"Form suông",
		]);
		expect(productText("", "<p>Chỉ có bài viết</p>")).toEqual([
			"Chỉ có bài viết",
		]);
		const store = createNhanhStore(
			await mkdtemp(join(tmpdir(), "elimaz-record-")),
		);
		const s = splitProducts([{ ...listRow, parentId: -1 }], 228219, true);
		store.upsertCatalog(s.models, s.variants, 1);
		// Read under the old rule (no version): read again now, whatever its age.
		store.setState(
			`desc:${s.models[0].id}`,
			JSON.stringify({ at: Date.now(), paragraphs: ["Cũ"] }),
		);
		const client = {
			async call() {
				return { data: { description: "<p>Ngắn</p>", content: "<p>Dài</p>" } };
			},
		} as never;
		expect(await syncDescriptions(client, store)).toBe(1);
		expect(
			JSON.parse(store.getState(`desc:${s.models[0].id}`) as string).paragraphs,
		).toEqual(["Ngắn", "Dài"]);
		// Fresh under the new rule: not read again today.
		expect(await syncDescriptions(client, store)).toBe(0);
	});
});
