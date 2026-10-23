import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	comingSoon,
	departmentOf,
	shelve,
} from "../src/features/catalog/departments";
import { isNew } from "../src/features/content/products";
import { createNhanhStore } from "../src/server/nhanh/store";

describe("departments from the owner's brief", () => {
	it("maps today's Nhanh names and the renamed ones to the same department", () => {
		expect(departmentOf("Áo")?.label).toBe("Sơ mi nữ");
		expect(departmentOf("Sơ mi nữ")?.key).toBe("shirts");
		expect(departmentOf("Quần")?.label).toBe("Quần dài nữ");
		expect(departmentOf("Quần short nữ")?.key).toBe("shorts");
		expect(departmentOf("Áo vest nữ")?.key).toBe("vest");
		expect(departmentOf("BỘ ĐỒ NGỦ CAO CẤP")?.label).toBe(
			"Đồ mặc nhà & đồ ngủ",
		);
		expect(departmentOf("Túi xách")).toBeUndefined();
	});
	it("orders categories like the brief and keeps unknown ones last under their own name", () => {
		const shelf = shelve([
			{ id: "c", name: "Chân váy" },
			{ id: "x", name: "Túi xách" },
			{ id: "a", name: "Áo" },
			{ id: "q", name: "Quần" },
		]);
		expect(shelf.map((c) => c.name)).toEqual([
			"Sơ mi nữ",
			"Quần dài nữ",
			"Chân váy nữ",
			"Túi xách",
		]);
	});
	it("lists every department without a category on sale as coming soon", () => {
		const soon = comingSoon(
			shelve([
				{ id: "a", name: "Áo" },
				{ id: "q", name: "Quần" },
				{ id: "c", name: "Chân váy" },
				{ id: "n", name: "BỘ ĐỒ NGỦ CAO CẤP" },
			]),
		);
		expect(soon.map((d) => d.key)).toEqual([
			"dresses",
			"underwear",
			"shorts",
			"vest",
			"accessories",
		]);
	});
});

describe('"Mới" label', () => {
	const now = Date.parse("2026-10-23T00:00:00Z");
	it("follows the Nhanh creation date, for 30 days", () => {
		expect(isNew({ listedAt: "2026-10-20T00:00:00Z" }, now)).toBe(true);
		expect(isNew({ listedAt: "2026-09-01T00:00:00Z" }, now)).toBe(false);
		expect(isNew({}, now)).toBe(false);
	});
	it("keeps the creation date when a webhook payload without it updates the model", async () => {
		const store = createNhanhStore(
			await mkdtemp(join(tmpdir(), "elimaz-created-")),
		);
		const model = { id: 7, name: "SM", code: "EA26.1", categoryId: 1 };
		store.upsertCatalog(
			[{ ...model, images: [], createdAt: 1792589446 }],
			[],
			1,
		);
		store.upsertCatalog([{ ...model, images: ["https://x/a.jpg"] }], [], 2);
		expect(store.readCatalog().models[0]).toMatchObject({
			images: ["https://x/a.jpg"],
			createdAt: 1792589446,
		});
	});
});
