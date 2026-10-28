import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	catalogFiltersFromSearch,
	catalogSearch,
	hasLegacyParams,
	specFilterOf,
} from "../src/features/catalog/filters";
import {
	matchesSpecs,
	type ProductSpec,
	specKey,
	specOptions,
} from "../src/features/catalog/specs";
import { specsOf } from "../src/server/catalog/nhanh-projection";
import {
	defaultSpecSettings,
	displaySpecs,
	saveSpecSettings,
	specSettings,
} from "../src/server/catalog/spec-settings";
import { createCommerce } from "../src/server/commerce/service";

const spec = (name: string, ...values: string[]): ProductSpec => ({
	key: specKey(name),
	name,
	values,
});

describe("specifications from Nhanh attributes", () => {
	it("takes the parent's attributes, else the SKUs', without colour and size, in Nhanh's order", () => {
		const parent = {
			attributes: [
				{ name: "Kiểu cổ", value: "Cổ đức", order: 4 },
				{ name: "Màu sắc", value: "BE", order: 1 },
				{ name: "Chất liệu", value: "Linen", order: 3 },
			],
		};
		expect(specsOf(parent, [])).toEqual([
			spec("Chất liệu", "Linen"),
			spec("Kiểu cổ", "Cổ đức"),
		]);
		const skus = [
			{
				attributes: [
					{ name: "Kích thước", value: "S" },
					{ name: "Chất liệu", value: "Linen" },
				],
			},
			{ attributes: [{ name: "Chất liệu", value: "Tơ Hàn" }] },
			{ attributes: [{ name: "chất liệu", value: "linen" }] },
		];
		expect(specsOf({ attributes: [] }, skus)).toEqual([
			spec("Chất liệu", "Linen", "Tơ Hàn"),
		]);
		expect(specsOf({}, [{ attributes: null }])).toEqual([]);
	});
	it("matches every chosen attribute, any of its chosen values", () => {
		const p = {
			specs: [spec("Chất liệu", "Linen", "Tơ Hàn"), spec("Kiểu cổ", "Cổ đức")],
		};
		expect(matchesSpecs(p, {})).toBe(true);
		expect(matchesSpecs(p, { "chat-lieu": ["to-han", "kate"] })).toBe(true);
		expect(
			matchesSpecs(p, { "chat-lieu": ["linen"], "kieu-co": ["co-sen"] }),
		).toBe(false);
		expect(matchesSpecs({}, { "chat-lieu": ["linen"] })).toBe(false);
	});
	it("offers an attribute once it has two values, most common first, skipping excluded ones", () => {
		const products = [
			{ specs: [spec("Chất liệu", "Linen"), spec("Kiểu cổ", "Cổ đức")] },
			{ specs: [spec("Chất liệu", "Linen"), spec("Kiểu cổ", "Cổ đức")] },
			{ specs: [{ ...spec("Chất liệu", "Kate"), noFilter: true as const }] },
			{ specs: [spec("Chất liệu", "Tơ Hàn")] },
		];
		expect(specOptions(products)).toEqual([
			{
				key: "chat-lieu",
				name: "Chất liệu",
				values: [
					{ value: "Linen", key: "linen", count: 2 },
					{ value: "Tơ Hàn", key: "to-han", count: 1 },
				],
			},
		]);
	});
});

describe("attribute filters in the URL", () => {
	it("reads tt.* parameters and writes them back unchanged", () => {
		const search = new URLSearchParams(
			"categoryId=test-shirts&tt.chat-lieu=linen,to-han&tt.kieu-co=co-duc&sort=price-asc",
		);
		const f = catalogFiltersFromSearch(search);
		expect(f.specs).toEqual({
			"chat-lieu": "linen,to-han",
			"kieu-co": "co-duc",
		});
		expect(specFilterOf(f)).toEqual({
			"chat-lieu": ["linen", "to-han"],
			"kieu-co": ["co-duc"],
		});
		expect(catalogFiltersFromSearch(catalogSearch(f))).toEqual(f);
	});
	it("turns old links (?form=Cổ sen) into the attribute filter", () => {
		const old = new URLSearchParams("form=Cổ sen");
		expect(hasLegacyParams(old)).toBe(true);
		expect(catalogSearch(catalogFiltersFromSearch(old)).toString()).toBe(
			"tt.kieu-dang=co-sen",
		);
	});
	it("refuses keys and values that are not URL slugs", () => {
		for (const bad of ["tt.Chất=x", "tt.chat-lieu=Lin en", "unknown=1"])
			expect(() =>
				catalogFiltersFromSearch(new URLSearchParams(bad)),
			).toThrow();
	});
});

describe("display settings (admin)", () => {
	const product = {
		name: "Sơ mi dài tay cổ đức",
		specs: [spec("Chất liệu", "Linen"), spec("Kiểu cổ", "Cổ đức")],
	};
	it("shows Nhanh's specifications as they are until staff configure them", () => {
		expect(displaySpecs(product, defaultSpecSettings)).toEqual(product.specs);
	});
	it("renames, reorders, hides and removes from filters as configured", () => {
		const settings = {
			...defaultSpecSettings,
			specs: [
				{ key: "kieu-co", label: "Cổ áo", show: true, filter: false },
				{ key: "chat-lieu", label: "", show: false, filter: true },
			],
		};
		expect(displaySpecs(product, settings)).toEqual([
			{ ...spec("Kiểu cổ", "Cổ đức"), name: "Cổ áo", noFilter: true },
			{ ...spec("Chất liệu", "Linen"), hidden: true },
		]);
	});
	it("falls back to Kiểu dáng from the name only for products without specifications, and can be turned off", () => {
		const bare = { name: "Sơ mi dài tay cổ đức" };
		expect(displaySpecs(bare, defaultSpecSettings)).toEqual([
			spec("Kiểu dáng", "Dài tay", "Cổ đức"),
		]);
		expect(
			displaySpecs(bare, { ...defaultSpecSettings, nameStyles: false }),
		).toEqual([]);
	});
	it("saves with a revision and refuses a stale save", async () => {
		const dir = await mkdtemp(join(tmpdir(), "elimaz-specs-"));
		expect(specSettings(dir)).toEqual(defaultSpecSettings);
		const saved = saveSpecSettings(
			dir,
			{
				revision: 0,
				nameStyles: false,
				specs: [{ key: "chat-lieu", label: "Vải", show: true, filter: true }],
			},
			"staff",
		);
		expect(saved.revision).toBe(1);
		expect(specSettings(dir)).toMatchObject({
			revision: 1,
			nameStyles: false,
			specs: [{ key: "chat-lieu", label: "Vải" }],
		});
		expect(() =>
			saveSpecSettings(dir, { revision: 0, specs: [] }, "staff"),
		).toThrow("REVISION_CONFLICT");
		expect(() =>
			saveSpecSettings(
				dir,
				{ revision: 1, specs: [{ key: "Chất liệu" }] },
				"staff",
			),
		).toThrow("INVALID_INPUT");
	});
});

describe("catalogue query with attribute filters", () => {
	it("filters inside the paged query: the cursor carries on and a changed filter is refused", async () => {
		const api = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir: await mkdtemp(join(tmpdir(), "elimaz-specs-")),
		});
		const filter = { specs: { "kieu-co": "co-duc" }, size: 1 };
		const first = api.catalog(filter);
		expect(first.total).toBe(2);
		expect(first.items[0].specs?.find((s) => s.key === "kieu-co")).toBeTruthy();
		const second = api.catalog({ ...filter, cursor: first.next ?? undefined });
		expect(second.items).toHaveLength(1);
		expect(second.items[0].id).not.toBe(first.items[0].id);
		expect(() =>
			api.catalog({
				specs: { "kieu-co": "co-sen" },
				size: 1,
				cursor: first.next ?? undefined,
			}),
		).toThrow("INVALID_INPUT");
		// A product without specifications shows Kiểu dáng read from its name, filterable like the rest.
		expect(
			api
				.catalog({ specs: { "kieu-dang": "co-sen" } })
				.items.map((p) => p.slug),
		).toContain("so-mi-co-sen-mau-be");
	});
});
