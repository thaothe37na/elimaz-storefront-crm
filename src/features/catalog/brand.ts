/** Shown as "Thương hiệu" when staff have not set a brand on the product in Nhanh. */
export const SHOP_BRAND = "ELIMAZ";
/** The product's brand: Nhanh "Thương hiệu" exactly as entered, else the shop's own label. */
export const brandName = (product: { brand?: string }) =>
	product.brand ?? SHOP_BRAND;
