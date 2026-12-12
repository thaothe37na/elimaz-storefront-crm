import { describe, expect, it } from "vitest";
import type { PublicProduct } from "../src/features/commerce/contracts";
import {
	breadcrumbJsonLd,
	categoryTrail,
	clip,
	jsonLdText,
	listingCanonical,
	listingMeta,
	productDescription,
	productJsonLd,
	siteJsonLd,
	siteOrigin,
} from "../src/features/seo/seo";

const origin = "https://elimaz.com.vn";
const variant = (
	id: string,
	color: string,
	size: string,
	extra: Partial<PublicProduct["variants"][number]> = {},
) => ({ id, color, size, unitPrice: 349000, available: 3, ...extra });
const product = (extra: Partial<PublicProduct> = {}): PublicProduct => ({
	id: "p1",
	slug: "ea27-007-so-mi-dai-tay-soi-tre-nu-2920",
	name: "Sơ mi dài tay sợi tre nữ",
	code: "EA27.007",
	categoryId: "c-somi",
	mediaStatus: "AVAILABLE",
	variants: [
		variant("v1", "HỒNG", "S"),
		variant("v2", "HỒNG", "M"),
		variant("v3", "TRẮNG", "L"),
	],
	galleryByColor: {
		HỒNG: [
			{ url: "https://pos.nvncdn.com/a-hong-1.png", alt: "Hồng 1" },
			{ url: "https://pos.nvncdn.com/a-hong-2.png", alt: "Hồng 2" },
			{ url: "https://pos.nvncdn.com/a-hong-3.png", alt: "Hồng 3" },
		],
		TRẮNG: [{ url: "/media/trang.png", alt: "Trắng" }],
	},
	...extra,
});

describe("clip", () => {
	it("keeps short text and cuts long text at a word with an ellipsis", () => {
		expect(clip("  Sơ mi   nữ  ")).toBe("Sơ mi nữ");
		const long = "chữ ".repeat(80);
		const out = clip(long);
		expect(out.length).toBeLessThanOrEqual(158);
		expect(out.endsWith("chữ…")).toBe(true);
	});
	it("adds no ellipsis after a full stop", () => {
		const out = clip(`${"Câu đầy đủ. ".repeat(13)}Câu sau rất dài`);
		expect(out.endsWith(".")).toBe(true);
		expect(out).not.toContain("…");
	});
});

describe("productDescription", () => {
	it("leads with name, code, price, colours and sizes", () => {
		expect(productDescription(product())).toBe(
			"Sơ mi dài tay sợi tre nữ ELIMAZ (mã EA27.007): giá 349.000 ₫, màu Hồng, Trắng, size S, M, L. Thời trang công sở nữ, giao toàn quốc.",
		);
	});
	it("says 'giá từ' with the lowest price when prices differ", () => {
		const p = product({
			variants: [
				variant("v1", "ĐEN", "S"),
				variant("v2", "ĐEN", "XL", { unitPrice: 399000 }),
			],
		});
		expect(productDescription(p)).toContain("giá từ 349.000 ₫");
	});
	it("leaves the price out during a sale, so Google never keeps a sale price after it ends", () => {
		const p = product({
			variants: [
				variant("v1", "ĐEN", "S", { saleUnitPrice: 244300 }),
				variant("v2", "ĐEN", "M"),
			],
		});
		const d = productDescription(p);
		expect(d).not.toMatch(/giá|244\.300|349\.000/);
		expect(d).toBe(
			"Sơ mi dài tay sợi tre nữ ELIMAZ (mã EA27.007): màu Đen, size S, M. Thời trang công sở nữ, giao toàn quốc.",
		);
	});
	it("names the same brand as the product page and the Product data", () => {
		expect(productDescription(product({ brand: "VU Design" }))).toMatch(
			/^Sơ mi dài tay sợi tre nữ VU Design \(mã EA27\.007\)/,
		);
	});
	it("shows a size range for many sizes and only sizes in stock", () => {
		const p = product({
			variants: ["S", "M", "L", "XL", "XXL"]
				.map((s, i) => variant("v" + i, "ĐEN", s))
				.concat(variant("vx", "XANH", "3XL", { available: 0 })),
		});
		const d = productDescription(p);
		expect(d).toContain("size S–XXL");
		expect(d).not.toContain("Xanh");
	});
	it("adds the first real line of the Nhanh description and stays within Google's length", () => {
		const p = product({
			description: [
				"Mới",
				"CHẤT LIỆU SỢI TRE – mềm, mát, thấm hút tốt, phù hợp mặc cả ngày ở văn phòng; form suông nhẹ che khuyết điểm, dễ phối với quần âu hoặc chân váy.",
			],
		});
		const d = productDescription(p);
		expect(d).toContain("CHẤT LIỆU SỢI TRE");
		expect(d.length).toBeLessThanOrEqual(158);
		expect(d.startsWith("Sơ mi dài tay sợi tre nữ ELIMAZ (mã EA27.007)")).toBe(
			true,
		);
	});
	it("handles a very long product name", () => {
		const p = product({
			name: "Set bộ nữ công sở xanh navy áo tay ngắn chiết eo đính cúc phối chân váy xòe dài cao cấp thanh lịch",
		});
		const d = productDescription({
			...p,
			description: ["Chất liệu chéo Ý thanh lịch, đứng form, bề mặt mềm mịn."],
		});
		expect(d.length).toBeLessThanOrEqual(158);
		// No half sentence of description glued on after the facts ("XXL.…").
		expect(d).not.toContain(".…");
		expect(d).not.toContain("Chất liệu");
	});
});

describe("listingCanonical", () => {
	it("keeps only the category or the list, dropping filters, sort and paging", () => {
		expect(
			listingCanonical({
				categoryId: "nhanh-cat-5",
				color: "Đen",
				sort: "price-asc",
				cursor: "abc",
			} as never),
		).toBe("/san-pham?categoryId=nhanh-cat-5");
		expect(
			listingCanonical({ collection: "moi", variantSize: "M" } as never),
		).toBe("/san-pham?collection=moi");
		expect(listingCanonical({ q: "sơ mi" })).toBe("/san-pham");
		expect(listingCanonical({})).toBe("/san-pham");
	});
	it("keeps a list narrowed to a category as its own page, list first", () => {
		expect(
			listingCanonical({ categoryId: "nhanh-cat-1", collection: "moi" }),
		).toBe("/san-pham?collection=moi&categoryId=nhanh-cat-1");
	});
});

describe("listingMeta", () => {
	it("office categories: keyword title, count and lowest list price", () => {
		expect(
			listingMeta({
				name: "Sơ mi nữ",
				count: 80,
				lowestListPrice: 279000,
				kinds: [],
			}),
		).toEqual({
			title: "Sơ mi nữ – Thời trang công sở nữ · ELIMAZ",
			description:
				"Sơ mi nữ ELIMAZ: 80 mẫu, giá từ 279.000 ₫. Thời trang công sở nữ cho dân văn phòng và giáo viên, mẫu mới mỗi tuần, giao toàn quốc.",
		});
	});
	it("home wear and sleepwear are not called office wear", () => {
		for (const name of ["Đẹp ở nhà", "Đồ ngủ", "Đồ mặc nhà"]) {
			const meta = listingMeta({ name, count: 5, kinds: [] });
			expect(meta.title).toBe(`${name} – Thời trang nữ · ELIMAZ`);
			expect(meta.description).not.toMatch(/công sở|văn phòng/);
		}
	});
	it("the whole catalogue lists the top categories; an empty list gives no price", () => {
		const all = listingMeta({
			count: 131,
			lowestListPrice: 199000,
			kinds: ["Áo nữ", "Quần nữ", "Set Bộ"],
		});
		expect(all.title).toBe("Tất cả sản phẩm – Thời trang công sở nữ · ELIMAZ");
		expect(all.description).toContain(
			"131 mẫu áo nữ, quần nữ, set bộ, giá từ 199.000 ₫",
		);
		expect(
			listingMeta({ name: "Váy", count: 0, lowestListPrice: 1, kinds: [] })
				.description,
		).not.toContain("giá từ");
	});
});

describe("productJsonLd", () => {
	it("gives one Offer with price, currency, stock and absolute photos", () => {
		const ld = productJsonLd(product(), { origin, categoryName: "Sơ mi nữ" });
		expect(ld).toMatchObject({
			"@type": "Product",
			name: "Sơ mi dài tay sợi tre nữ",
			url: `${origin}/san-pham/ea27-007-so-mi-dai-tay-soi-tre-nu-2920`,
			sku: "EA27.007",
			brand: { "@type": "Brand", name: "ELIMAZ" },
			category: "Sơ mi nữ",
			color: "Hồng, Trắng",
			offers: {
				"@type": "Offer",
				price: 349000,
				priceCurrency: "VND",
				availability: "https://schema.org/InStock",
			},
		});
		// Two photos per colour, relative ones made absolute.
		expect(ld.image).toEqual([
			"https://pos.nvncdn.com/a-hong-1.png",
			"https://pos.nvncdn.com/a-hong-2.png",
			`${origin}/media/trang.png`,
		]);
	});
	it("uses AggregateOffer when variant prices differ and marks a sold-out model OutOfStock", () => {
		const ld = productJsonLd(
			product({
				variants: [
					variant("v1", "ĐEN", "S", { available: 0 }),
					variant("v2", "ĐEN", "XL", { unitPrice: 399000, available: 0 }),
				],
			}),
			{ origin },
		);
		expect(ld.offers).toMatchObject({
			"@type": "AggregateOffer",
			lowPrice: 349000,
			highPrice: 399000,
			availability: "https://schema.org/OutOfStock",
		});
	});
	it("states the sale price and until when it runs", () => {
		const ld = productJsonLd(
			product({
				variants: [
					variant("v1", "ĐEN", "S", {
						saleUnitPrice: 244300,
						saleEndsAt: "2026-11-11T16:59:59.000Z",
					}),
				],
			}),
			{ origin },
		);
		expect(ld.offers).toMatchObject({
			price: 244300,
			priceValidUntil: "2026-11-11",
		});
	});
	it("leaves out an offer for a model with no variants", () => {
		expect(
			productJsonLd(product({ variants: [] }), { origin }),
		).not.toHaveProperty("offers");
	});
});

describe("breadcrumbs and site data", () => {
	it("builds the category trail parent first, as listing URLs", () => {
		const trail = categoryTrail(product(), [
			{ id: "c-ao", name: "Áo nữ" },
			{ id: "c-somi", name: "Sơ mi nữ", parentId: "c-ao" },
		]);
		expect(trail).toEqual([
			{ name: "Áo nữ", path: "/san-pham?categoryId=c-ao" },
			{ name: "Sơ mi nữ", path: "/san-pham?categoryId=c-somi" },
		]);
		const ld = breadcrumbJsonLd(origin, trail);
		expect(ld.itemListElement.map((i) => [i.position, i.name, i.item])).toEqual(
			[
				[1, "Trang chủ", origin],
				[2, "Áo nữ", `${origin}/san-pham?categoryId=c-ao`],
				[3, "Sơ mi nữ", `${origin}/san-pham?categoryId=c-somi`],
			],
		);
	});
	it("describes the shop and its search, without empty contact fields", () => {
		const [org, site] = siteJsonLd({
			origin,
			sameAs: ["https://www.facebook.com/ElimazFashion/"],
		});
		expect(org).toMatchObject({
			"@type": "Organization",
			url: origin,
			logo: `${origin}/icon.png`,
		});
		expect(org).not.toHaveProperty("contactPoint");
		expect(JSON.stringify(site)).toContain(
			`${origin}/tim-kiem?q={search_term_string}`,
		);
	});
	it("takes the origin from SITE_URL without a trailing slash", () => {
		expect(siteOrigin({ SITE_URL: "https://elimaz.com.vn/" })).toBe(origin);
		expect(siteOrigin({ APP_ORIGIN: "http://127.0.0.1:4175" })).toBe(
			"http://127.0.0.1:4175",
		);
	});
	it("never lets a name close the script tag", () => {
		expect(jsonLdText({ name: "</script><b>" })).not.toContain("</script>");
	});
});

describe("a model not yet priced in Nhanh (0 ₫)", () => {
	it("states no price in the snippet and no offer in the Product data", () => {
		const p = product({
			variants: [variant("v1", "XANH", "S", { unitPrice: 0 })],
		});
		expect(productDescription(p)).not.toMatch(/giá|0 ₫/);
		expect(productJsonLd(p, { origin })).not.toHaveProperty("offers");
	});
});
