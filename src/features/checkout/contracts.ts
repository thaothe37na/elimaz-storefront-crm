import { z } from "zod";
import { ORDER_SOURCES } from "./legacy-source";

const amount = z.number().int().safe().nonnegative();
export const addressSchema = z.array(
	z.strictObject({
		id: z.number().int().positive(),
		parentId: z.number().int().nullable(),
		name: z.string(),
	}),
);
export const shippingOptionSchema = z.strictObject({
	ref: z.uuid(),
	carrierName: z.string(),
	serviceName: z.string(),
	customerFee: amount,
	/** The carrier's fee when free shipping brought customerFee down (shown struck through). */
	fullFee: amount.optional(),
	/** The carrier staff chose to tick first ("Chọn sẵn" in the admin, owner 11/11). */
	preferred: z.literal(true).optional(),
	expiresAt: z.iso.datetime(),
});
export const shippingOptionsSchema = z.strictObject({
	options: z.array(shippingOptionSchema),
	expiresAt: z.iso.datetime(),
});
export const recipientSchema = z.strictObject({
	name: z.string().trim().min(2).max(100),
	mobile: z.string().regex(/^0\d{9}$/),
	address: z.string().trim().min(5).max(250),
	cityId: z.number().int().positive(),
	wardId: z.number().int().positive(),
	locationVersion: z.literal("v2"),
	email: z.email().max(200).optional(),
});
/** "Giao cho người khác nhận": the person who receives the parcel when it is not the buyer. */
export const receiverSchema = recipientSchema.pick({
	name: true,
	mobile: true,
});
export const pricedLineSchema = z.strictObject({
	campaign: z
		.strictObject({
			id: z.string(),
			revision: z.number().int(),
			allowCoupon: z.boolean(),
			name: z.string(),
			percent: z.number().int(),
		})
		.optional(),
	flashProgramId: z.string().optional(),
	variantId: z.string(),
	quantity: z.number().int().positive(),
	unitPrice: amount,
	lineTotal: amount,
	/** List price before a flash sale (only when the sale applies). */
	listPrice: amount.optional(),
	/** Whole-line voucher/points discount. */
	discount: amount.optional(),
});
export const quoteSchema = z.strictObject({
	campaignRevision: z.number().int().optional(),
	pricingFingerprint: z.string().optional(),
	id: z.uuid(),
	version: z.number().int().positive(),
	lines: z.array(pricedLineSchema),
	shippingFee: z.discriminatedUnion("state", [
		z.strictObject({ state: z.literal("PENDING_CONFIRMATION") }),
		z.strictObject({ state: z.literal("QUOTED"), amount }),
	]),
	shipping: shippingOptionSchema.optional(),
	merchandiseTotal: amount,
	payableTotal: amount.nullable(),
	expiresAt: z.iso.datetime(),
	currency: z.literal("VND"),
	recipient: recipientSchema,
	receiver: receiverSchema.optional(),
	note: z.string().optional(),
	/** Spec 22/Q03: promotions applied by the server engine (present only when one was requested or applies). */
	promotion: z
		.strictObject({
			couponCode: z.string().optional(),
			usePoints: z.number().int().nonnegative().optional(),
			merchandiseBeforeDiscounts: amount,
			coupon: z.strictObject({ code: z.string(), amount }).optional(),
			couponError: z.string().optional(),
			points: z
				.strictObject({ used: z.number().int().nonnegative(), amount })
				.optional(),
			pointsError: z.string().optional(),
		})
		.optional(),
	invoice: z
		.strictObject({
			type: z.union([z.literal(1), z.literal(2), z.literal(3)]),
			taxCode: z.string().optional(),
			name: z.string(),
			address: z.string(),
			email: z.string(),
		})
		.optional(),
});
export const checkoutResultSchema = z.strictObject({
	status: z.enum(["ACCEPTED", "PROCESSING"]),
	intentRef: z.string(),
	orderRef: z.string().optional(),
	source: z.enum(ORDER_SOURCES),
});
export type Recipient = z.infer<typeof recipientSchema>;
export type Receiver = z.infer<typeof receiverSchema>;
export type ShippingOption = z.infer<typeof shippingOptionSchema>;
export type Quote = z.infer<typeof quoteSchema>;
export type CheckoutResult = z.infer<typeof checkoutResultSchema>;
export const orderSchema = z.strictObject({
	campaignRevision: z.number().int().optional(),
	pricingFingerprint: z.string().optional(),
	publicRef: z.string(),
	/** CRM order code (DH…), the code shown to the shopper once the CRM has the order. */
	code: z.string().optional(),
	// Spec 08/K07 public projection; unknown source codes arrive as ProcessingReview.
	status: z.enum([
		"AwaitingConfirmation",
		"Preparing",
		"AwaitingPickup",
		"InTransit",
		"Delivered",
		"DeliveryIssue",
		"Cancelled",
		// The shop deleted the order in the CRM (not a cancel).
		"Deleted",
		"ShipmentCancelled",
		"StockIssue",
		"ReturnInProgress",
		"ReturnReview",
		"ProcessingReview",
	]),
	paymentStatus: z.literal("NOT_COLLECTED"),
	shipmentStatus: z.enum([
		"NOT_SENT",
		"WITH_CARRIER",
		"DELIVERED",
		"RETURNING",
	]),
	carrier: z
		.strictObject({ name: z.string().nullable(), code: z.string().nullable() })
		.optional(),
	// Rendered as a link: https only; anything else reads as no link rather than failing the whole order.
	trackingUrl: z
		.url({ protocol: /^https$/ })
		.optional()
		.catch(undefined),
	deliveredAt: z.iso.datetime().optional(),
	statusUpdatedAt: z.iso.datetime().optional(),
	/** Staff recorded a partial return for this order. */
	partialReturn: z.literal(true).optional(),
	lines: z.array(pricedLineSchema),
	shippingFee: z.discriminatedUnion("state", [
		z.strictObject({ state: z.literal("PENDING_CONFIRMATION") }),
		z.strictObject({ state: z.literal("QUOTED"), amount }),
	]),
	shipping: shippingOptionSchema.optional(),
	merchandiseTotal: amount,
	payableTotal: amount.nullable(),
	createdAt: z.iso.datetime(),
	source: z.enum(ORDER_SOURCES),
	recipient: recipientSchema.optional(),
	receiver: receiverSchema.optional(),
	note: z.string().optional(),
});
export type PublicOrder = z.infer<typeof orderSchema>;
