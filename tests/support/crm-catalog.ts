// CRM web catalogue samples for storefront tests (Task 211, M5-28): products in the shape of the CRM contract
// (WebProduct), deterministic ids so golden files stay stable.
import type { CrmSchemas } from "../../src/server/crm/client";

type WebProduct = CrmSchemas["WebProduct"];
type WebVariant = CrmSchemas["WebVariant"];

const uuid = (kind: number, n: number) =>
	`00000000-0000-4000-${(0x8000 + kind).toString(16)}-${n.toString(16).padStart(12, "0")}`;
export const productId = (n: number) => uuid(1, n);
export const variantId = (n: number, k: number) => uuid(2, n * 10 + k);
export const categoryId = (n: number) => uuid(3, n);
export const SELLER = uuid(4, 1);
export const FILES = "https://files.crm.test/img";

export const imageOf = (
	position: number,
	name: string,
	color?: string,
): CrmSchemas["WebImage"] => ({
	position,
	...(color ? { color } : {}),
	variants: [
		{ width: 400, format: "webp", url: `${FILES}/${name}-400.webp` },
		{ width: 1200, format: "jpeg", url: `${FILES}/${name}-1200.jpg` },
		{ width: 1200, format: "webp", url: `${FILES}/${name}-1200.webp` },
		{ width: 800, format: "webp", url: `${FILES}/${name}-800.webp` },
	],
});

export function crmVariant(
	n: number,
	k: number,
	o: Partial<WebVariant> = {},
): WebVariant {
	const colors = ["Đen", "Trắng"];
	const sizes = ["S", "M", "L"];
	const color = colors[k % 2];
	const size = sizes[k % 3];
	return {
		id: variantId(n, k),
		sku: `ECV${n}-${color}-${size}`,
		barcode: `893${String(n * 10 + k).padStart(10, "0")}`,
		color,
		size,
		price: 450_000,
		status: "active",
		sellable: true,
		available: true,
		...o,
	};
}

export function crmProduct(n: number, o: Partial<WebProduct> = {}): WebProduct {
	return {
		id: productId(n),
		sellerId: SELLER,
		code: `ECV${n}`,
		name: `Váy công sở ${n}`,
		shortDescription: "Chất liệu thoáng mát.\nDáng suông dễ mặc.",
		articleHtml: "<p>Bài viết</p>",
		status: "active",
		categoryIds: [categoryId(2)],
		tags: [],
		attributes: [],
		images: [imageOf(0, `p${n}`)],
		variants: [crmVariant(n, 0), crmVariant(n, 1), crmVariant(n, 2)],
		updatedAt: "2026-11-20T03:00:00Z",
		version: 1,
		...o,
	};
}

export const sampleTaxonomy: CrmSchemas["WebTaxonomy"] = {
	categories: [
		{
			id: categoryId(1),
			name: "Váy đầm",
			slug: "vay-dam",
			depth: 0,
			position: 1,
		},
		{
			id: categoryId(2),
			parentId: categoryId(1),
			name: "Váy công sở",
			slug: "vay-cong-so",
			depth: 1,
			position: 1,
		},
		{
			id: categoryId(3),
			name: "Áo khoác",
			slug: "ao-khoac",
			depth: 0,
			position: 2,
		},
	],
	attributes: [],
	tags: [],
};

export const sampleLocations: CrmSchemas["WebLocations"] = {
	provinces: [
		{
			code: "01",
			name: "Thành phố Hà Nội",
			wards: [
				{ code: "00004", name: "Phường Ba Đình" },
				{ code: "00008", name: "Phường Ngọc Hà" },
			],
		},
		{
			code: "79",
			name: "Thành phố Hồ Chí Minh",
			wards: [{ code: "26734", name: "Phường Sài Gòn" }],
		},
	],
};
