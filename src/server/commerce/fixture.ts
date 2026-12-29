/**
 * Fixture catalogue for local development and tests only (createCommerce refuses fixture mode off localhost).
 * Fixture-only IDs, prices, stock and address codes; never live source mappings.
 */
import { type ProductSpec, specKey } from "../../features/catalog/specs";
export type Variant = {
	id: string;
	color: string;
	size: string;
	unitPrice: number;
	available: number;
};
export type Product = {
	id: string;
	slug: string;
	name: string;
	categoryId: string;
	variants: Variant[];
	mediaStatus: "AVAILABLE" | "MISSING";
	/** CRM "Xuất xứ" in live data; set on one fixture model so both product-page cases are tested. */
	origin?: string;
	/** CRM "Kích thước" (cm), only the figures staff entered. */
	measureCm?: { length?: number; width?: number; height?: number };
};
export const categories = [
	{ id: "test-shirts", name: "Sơ mi nữ" },
	{ id: "test-pants", name: "Quần dài nữ" },
	{ id: "test-skirts", name: "Chân váy nữ" },
	{ id: "test-nightwear", name: "Đồ mặc nhà và đồ ngủ nữ" },
];
// Categories that exist in the CRM but have nothing on sale yet.
export const upcomingCategories = [
	{ id: "test-dresses", name: "Đầm công sở nữ" },
	{ id: "test-vests", name: "Áo vest nữ" },
];
// Fixture-only IDs, prices, stock and address codes. Not live source mappings.
const baseProducts: Product[] = [
	{
		id: "test-skirt",
		slug: "chan-vay-chu-a-xoe",
		name: "Chân váy chữ A xòe",
		categoryId: "test-skirts",
		mediaStatus: "AVAILABLE",
		origin: "Việt Nam",
		variants: [
			{
				id: "test-skirt-navy-xl",
				color: "Xanh than",
				size: "XL",
				unitPrice: 499000,
				available: 3,
			},
			{
				id: "test-skirt-navy-l",
				color: "Xanh than",
				size: "L",
				unitPrice: 499000,
				available: 0,
			},
			{
				id: "test-skirt-black-m",
				color: "Đen",
				size: "M",
				unitPrice: 499000,
				available: 5,
			},
		],
	},
	{
		id: "test-shirt",
		slug: "so-mi-co-duc-dai-tay",
		name: "Sơ mi cổ đức dài tay",
		categoryId: "test-shirts",
		mediaStatus: "AVAILABLE",
		variants: [
			{
				id: "test-shirt-pink-m",
				color: "Hồng",
				size: "M",
				unitPrice: 399000,
				available: 5,
			},
			{
				id: "test-shirt-orange-l",
				color: "Cam",
				size: "L",
				unitPrice: 399000,
				available: 2,
			},
		],
	},
	{
		id: "test-pants",
		slug: "quan-suong-khoa-suon",
		name: "Quần suông khóa sườn",
		categoryId: "test-pants",
		mediaStatus: "AVAILABLE",
		// CRM "Kích thước" with length and width only, as staff enter trousers (owner 17/11).
		measureCm: { length: 88, width: 20 },
		variants: [
			{
				id: "test-pants-brown-m",
				color: "Nâu",
				size: "M",
				unitPrice: 499000,
				available: 4,
			},
		],
	},
	{
		id: "test-nightwear",
		slug: "bo-do-ngu-cao-cap",
		name: "Bộ đồ ngủ cao cấp",
		categoryId: "test-nightwear",
		// All three entered: all three show.
		measureCm: { length: 30, width: 25, height: 3 },
		mediaStatus: "MISSING",
		variants: [],
	},
];
/**
 * Owner 09/11/2026: the live shop has 199 models and several pages read only the newest 100, which tests never saw
 * with this short list. FIXTURE_EXTRA_PRODUCTS=N appends N newer filler models (tests only, see
 * playwright.scale.config.ts), so the models above sit past the first 100 exactly like older live products.
 */
const extraCount = Math.min(
	Math.max(Number(process.env.FIXTURE_EXTRA_PRODUCTS ?? 0) || 0, 0),
	400,
);
const extraCategories = ["test-shirts", "test-pants", "test-nightwear"];
export const products: Product[] = [
	...baseProducts,
	...Array.from(
		{ length: extraCount },
		(_, i): Product => ({
			id: `test-extra-${i + 1}`,
			slug: `mau-them-${i + 1}`,
			name: `Mẫu thêm số ${i + 1}`,
			categoryId: extraCategories[i % extraCategories.length],
			mediaStatus: "AVAILABLE",
			variants: [
				{
					id: `test-extra-${i + 1}-m`,
					color: "Trắng",
					size: "M",
					unitPrice: 299000,
					available: 5,
				},
			],
		}),
	),
];
// Additional staging models reuse the CRM-observed design catalog and local photos.
// IDs, quantity and availability below are fixture-only, never source inventory.
products.push(
	...[
		{
			id: "test-shirt-collar",
			slug: "so-mi-co-sen-mau-be",
			name: "Sơ mi cổ sen màu be",
			categoryId: "test-shirts",
			colors: ["Be"],
			unitPrice: 399000,
		},
		{
			id: "test-shirt-brown",
			slug: "so-mi-co-duc-mau-nau",
			name: "Sơ mi cổ đức màu nâu",
			categoryId: "test-shirts",
			colors: ["Nâu"],
			unitPrice: 399000,
		},
		{
			id: "test-shirt-147",
			slug: "so-mi-co-duc-ea26-147",
			name: "Sơ mi cổ đức EA26.147",
			categoryId: "test-shirts",
			colors: ["Xanh", "Vàng", "Cam"],
			unitPrice: 399000,
		},
		{
			id: "test-pants-plain",
			slug: "quan-suong-tron",
			name: "Quần suông trơn",
			categoryId: "test-pants",
			colors: ["Nâu", "Ghi", "Đen", "Trắng kem"],
			unitPrice: 499000,
		},
		{
			id: "test-skirt-long",
			slug: "chan-vay-dang-dai-cap-cao",
			name: "Chân váy dáng dài cạp cao",
			categoryId: "test-skirts",
			colors: ["Xanh than", "Đen"],
			unitPrice: 499000,
		},
	].map((model) => ({
		id: model.id,
		slug: model.slug,
		name: model.name,
		categoryId: model.categoryId,
		mediaStatus: "AVAILABLE" as const,
		variants: model.colors.flatMap((color, index) =>
			["S", "M", "L"].map((size) => ({
				id: `${model.id}-${index}-${size.toLowerCase()}`,
				color,
				size,
				unitPrice: model.unitPrice,
				available: 5,
			})),
		),
	})),
);
// Photo numbers per colour; EA26.147 has 3, 2 and 1 photos so the gallery is tested with several per colour.
const productPhotos: Record<string, Record<string, number | number[]>> = {
	"test-skirt": { "Xanh than": 4, Đen: 5 },
	"test-shirt-collar": { Be: 2 },
	"test-shirt-brown": { Nâu: 3 },
	"test-shirt-147": { Xanh: [8, 2, 3], Vàng: [9, 4], Cam: 10 },
	"test-pants-plain": { Nâu: 11, Ghi: 12, Đen: 13, "Trắng kem": 14 },
	"test-skirt-long": { "Xanh than": 15, Đen: 16 },
	"test-shirt": { Hồng: 1, Cam: 6 },
	"test-pants": { Nâu: 7 },
};
const productCodes: Record<string, string> = {
	"test-skirt": "ECV26.002",
	"test-shirt": "EA26.150",
	"test-pants": "EQ26.002",
	"test-nightwear": "BD2026",
	"test-shirt-collar": "EA26.149",
	"test-shirt-brown": "EA26.148",
	"test-shirt-147": "EA26.147",
	"test-pants-plain": "EQ26.001",
	"test-skirt-long": "ECV26.001",
};
// Specifications as staff would enter them as CRM attributes: several per shirt, one long value, and SKUs that
// differ (two materials). Other fixture models have none, so the name-derived "Kiểu dáng" fallback is tested too.
const spec = (name: string, ...values: string[]): ProductSpec => ({
	key: specKey(name),
	name,
	values,
});
const productSpecs: Record<string, ProductSpec[]> = {
	"test-shirt-147": [
		spec("Chất liệu", "Tơ Hàn"),
		spec("Form dáng", "Regular"),
		spec("Kiểu cổ", "Cổ đức"),
		spec("Kiểu tay", "Tay dài măng-sét cài cúc"),
		spec("Họa tiết", "Trơn màu"),
	],
	"test-shirt-brown": [
		spec(
			"Chất liệu",
			"Thô Hàn mềm pha linen thoáng mát, đứng form, ít nhăn khi mặc cả ngày ở văn phòng",
		),
		spec("Form dáng", "Slim"),
		spec("Kiểu cổ", "Cổ đức"),
		spec("Họa tiết", "Kẻ sọc"),
	],
	"test-skirt-long": [
		spec("Chất liệu", "Chéo Hàn nhập", "Tơ Hàn"),
		spec("Độ dài", "Qua gối"),
	],
};
export function publicProduct(p: Product) {
	const galleryByColor: Record<string, { url: string; alt: string }[]> = {};
	const own =
		productPhotos[p.id] ?? (p.id.startsWith("test-extra-") ? { Trắng: 1 } : {});
	for (const [color, photos] of Object.entries(own))
		galleryByColor[color] = [photos].flat().map((index) => ({
			url: `/media/fixture/product-${index}.jpg`,
			alt: `${p.name} · ${color}`,
		}));
	const specs = productSpecs[p.id];
	return {
		...structuredClone(p),
		code: productCodes[p.id],
		galleryByColor,
		...(specs ? { specs: structuredClone(specs) } : {}),
	};
}
export const locations = [
	{ id: 101, parentId: null, name: "Tỉnh/thành thử nghiệm A" },
	{ id: 10101, parentId: 101, name: "Phường thử nghiệm A" },
	{ id: 202, parentId: null, name: "Tỉnh/thành thử nghiệm B" },
	{ id: 20201, parentId: 202, name: "Phường thử nghiệm B" },
];

/** Article HTML as the CRM builds it (mapping.ts textOf): one long with photos, one short enough to show whole. */
export const fixtureArticles: Record<string, string> = {
	"test-pants-plain":
		"<h2>Chất liệu và cảm giác mặc</h2><p>Mặt vải mịn, dễ là phẳng sau khi giặt.<br>Ngồi lâu vẫn giữ dáng.</p>" +
		'<figure><picture><img src="/media/fixture/product-5.jpg" alt="Mặt trước, treo trên móc" loading="lazy" decoding="async"></picture><figcaption>Mặt trước, treo trên móc</figcaption></figure>' +
		"<h2>Gợi ý phối đồ</h2><h3>Đi làm</h3><ul><li>Sơ mi trắng và giày mũi nhọn</li><li>Áo khoác nhẹ cùng tông khi ngồi phòng lạnh</li></ul>" +
		'<figure><picture><img src="/media/fixture/product-3.jpg" alt="" loading="lazy" decoding="async"></picture></figure>' +
		"<h2>Bảo quản</h2><ul><li>Giặt nhẹ ở nhiệt độ thường</li><li>Là ở mặt trái &amp; nhiệt độ thấp</li></ul>",
	"test-skirt-long":
		"<h2>Phom dáng</h2><p>Dáng dài, cạp cao, dễ phối cùng sơ mi.</p>",
};
