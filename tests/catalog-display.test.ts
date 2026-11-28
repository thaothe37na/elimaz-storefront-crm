import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brandName } from "../src/features/catalog/brand";
import { createCommerce } from "../src/server/commerce/service";

describe("catalogue display rules", () => {
	it("one brand rule everywhere: the product's brand, else the shop's label", () => {
		expect(brandName({ brand: "Vũ Gia" })).toBe("Vũ Gia");
		expect(brandName({})).toBe("ELIMAZ");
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
