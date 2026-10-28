import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brandOf } from "../src/server/catalog/nhanh-projection";
import { createNhanhStore } from "../src/server/nhanh/store";
import { splitProducts, syncBrands } from "../src/server/nhanh/sync";

// Nhanh product form "Thương hiệu" (product/list brandId + product/brand names), owner request 2026-10-28.
const depot = 228219;
const sku = (id: number, parentId: number, brandId?: number) => ({
	id,
	parentId,
	code: `M-${id}`,
	name: "Set bộ",
	priceVatMode: 1,
	prices: { retail: 899000, retailVat: 0 },
	inventory: { available: 3, depots: [{ id: depot, available: 3 }] },
	attributes: [
		{ name: "Màu", value: "Đen ghi" },
		{ name: "Size", value: `S${id}` },
	],
	...(brandId !== undefined ? { brandId } : {}),
});
const names = new Map([[1, "Vũ Gia"]]);

describe("thương hiệu from Nhanh", () => {
	it("reads the parent's brand, else a SKU's; none or an unknown id means no brand", () => {
		const parent = splitProducts(
			[{ id: 2290, parentId: -2, name: "Set bộ", brandId: 1 }],
			depot,
		);
		expect(parent.models[0].brandId).toBe(1);
		expect(brandOf(parent.models[0].brandId, [], names)).toEqual({
			brand: "Vũ Gia",
		});
		const plain = splitProducts([{ id: 7, parentId: -2, name: "Áo" }], depot);
		expect(plain.models[0].brandId).toBe(0);
		const skus = splitProducts([sku(71, 7), sku(72, 7, 1)], depot);
		expect(brandOf(plain.models[0].brandId, skus.variants, names)).toEqual({
			brand: "Vũ Gia",
		});
		expect(
			brandOf(0, splitProducts([sku(81, 8)], depot).variants, names),
		).toEqual({});
		expect(brandOf(9, [], names)).toEqual({});
	});
	it("keeps the stored brand when a webhook row omits it, clears it when a full scan has none", async () => {
		const store = createNhanhStore(
			await mkdtemp(join(tmpdir(), "elimaz-brand-")),
		);
		const save = (rows: unknown[], full: boolean, at: number) => {
			const s = splitProducts(rows, depot, full);
			store.upsertCatalog(s.models, s.variants, at);
		};
		save(
			[{ id: 3, parentId: -2, name: "Váy", brandId: 1 }, sku(31, 3, 1)],
			true,
			1,
		);
		save([{ id: 3, parentId: -2, name: "Váy" }, sku(31, 3)], false, 2);
		expect(store.readCatalog().models[0].brandId).toBe(1);
		save([{ id: 3, parentId: -2, name: "Váy" }, sku(31, 3)], true, 3);
		expect(store.readCatalog().models[0].brandId).toBe(0);
	});
	it("stores active brand names only and keeps the old list if the new one is unreadable", async () => {
		const store = createNhanhStore(
			await mkdtemp(join(tmpdir(), "elimaz-brands-")),
		);
		const client = (rows: unknown[]) =>
			({
				async *pages() {
					yield rows;
				},
			}) as never;
		await syncBrands(
			client([
				{ id: 1, name: " Vũ Gia ", status: 1 },
				{ id: 2, name: "Cũ", status: 2 },
			]),
			store,
		);
		expect(JSON.parse(store.getState("productBrands") ?? "")).toEqual([
			{ id: 1, name: "Vũ Gia" },
		]);
		await syncBrands(client([{ unexpected: true }]), store);
		expect(JSON.parse(store.getState("productBrands") ?? "")).toEqual([
			{ id: 1, name: "Vũ Gia" },
		]);
		await syncBrands(client([]), store);
		expect(JSON.parse(store.getState("productBrands") ?? "")).toEqual([]);
	});
});
