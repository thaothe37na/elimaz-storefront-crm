// CRM web catalogue → the website's product type (Task 211, M5-28): [WB02] (what shoppers see), [WB09] (variants
// that stopped selling are hidden and cannot be ordered).
import { describe, expect, it } from "vitest";
import {
	categoryId,
	crmProduct,
	crmVariant,
	FILES,
	imageOf,
	productId,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import { measureText } from "../../features/catalog/measure";
import { productSchema } from "../../features/commerce/contracts";
import {
	AVAILABLE_UNITS,
	articleLines,
	CRM_VARIANT_PREFIX,
	crmVariantView,
	mapCrmCatalog,
	mapCrmLocations,
	safeArticleHtml,
} from "./mapping";

const build = (
	products: ReturnType<typeof crmProduct>[],
	o: { sold?: { productId: string; variantId: string; sold: number }[] } = {},
) =>
	mapCrmCatalog(
		products,
		{ taxonomy: sampleTaxonomy, sold: o.sold ?? [] },
		{ requireImages: true },
	);

describe("mapCrmCatalog: one product", () => {
	it("sample product matches the golden file and the public product schema", async () => {
		const p = crmProduct(7, {
			name: "  Đầm suông cổ vuông  ",
			shortDescription:
				"Vải lụa mềm, không nhăn.\n\n  Dáng suông che bụng.  \nGiặt tay.",
			attributes: [
				{ name: "Xuất xứ", value: "Việt Nam", position: 1 },
				{ name: "Chất liệu", value: "Lụa", position: 2 },
				{ name: "Thương hiệu", value: "ELIMAZ", position: 3 },
				{ name: "Màu sắc", value: "Đen", position: 4 },
				{ name: "Kiểu cổ", value: "Cổ vuông", position: 0 },
			],
			images: [
				imageOf(1, "chung"),
				imageOf(0, "den", "Đen"),
				{ position: 2, variants: [] },
			],
			variants: [
				crmVariant(7, 0, { weightGrams: 300 }),
				crmVariant(7, 1, { available: false, weightGrams: 350 }),
				crmVariant(7, 2, { status: "discontinued", sellable: false }),
				crmVariant(7, 3, { sellable: false }),
			],
		});
		const catalog = build([p], {
			sold: [
				{ productId: productId(7), variantId: variantId(7, 0), sold: 4 },
				{ productId: productId(7), variantId: variantId(7, 1), sold: 2 },
				{ productId: productId(7), variantId: variantId(7, 2), sold: 9 },
			],
		});
		expect(catalog.products).toHaveLength(1);
		const { sourceModelId, ...shown } = catalog.products[0];
		expect(sourceModelId).toBe(productId(7));
		expect(productSchema.safeParse(shown).success).toBe(true);
		await expect(`${JSON.stringify(shown, null, 2)}\n`).toMatchFileSnapshot(
			"./__golden__/crm-product.json",
		);
	});

	it("draft and discontinued products are not listed", () => {
		const catalog = build([
			crmProduct(1, { status: "draft" }),
			crmProduct(2, { status: "discontinued" }),
			crmProduct(3),
		]);
		expect(catalog.products.map((p) => p.sourceModelId)).toEqual([
			productId(3),
		]);
	});

	it("a discontinued or unsellable variant is hidden; a product with none left is not listed [WB09]", () => {
		const catalog = build([
			crmProduct(1, {
				variants: [
					crmVariant(1, 0, { status: "discontinued", sellable: false }),
					crmVariant(1, 1),
					crmVariant(1, 2, { sellable: false }),
				],
			}),
			crmProduct(2, {
				variants: [
					crmVariant(2, 0, { status: "discontinued", sellable: false }),
				],
			}),
		]);
		expect(catalog.products).toHaveLength(1);
		expect(catalog.products[0].variants.map((v) => v.id)).toEqual([
			CRM_VARIANT_PREFIX + variantId(1, 1),
		]);
	});

	it("sold-out variants stay listed with 0; in stock reads as the per-line maximum (the CRM only says yes/no)", () => {
		const catalog = build([
			crmProduct(1, {
				variants: [crmVariant(1, 0, { available: false }), crmVariant(1, 1)],
			}),
		]);
		expect(catalog.products[0].variants.map((v) => v.available)).toEqual([
			0,
			AVAILABLE_UNITS,
		]);
	});

	it("few left: the CRM's count (lowStockQuantity 1–3, Task 676) is the variant's stock; absent, null or out of range is no count", () => {
		const catalog = build([
			crmProduct(1, {
				variants: [
					crmVariant(1, 0, { lowStockQuantity: 2 }),
					crmVariant(1, 1, { lowStockQuantity: null }),
					crmVariant(1, 2, { lowStockQuantity: 7 }),
					crmVariant(1, 3, { available: false, lowStockQuantity: 1 }),
				],
			}),
		]);
		expect(catalog.products[0].variants.map((v) => v.available)).toEqual([
			2,
			AVAILABLE_UNITS,
			AVAILABLE_UNITS,
			0,
		]);
	});

	it("photos: largest width of each image, colour photos first for their colour, shared photos for the others", () => {
		const catalog = build([
			crmProduct(1, {
				images: [
					imageOf(2, "chung-2"),
					imageOf(0, "den", "Đen"),
					imageOf(1, "chung-1"),
				],
			}),
		]);
		const g = catalog.products[0].galleryByColor;
		expect(g["Đen"].map((x) => x.url)).toEqual([`${FILES}/den-1200.webp`]);
		expect(g["Trắng"].map((x) => x.url)).toEqual([
			`${FILES}/chung-1-1200.webp`,
			`${FILES}/chung-2-1200.webp`,
		]);
		expect(g["Trắng"][0].alt).toBe("Váy công sở 1 · Trắng");
	});

	it("a product with no processed photo is not listed (owner 22/10), unless images are not required", () => {
		const p = crmProduct(1, { images: [{ position: 0, variants: [] }] });
		expect(build([p]).products).toHaveLength(0);
		const all = mapCrmCatalog(
			[p],
			{ taxonomy: sampleTaxonomy, sold: [] },
			{ requireImages: false },
		);
		expect(all.products[0].mediaStatus).toBe("MISSING");
	});

	it("photo URLs that are not https are dropped", () => {
		const catalog = build([
			crmProduct(1, {
				images: [
					{
						position: 0,
						variants: [
							{ width: 2000, format: "webp", url: "javascript:alert(1)" },
							{ width: 800, format: "webp", url: `${FILES}/ok-800.webp` },
						],
					},
				],
			}),
		]);
		expect(catalog.products[0].galleryByColor["Đen"][0].url).toBe(
			`${FILES}/ok-800.webp`,
		);
	});
});

describe("mapCrmCatalog: catalogue", () => {
	it("categories: used ones listed with their parent, the rest upcoming; product goes to its deepest category", () => {
		const catalog = build([
			crmProduct(1, { categoryIds: [categoryId(1), categoryId(2)] }),
		]);
		expect(catalog.products[0].categoryId).toBe(`crm-cat-${categoryId(2)}`);
		expect(catalog.categories).toEqual([
			{ id: `crm-cat-${categoryId(1)}`, name: "Váy đầm" },
			{
				id: `crm-cat-${categoryId(2)}`,
				name: "Váy công sở",
				parentId: `crm-cat-${categoryId(1)}`,
			},
		]);
		expect(catalog.upcoming).toEqual([
			{ id: `crm-cat-${categoryId(3)}`, name: "Áo khoác" },
		]);
	});

	it("slugs come from name and code and stay unique", () => {
		const catalog = build([
			crmProduct(1, { name: "Áo sơ mi", code: "SM01" }),
			crmProduct(2, { name: "Áo sơ mi", code: "SM01" }),
		]);
		const slugs = catalog.products.map((p) => p.slug);
		expect(slugs[0]).toBe("ao-so-mi-sm01");
		expect(new Set(slugs).size).toBe(2);
	});

	const shown = (shortDescription: string, articleHtml: string) => {
		const c = build([crmProduct(1, { shortDescription, articleHtml })]);
		const p = c.products[0];
		return { points: p.description, article: c.articles.get(p.id) };
	};

	it("a plain article joins «Mô tả ngắn» as points, without repeats (as before the CRM)", () => {
		expect(
			shown(
				"[TEST] Mô tả ngắn\nCHẤT LIỆU ĐŨI",
				"<p>Bài viết</p><p>chất liệu đũi</p><p>Form suông<br>Dễ phối</p><ul><li>Giặt tay</li></ul>",
			),
		).toEqual({
			points: [
				"[TEST] Mô tả ngắn",
				"CHẤT LIỆU ĐŨI",
				"Bài viết",
				"Form suông",
				"Dễ phối",
				"Giặt tay",
			],
			article: undefined,
		});
		expect(shown("", "<p>Chỉ có bài viết</p>").points).toEqual([
			"Chỉ có bài viết",
		]);
		expect(shown("Chỉ mô tả", "").points).toEqual(["Chỉ mô tả"]);
		expect(shown("", "")).toEqual({ points: undefined, article: undefined });
	});

	it("points read escaped characters back once, as text", () => {
		expect(
			shown("", "<p>A &amp; B &lt;b&gt; &#34;c&#34; &#x27;d&#x27; &amp;lt;</p>")
				.points,
		).toEqual([`A & B <b> "c" 'd' &lt;`]);
	});

	it.each([
		["a heading", "<h2>Chất liệu</h2><p>Mềm</p>"],
		[
			"a photo",
			`<p>Mềm</p><figure><picture><img src="${FILES}/a.jpg" alt="Ảnh"></picture><figcaption>Ảnh</figcaption></figure>`,
		],
		["a long paragraph", `<p>${"a".repeat(201)}</p>`],
		["too many lines", "<p>x</p>".repeat(20)],
	])(
		"an article with %s keeps its own form, whole, outside the public product",
		(_, html) => {
			const c = build([
				crmProduct(1, { shortDescription: "Ngắn", articleHtml: html }),
			]);
			const { sourceModelId: _id, ...p } = c.products[0];
			expect(p.description).toEqual(["Ngắn"]);
			expect(c.articles.get(p.id)).toBe(html);
			expect(productSchema.safeParse(p).success).toBe(true);
		},
	);

	it("at most 20 points of 1000 characters; a refused article shows nowhere", () => {
		const { points } = shown(
			[..."x".repeat(30)].map((x, i) => x + i + "a".repeat(1500)).join("\n"),
			"",
		);
		expect(points).toHaveLength(20);
		expect(points?.[0]).toHaveLength(1000);
		const refused = build([
			crmProduct(1, {
				shortDescription: "Ngắn",
				articleHtml: "<h2>x</h2><script>alert(1)</script>",
			}),
		]);
		expect(refused.products[0].description).toEqual(["Ngắn"]);
		expect(refused.articles.size).toBe(0);
		expect(refused.refusedArticles).toEqual([crmProduct(1).code]);
	});

	it("articleLines: photos and captions left out", () => {
		expect(
			articleLines(
				`<h2>A</h2><figure><picture><img src="${FILES}/a.jpg" alt="Ảnh"></picture><figcaption>Chú thích</figcaption></figure><p>B</p>`,
			),
		).toEqual(["A", "B"]);
	});
});

describe("safeArticleHtml: an article the CRM never builds is refused", () => {
	it("an escaped <script> stays text", () => {
		const html = "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>";
		expect(safeArticleHtml(html)).toBe(html);
	});

	it("a <picture> with srcset is kept exactly (R12)", () => {
		const html = `<figure><picture><source type="image/webp" srcset="${FILES}/a-400.webp 400w, ${FILES}/a-800.webp 800w"><img src="${FILES}/a-800.jpg" alt="Ảnh" loading="lazy"></picture></figure>`;
		expect(safeArticleHtml(html)).toBe(html);
	});

	it.each([
		"<p>x</p><script>alert(1)</script>",
		"<p>x</p><SCRIPT src=//evil></SCRIPT>",
		'<img src="x" onerror="alert(1)">',
		'<a href="javascript:alert(1)">x</a>',
		'<iframe src="https://evil"></iframe>',
		'<p style="background:url(x)">x</p>',
		"<img/onerror=alert(1) src=x>",
		'<a href="jav&#x61;script:alert(1)">x</a>',
		'<a href="jav&#97;script:alert(1)">x</a>',
		'<a href="java\tscript:alert(1)">x</a>',
		'<a href="java&Tab;script:alert(1)">x</a>',
		'<a href=" JaVaScRiPt:alert(1)">x</a>',
	])("anything a correct CRM never sends empties the article: %s", (html) => {
		expect(safeArticleHtml(html)).toBe("");
	});
});

describe("mapCrmCatalog: measureCm (CRM Task 516) → the same «Số đo sản phẩm» row as before the CRM", () => {
	const measured = (measureCm: unknown) =>
		build([
			crmProduct(1, { measureCm } as Partial<ReturnType<typeof crmProduct>>),
		]).products[0];

	it.each([
		// The two fixture products the e2e product-measure spec reads (the fixture gives the same text).
		[{ length: 88, width: 20 }, "Dài 88 cm · Rộng 20 cm"],
		[{ length: 30, width: 25, height: 3 }, "Dài 30 cm · Rộng 25 cm · Cao 3 cm"],
		[{ height: 1000 }, "Cao 1.000 cm"],
		[{ width: 1 }, "Rộng 1 cm"],
		// CRM Task 517: one decimal place, shown with the Vietnamese comma.
		[{ length: 72.5, height: 0.5 }, "Dài 72,5 cm · Cao 0,5 cm"],
	])("%j → %s, valid for the public product schema", (m, text) => {
		const p = measured(m);
		expect(p.measureCm).toEqual(m);
		const { sourceModelId: _, ...shown } = p;
		expect(productSchema.safeParse(shown).success).toBe(true);
		// measureText keeps "label value cm" on one line with no-break spaces (the e2e spec compares the same way).
		expect(measureText(p.measureCm)?.replaceAll("\u00a0", " ")).toBe(text);
	});

	it.each([
		["absent", undefined],
		["empty object", {}],
	])("%s → no measureCm, no row (like the chân váy fixture)", (_, m) => {
		const p = measured(m);
		expect(p).not.toHaveProperty("measureCm");
		expect(measureText(p.measureCm)).toBeUndefined();
	});

	it("figures a correct CRM never sends are dropped one by one; unknown keys never reach the product", () => {
		const p = measured({
			length: 0,
			width: -5,
			height: 12,
			depth: 9,
		});
		expect(p.measureCm).toEqual({ height: 12 });
		const { sourceModelId: _, ...shown } = p;
		expect(productSchema.safeParse(shown).success).toBe(true);
		expect(
			measured({ length: Number.NaN, width: "20", height: null }),
		).not.toHaveProperty("measureCm");
	});

	it("measureCm does not depend on which variants are on sale", () => {
		const p = build([
			crmProduct(1, {
				measureCm: { length: 70 },
				variants: [
					crmVariant(1, 0, { status: "discontinued", sellable: false }),
					crmVariant(1, 1),
				],
			}),
		]).products[0];
		expect(p.measureCm).toEqual({ length: 70 });
	});
});

describe("crmVariantView: what checkout reads for one SKU", () => {
	it("sellable variant of a listed product", () => {
		const p = crmProduct(1, {
			variants: [crmVariant(1, 0, { weightGrams: 320, price: 399_000 })],
		});
		expect(crmVariantView(p, p.variants[0])).toEqual({
			color: "Đen",
			size: "S",
			unitPrice: 399_000,
			available: AVAILABLE_UNITS,
			publication: "SELLABLE",
			weightGrams: 320,
		});
	});

	it("discontinued, unsellable, or in a product not active → null (cannot be ordered) [WB09]", () => {
		const p = crmProduct(1, {
			variants: [
				crmVariant(1, 0, { status: "discontinued", sellable: false }),
				crmVariant(1, 1, { sellable: false }),
			],
		});
		expect(crmVariantView(p, p.variants[0])).toBeNull();
		expect(crmVariantView(p, p.variants[1])).toBeNull();
		const draft = crmProduct(2, { status: "draft" });
		expect(crmVariantView(draft, draft.variants[0])).toBeNull();
	});

	it("discontinued wins even if the CRM still says sellable (list and checkout) [WB09]", () => {
		const p = crmProduct(1, {
			variants: [
				crmVariant(1, 0, { status: "discontinued", sellable: true }),
				crmVariant(1, 1),
			],
		});
		expect(crmVariantView(p, p.variants[0])).toBeNull();
		expect(build([p]).products[0].variants.map((v) => v.id)).toEqual([
			CRM_VARIANT_PREFIX + variantId(1, 1),
		]);
	});
});

describe("mapCrmLocations", () => {
	it("numeric province and ward codes become the ids the checkout form sends", () => {
		const l = mapCrmLocations(sampleLocations);
		expect(l.provinces).toEqual([
			{ id: 1, parentId: null, name: "Thành phố Hà Nội" },
			{ id: 79, parentId: null, name: "Thành phố Hồ Chí Minh" },
		]);
		expect(l.wards.get(1)).toEqual([
			{ id: 4, parentId: 1, name: "Phường Ba Đình" },
			{ id: 8, parentId: 1, name: "Phường Ngọc Hà" },
		]);
		expect(l.code(1, 4)).toEqual({ provinceCode: "01", wardCode: "00004" });
		expect(l.code(79, 4)).toBeNull();
	});

	it("a code that is not a positive number is left out", () => {
		const l = mapCrmLocations({
			provinces: [
				{ code: "X1", name: "Lạ", wards: [] },
				{ code: "02", name: "Hà Giang", wards: [{ code: "abc", name: "Lạ" }] },
			],
		});
		expect(l.provinces.map((p) => p.id)).toEqual([2]);
		expect(l.wards.get(2)).toEqual([]);
	});
});
