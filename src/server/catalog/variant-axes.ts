/** Attribute names that make colour/size SKUs (compared case-insensitively, as lowerVi gives them). */
export type AttributeNames = { color: string[]; size: string[] };
/** Every other attribute of a product is a specification ("Chất liệu", "Kiểu cổ"…). */
export const variantAxes: AttributeNames = {
	color: ["màu", "màu sắc", "color"],
	size: ["size", "kích cỡ", "kích thước", "cỡ"],
};
