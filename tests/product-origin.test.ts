import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanOrigin, originOf } from "../src/server/catalog/nhanh-projection";
import { createNhanhStore } from "../src/server/nhanh/store";
import { splitProducts } from "../src/server/nhanh/sync";

// Nhanh product form "Xuất xứ" (product/list countryName), owner request 2026-10-27.
const depot = 228219;
const sku = (id: number, parentId: number, countryName?: string) => ({
	id,
	parentId,
	code: `M-${id}`,
	name: "Sơ mi",
	priceVatMode: 1,
	prices: { retail: 399000, retailVat: 0 },
	inventory: { available: 3, depots: [{ id: depot, available: 3 }] },
	attributes: [
		{ name: "Màu", value: "Trắng" },
		{ name: "Size", value: `S${id}` },
	],
	...(countryName ? { countryName } : {}),
});

describe("xuất xứ from Nhanh", () => {
	it("reads the parent's, else any SKU's, even when they arrive on different pages", () => {
		const page1 = splitProducts(
			[{ id: 1, parentId: -2, name: "Sơ mi", countryName: " Việt Nam " }],
			depot,
		);
		expect(page1.models[0].origin).toBe("Việt Nam");
		const parentOnly = splitProducts(
			[{ id: 2, parentId: -2, name: "Áo" }],
			depot,
		);
		const skusLater = splitProducts(
			[sku(21, 2), sku(22, 2, "Trung Quốc")],
			depot,
		);
		expect(parentOnly.models[0].origin).toBe("");
		expect(originOf(parentOnly.models[0].origin, skusLater.variants)).toEqual({
			origin: "Trung Quốc",
		});
		expect(originOf("Việt Nam", skusLater.variants)).toEqual({
			origin: "Việt Nam",
		});
		expect(originOf("", [])).toEqual({});
	});
	it("keeps the stored origin when a webhook row omits it, clears it when a full scan has none", async () => {
		const store = createNhanhStore(
			await mkdtemp(join(tmpdir(), "elimaz-origin-")),
		);
		const save = (rows: unknown[], full: boolean, at: number) => {
			const s = splitProducts(rows, depot, full);
			store.upsertCatalog(s.models, s.variants, at);
		};
		save(
			[
				{ id: 3, parentId: -2, name: "Váy", countryName: "Việt Nam" },
				sku(31, 3, "Việt Nam"),
			],
			true,
			1,
		);
		save([{ id: 3, parentId: -2, name: "Váy" }, sku(31, 3)], false, 2);
		let catalog = store.readCatalog();
		expect(catalog.models[0].origin).toBe("Việt Nam");
		expect(catalog.variants[0].variant.origin).toBe("Việt Nam");
		save([{ id: 3, parentId: -2, name: "Váy" }, sku(31, 3)], true, 3);
		catalog = store.readCatalog();
		expect(originOf(catalog.models[0].origin, catalog.variants)).toEqual({});
	});
});
describe("cleanOrigin", () => {
	it("keeps the accented name when the API runs the plain and accented names together", () => {
		expect(cleanOrigin("Viet NamViệt Nam")).toBe("Việt Nam");
		expect(cleanOrigin("Việt NamViet Nam")).toBe("Việt Nam");
		expect(cleanOrigin("Trung QuocTrung Quốc")).toBe("Trung Quốc");
		expect(cleanOrigin("  Hàn   Quốc ")).toBe("Hàn Quốc");
		expect(cleanOrigin("Nhật Bản")).toBe("Nhật Bản");
		expect(cleanOrigin("Ý")).toBe("Ý");
		expect(originOf("Viet NamViệt Nam", [])).toEqual({ origin: "Việt Nam" });
	});
});
