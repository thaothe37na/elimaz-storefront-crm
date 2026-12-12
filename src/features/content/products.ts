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
};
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
