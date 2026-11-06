import { describe, expect, it } from "vitest";
import { idChunks } from "../src/features/catalog/use-products";

// 07/11 sweep: /uu-dai asked for hundreds of variant ids in one URL (431); they now go in parts under the API limit.
describe("idChunks", () => {
	it("keeps a short list in one part", () => {
		expect(idChunks(["nhanh-1", "nhanh-2"])).toEqual([["nhanh-1", "nhanh-2"]]);
	});
	it("splits a long list into parts under the limit, keeping every id once and in order", () => {
		const ids = Array.from({ length: 1200 }, (_, i) => `nhanh-${1000 + i}`);
		const parts = idChunks(ids);
		expect(parts.length).toBeGreaterThan(1);
		for (const part of parts) {
			expect(JSON.stringify(part).length).toBeLessThanOrEqual(3800);
			expect(part.length).toBeLessThanOrEqual(30);
		}
		expect(parts.flat()).toEqual(ids);
	});
	it("returns no part for no ids", () => {
		expect(idChunks([])).toEqual([]);
	});
});
