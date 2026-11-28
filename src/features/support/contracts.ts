import { z } from "zod";
export const requestType = z.enum(["CANCEL", "EXCHANGE", "QUESTION"]);
export const reasonSchema = z.enum([
	"CHANGED_MIND",
	"DUPLICATE",
	"ADDRESS_CHANGE",
	"SIZE",
	"QUALITY",
	"WRONG_ITEM",
	"OTHER",
]);
/** Per-line exchange reasons (spec 22/Q06). Photos are required for DEFECT and WRONG_ITEM. */
export const exchangeLineReason = z.enum([
	"TOO_SMALL",
	"TOO_LARGE",
	"FIT",
	"COLOR",
	"NOT_AS_PICTURED",
	"DEFECT",
	"WRONG_ITEM",
	"OTHER",
]);
const requestItem = z.strictObject({
	variantId: z.string().min(1).max(80),
	quantity: z.number().int().positive().max(20),
	/** Exchange only: why this line, and what the customer wants instead. */
	reason: exchangeLineReason.optional(),
	wantVariantId: z.string().min(1).max(80).optional(),
	note: z.string().trim().max(300).optional(),
});
export const requestInput = z.strictObject({
	idempotencyKey: z.string().regex(/^[a-zA-Z0-9_-]{16,100}$/),
	type: requestType,
	reason: reasonSchema,
	message: z.string().trim().min(5).max(1000),
	items: z.array(requestItem).max(30).default([]),
	attachmentRefs: z.array(z.uuid()).max(3).default([]),
	/** Exchange only: tags, labels and unused/unwashed condition confirmed by the customer. */
	conditionConfirmed: z.literal(true).optional(),
});
export const attachmentSchema = z.strictObject({
	ref: z.uuid(),
	mime: z.literal("image/webp"),
	bytes: z.number().int().positive(),
});
export const serviceRequestSchema = z.strictObject({
	ref: z.string(),
	orderRef: z.string(),
	type: requestType,
	reason: reasonSchema,
	message: z.string(),
	items: z.array(
		z.strictObject({
			variantId: z.string(),
			quantity: z.number().int().positive(),
			reason: exchangeLineReason.optional(),
			wantVariantId: z.string().optional(),
			note: z.string().optional(),
		}),
	),
	/**
	 * RECEIVED → IN_REVIEW → NEEDS_INFO → CONFIRMED (send-back instructions) → ITEMS_RECEIVED → RESOLVED;
	 * branches REJECTED, CANCELLED (customer, only while RECEIVED). Staff move states in the CRM/admin.
	 */
	state: z.enum([
		"RECEIVED",
		"IN_REVIEW",
		"NEEDS_INFO",
		"CONFIRMED",
		"ITEMS_RECEIVED",
		"RESOLVED",
		"REJECTED",
		"CANCELLED",
	]),
	/** Set by staff when an exchange is confirmed. */
	shipBack: z
		.strictObject({
			address: z.string(),
			packageCode: z.string(),
			deadline: z.iso.datetime(),
		})
		.optional(),
	/** Set by staff on RESOLVED (new exchange order) or REJECTED. */
	outcome: z
		.strictObject({
			trackingCode: z.string().optional(),
			reason: z.string().optional(),
		})
		.optional(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
	attachments: z.array(attachmentSchema),
	replies: z.array(
		z.strictObject({
			ref: z.uuid(),
			message: z.string(),
			createdAt: z.iso.datetime(),
			/** Who wrote it; absent on older rows. */
			from: z.enum(["staff", "customer"]).optional(),
		}),
	),
});
export const serviceRequestsSchema = z.array(serviceRequestSchema);
export type ServiceRequest = z.infer<typeof serviceRequestSchema>;
export const exchangeEligibilitySchema = z.strictObject({
	eligible: z.boolean(),
	reason: z.enum(["NOT_DELIVERED", "EXPIRED", "NOTHING_LEFT"]).optional(),
	windowDays: z.number().int().positive(),
	deliveredAt: z.iso.datetime().optional(),
	deadline: z.iso.datetime().optional(),
	lines: z.array(
		z.strictObject({
			variantId: z.string(),
			purchased: z.number().int().nonnegative(),
			requested: z.number().int().nonnegative(),
			remaining: z.number().int().nonnegative(),
		}),
	),
});
export type ExchangeEligibility = z.infer<typeof exchangeEligibilitySchema>;
