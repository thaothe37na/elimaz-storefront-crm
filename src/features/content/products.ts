import { productStyles } from "../catalog/styles";
/**
 * Merchandising content per model code (mã sản phẩm), entered from the company's own data:
 * model photo notes, fabric composition, care and flat-garment measurements in cm.
 * Leave a model out until real values exist; the PDP then keeps its "đang cập nhật" wording.
 */
export type ProductContent = {
	/** Người mẫu trong ảnh: chiều cao/cân nặng thật và size đang mặc. */
	model?: { heightCm: number; weightKg?: number; size: string; color?: string };
	/** Thành phần chất liệu, ví dụ "95% polyester, 5% spandex". */
	material?: string;
	/** Hướng dẫn giặt và bảo quản, mỗi dòng một ý. */
	care?: string[];
	/** Số đo trang phục (cm) theo vị trí đo, rồi theo size: { "Vòng eo": { S: "64", M: "68" } }. */
	measurements?: Record<string, Record<string, string>>;
	/** Ngày công bố trên website (YYYY-MM-DD); nhãn "Mới" trong NEW_DAYS ngày. */
	publishedAt?: string;
	/** Thuộc tính cho bộ lọc: dáng/form, nhóm chất liệu, độ dài. */
	attributes?: Partial<Record<AttributeKey, string>>;
};
export const attributeLabels = {
	form: "Kiểu dáng",
	material: "Chất liệu",
	length: "Độ dài",
} as const;
export type AttributeKey = keyof typeof attributeLabels;
export const NEW_DAYS = 30;
/** "Mới": created in Nhanh (listedAt) or published here (publishedAt) within the last NEW_DAYS days. */
export function isNew(
	product: { code?: string; listedAt?: string },
	now = Date.now(),
) {
	const date = Date.parse(
		product.listedAt ?? contentFor(product.code)?.publishedAt ?? "",
	);
	return (
		Number.isFinite(date) && now - date >= 0 && now - date < NEW_DAYS * 864e5
	);
}
/** Filter options shown only when at least two models carry a value (spec 22/Q02). */
type AttributeProduct = { code?: string; name: string };
/** Values a product has for a filter: entered content, plus for Kiểu dáng the styles read from its name. */
export function attributeValues(product: AttributeProduct, key: AttributeKey) {
	const entered = contentFor(product.code)?.attributes?.[key];
	return [
		...new Set([
			...(entered ? [entered] : []),
			...(key === "form" ? productStyles(product.name) : []),
		]),
	];
}
/** Options for the filter dialog: shown once at least two values exist, most common first. */
export function attributeOptions(products: AttributeProduct[]) {
	const options: Partial<Record<AttributeKey, string[]>> = {};
	for (const key of Object.keys(attributeLabels) as AttributeKey[]) {
		const counts = new Map<string, number>();
		for (const p of products)
			for (const v of attributeValues(p, key))
				counts.set(v, (counts.get(v) ?? 0) + 1);
		if (counts.size >= 2)
			options[key] = [...counts]
				.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "vi"))
				.map(([v]) => v);
	}
	return options;
}
export function matchesAttributes(
	product: AttributeProduct,
	selected: Partial<Record<AttributeKey, string>>,
) {
	return (Object.keys(selected) as AttributeKey[]).every(
		(k) => !selected[k] || attributeValues(product, k).includes(selected[k]),
	);
}
export const productContent: Record<string, ProductContent> = {};
export function contentFor(code: string | undefined) {
	return code ? productContent[code] : undefined;
}
export function modelNote(model: NonNullable<ProductContent["model"]>) {
	return (
		`Người mẫu cao ${model.heightCm} cm` +
		(model.weightKg ? `, nặng ${model.weightKg} kg` : "") +
		`, mặc size ${model.size}` +
		(model.color ? ` màu ${model.color}` : "") +
		"."
	);
}
