import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { departmentOf } from "../src/features/catalog/departments";
import { createNhanhStore } from "../src/server/nhanh/store";

describe("garment hints matched on Nhanh category names", () => {
	it("recognises the names staff use, old or new", () => {
		expect(departmentOf("Áo")?.key).toBe("shirts");
		expect(departmentOf("Sơ mi nữ")?.key).toBe("shirts");
		expect(departmentOf("Quần dài nữ")?.key).toBe("trousers");
		expect(departmentOf("Quần short nữ")?.key).toBe("shorts");
		expect(departmentOf("Áo vest nữ")?.key).toBe("vest");
		expect(departmentOf("Đồ mặc nhà và đồ ngủ nữ")?.key).toBe("homewear");
		expect(departmentOf("Phụ kiện thời trang")?.note).toBe(
			"Thắt lưng · Giày · Dép",
		);
		expect(departmentOf("Túi xách")).toBeUndefined();
	});
});

describe("Nhanh creation date", () => {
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
