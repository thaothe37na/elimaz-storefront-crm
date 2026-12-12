import { describe, expect, it } from "vitest";
import { catalogAll, readCommerce } from "../src/server/commerce/read";

describe("catalogAll", () => {
	it("follows the cursor past the 100-per-page limit", () => {
		const products = Array.from({ length: 230 }, (_, i) => ({ id: `p${i}` }));
		const seen: unknown[] = [];
		const api = {
			catalog: (filter: { size?: number; cursor?: string; q?: string }) => {
				seen.push(filter);
				const from = Number(filter.cursor ?? 0);
				const size = filter.size ?? 6;
				return {
					items: products.slice(from, from + size),
					total: products.length,
					next: from + size < products.length ? String(from + size) : null,
				};
			},
		} as unknown as ReturnType<typeof readCommerce>;
		const items = catalogAll(api, { q: "sơ mi" });
		expect(items.map((p) => p.id)).toEqual(products.map((p) => p.id));
		expect(seen).toEqual([
			{ q: "sơ mi", size: 100, cursor: undefined },
			{ q: "sơ mi", size: 100, cursor: "100" },
			{ q: "sơ mi", size: 100, cursor: "200" },
		]);
	});
});
