import { z } from "zod";

const pendingSchema = z.strictObject({
	quoteId: z.uuid(),
	quoteVersion: z.number().int().positive(),
	idempotencyKey: z.string().min(16).max(100),
});
export type PendingCheckout = z.infer<typeof pendingSchema>;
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
