import { describe, expect, it } from "vitest";
import { createCommerce } from "../src/server/commerce/service";
import {
	catalogSchema,
	productSchema,
	categoriesSchema,
	parseCommerceResponse,
	PublicApiError,
} from "../src/features/commerce/contracts";

const api = createCommerce({
	mode: "fixture",
	deployment: "staging",
	origin: "http://127.0.0.1:4175",
	dataDir: "/tmp/elimaz-contract-only",
});
describe("public commerce boundary", () => {
	it("accepts actual API products including missing-media models without inventing variants", () => {
		expect(catalogSchema.parse(api.catalog()).items).toHaveLength(9);
		expect(productSchema.parse(api.product("chan-vay-chu-a-xoe")).code).toBe(
			"ECV26.002",
		);
		expect(categoriesSchema.parse(api.categories())).toHaveLength(4);
		expect(
			productSchema.parse(api.product("bo-do-ngu-cao-cap")).variants,
		).toEqual([]);
	});
	it("rejects internal fields and malformed money at client boundary", () => {
		const product = api.product("chan-vay-chu-a-xoe");
		expect(() =>
			productSchema.parse({ ...product, accessToken: "should-never-reach-UI" }),
		).toThrow();
		expect(() =>
			productSchema.parse({
				...product,
				variants: [{ ...product.variants[0], unitPrice: -1 }],
			}),
		).toThrow();
	});
	it("distinguishes backend errors, invalid responses and valid empty catalog", () => {
		expect(() =>
			parseCommerceResponse(
				{ error: { code: "CRM_UNAVAILABLE", requestId: "test" } },
				catalogSchema,
			),
		).toThrow(PublicApiError);
		expect(() =>
			parseCommerceResponse({ data: { items: [] } }, catalogSchema),
		).toThrow(/INVALID_RESPONSE/);
		expect(
			parseCommerceResponse(
				{
					data: { items: [], total: 0, next: null },
					meta: { source: "fixture" },
				},
				catalogSchema,
			).items,
		).toEqual([]);
	});
});
