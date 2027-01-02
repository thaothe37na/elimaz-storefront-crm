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
/** How the shopper pays: on delivery, or by a bank transfer (VietQR) before the shop sends the order. */
export const PAYMENT_METHODS = ["cod", "bank_qr"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_STATUSES = [
	"unpaid",
	"partial",
	"paid",
	"refunded",
] as const;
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
		// Bank transfer: the goods are held until the CRM has the money.
		"AwaitingPayment",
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
	paymentMethod: z.enum(PAYMENT_METHODS),
	paymentStatus: z.enum(PAYMENT_STATUSES),
	/** Money the shop already has for this order (a transfer), as the CRM counts it. */
	prepaidTotal: amount.optional(),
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

const transferSchema = z
	.object({
		status: z.enum(["pending", "paid", "expired", "cancelled"]),
		amount: z.number().int().positive(),
		transferCode: z.string(),
		/** The VietQR text, drawn as it is. Empty, like the account, once a staff link is over. */
		qrPayload: z.string(),
		bankName: z.string(),
		accountNumber: z.string(),
		accountName: z.string(),
		expiresAt: z.string(),
	})
	.refine(
		(t) =>
			t.status !== "pending" ||
			(!!t.transferCode && !!t.qrPayload && !!t.accountNumber),
	);
export type Transfer = z.infer<typeof transferSchema>;
/** GET orders/{ref}/payment: the order's latest transfer (null: none) and the server's clock for the countdown. */
export const orderPaymentSchema = z.object({
	payment: transferSchema.nullable(),
	received: amount,
	/** The order's total, present only when money received before delivery covers it, whatever became of the code. */
	settledTotal: amount.optional(),
	/** Staff moved the order from a transfer to cash: what is left to pay the carrier. */
	cashDue: amount.optional(),
	orderStatus: orderSchema.shape.status,
	serverNow: z.string(),
});
/** POST payment-links {token}: what a link sent by staff opens. */
export const paymentLinkSchema = z.object({
	orderCode: z.string(),
	/** "shipped": with the carrier, pay on delivery. "paid": the order got its money another way. */
	closed: z.enum(["shipped", "paid"]).optional(),
	payment: transferSchema.nullable(),
	serverNow: z.string(),
});
