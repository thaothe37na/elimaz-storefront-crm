import { z } from "zod";
import { PAYMENT_METHODS } from "./contracts";

const pendingSchema = z.strictObject({
	quoteId: z.uuid(),
	quoteVersion: z.number().int().positive(),
	idempotencyKey: z.string().min(16).max(100),
	// The cart as it was sent. When it changed since, a retry only checks the earlier request, never orders it.
	lines: z
		.array(
			z.strictObject({
				variantId: z.string().min(1),
				quantity: z.number().int().positive(),
			}),
		)
		.optional(),
	// How the shopper chose to pay (absent: cash on delivery), so a retry sends the same.
	paymentMethod: z.enum(PAYMENT_METHODS).optional(),
});
export type PendingCheckout = z.infer<typeof pendingSchema>;
const lineKey = (lines: { variantId: string; quantity: number }[]) =>
	lines
		.map((l) => `${l.variantId}×${l.quantity}`)
		.sort()
		.join(",");
/** True when the cart is no longer what this request sent (older saved requests carry no lines: not known). */
export function cartChangedSince(
	pending: PendingCheckout,
	cart: { variantId: string; quantity: number }[],
) {
	return !!pending.lines && lineKey(pending.lines) !== lineKey(cart);
}
const key = "elimaz-checkout-pending-v1";
export function pendingCheckout(): PendingCheckout | null {
	try {
		const result = pendingSchema.safeParse(
			JSON.parse(sessionStorage.getItem(key) ?? "null"),
		);
		return result.success ? result.data : null;
	} catch {
		return null;
	}
}
export function keepPending(value: PendingCheckout) {
	sessionStorage.setItem(key, JSON.stringify(value));
}
export function clearPending() {
	sessionStorage.removeItem(key);
}
