import { z } from "zod";

const nonnegative = z.number().int().safe().nonnegative();
export const variantSchema = z.strictObject({
	id: z.string(),
	color: z.string(),
	size: z.string(),
	unitPrice: nonnegative,
	available: nonnegative,
	// Active flash price for display only; the quote is authoritative (spec 22/Q05).
	saleUnitPrice: nonnegative.optional(),
	saleEndsAt: z.iso.datetime().optional(),
	/** Which offer set saleUnitPrice: a Nhanh flash program or a website campaign. */
	saleKind: z.enum(["flash", "campaign"]).optional(),
	/** The SKU staff see in Nhanh for this colour/size, e.g. "ECV26.002-ĐEN-S". */
	sku: z.string().max(100).optional(),
});
export const productSchema = z.strictObject({
	id: z.string(),
	slug: z.string(),
	name: z.string(),
	code: z.string().min(1).max(100).optional(),
	categoryId: z.string(),
	/** Name of the category in Nhanh (size chart, breadcrumbs on cards that have no category list). */
	categoryName: z.string().max(100).optional(),
	variants: z.array(variantSchema),
	mediaStatus: z.enum(["AVAILABLE", "MISSING"]),
	/** Plain-text paragraphs from Nhanh product/detail (description, else content). */
	description: z.array(z.string().max(1000)).max(20).optional(),
	/** When the model was created in Nhanh ("Mới nhất" sorts by it). */
	listedAt: z.iso.datetime().optional(),
	/** Nhanh "Xuất xứ" (country of origin), shown only when staff have set it. */
	origin: z.string().max(100).optional(),
	/** Nhanh "Thương hiệu"; the product page shows "ELIMAZ" when it is absent. */
	brand: z.string().max(100).optional(),
	/** Product specifications from Nhanh attributes (Chất liệu, Kiểu cổ…), colour and size excluded. */
	specs: z
		.array(
			z.strictObject({
				key: z.string().max(60),
				name: z.string().max(100),
				values: z.array(z.string().max(200)).max(20),
			}),
		)
		.max(30)
		.optional(),
	/** Nhanh "Khối lượng" (gram) of the SKUs on sale: one figure, or the lightest and the heaviest. */
	weightGrams: z.array(z.number().int().positive()).min(1).max(2).optional(),
	/** Nhanh "Kích thước" (Chiều dài/rộng/cao, cm) as staff entered it: the garment's own measurements, any of the three
	 * (owner 17/11: trousers need length and width, not height). */
	measureCm: z
		.strictObject({
			length: z.number().positive().optional(),
			width: z.number().positive().optional(),
			height: z.number().positive().optional(),
		})
		.optional(),
	/** Units sold in the last 30 days, every sales channel (Nhanh orders, cancelled/returned and test orders excluded). */
	soldRecently: z.number().int().nonnegative().optional(),
	galleryByColor: z.record(
		z.string(),
		z.array(z.strictObject({ url: z.string(), alt: z.string() })),
	),
});
export const categoriesSchema = z.array(
	z.strictObject({
		id: z.string(),
		name: z.string(),
		/** Nhanh category "Ảnh" (absolute nvncdn.com URL), when staff set one. */
		image: z.string().optional(),
		/** Nhanh "Danh mục cha": the parent's id when this is a sub-category (Áo nữ → Sơ mi nữ). */
		parentId: z.string().optional(),
	}),
);
export const catalogSchema = z.strictObject({
	items: z.array(productSchema),
	total: nonnegative,
	next: z.string().nullable(),
});
export const cartProductsSchema = z.strictObject({
	items: z.array(productSchema),
	unavailableVariantIds: z.array(z.string()),
});
export type PublicProduct = z.infer<typeof productSchema>;
export type PublicVariant = z.infer<typeof variantSchema>;
export type Category = z.infer<typeof categoriesSchema>[number];
export class PublicApiError extends Error {
	constructor(
		public code: string,
		public requestId?: string,
	) {
		super(code);
	}
}
export function parseCommerceResponse<T>(
	body: unknown,
	schema: z.ZodType<T>,
): T {
	const envelope = z
		.object({
			data: z.unknown().optional(),
			error: z
				.object({ code: z.string(), requestId: z.string().optional() })
				.optional(),
		})
		.safeParse(body);
	if (!envelope.success) throw new PublicApiError("INVALID_RESPONSE");
	if (envelope.data.error)
		throw new PublicApiError(
			envelope.data.error.code,
			envelope.data.error.requestId,
		);
	const result = schema.safeParse(envelope.data.data);
	if (!result.success) throw new PublicApiError("INVALID_RESPONSE");
	return result.data;
}
