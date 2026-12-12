// «Same request still running on the CRM» (409 request_in_progress, Task 534): the shopper's cancel / support
// request waits the CRM's Retry-After (1 s when absent) and sends the SAME request again with the SAME
// Idempotency-Key, a few times, the way the flash buy and the order create do (Task 533). Only then the caller
// reports «try again later». 503/429 are not handled here (other causes, other waits). Nothing is logged.
import type { CrmResult } from "./errors";

/** Resends per shopper click after the first send. */
export const BUSY_MAX_RESENDS = 3;
/** The shopper is waiting on this request: a Retry-After above this is not waited for here (answer «later»). */
export const BUSY_MAX_WAIT_MS = 3000;

/** Total budget for the whole resend chain of one click (Task 535). Past it the last busy answer is returned
 * («try again later»); the key is unchanged, so the next click cannot create a duplicate. */
export const BUSY_TOTAL_BUDGET_MS = 8000;

export async function resendWhileBusy<T>(
	send: () => Promise<CrmResult<T>>,
	sleep: (ms: number) => Promise<void> = (ms) =>
		new Promise((r) => setTimeout(r, ms)),
	now: () => number = Date.now,
): Promise<CrmResult<T>> {
	const start = now();
	const left = () => BUSY_TOTAL_BUDGET_MS - (now() - start);
	let r = await send();
	for (let i = 0; i < BUSY_MAX_RESENDS; i++) {
		if (
			r.ok ||
			r.kind !== "retry" ||
			r.error !== "request_in_progress" ||
			r.retryAfterMs > BUSY_MAX_WAIT_MS ||
			left() <= r.retryAfterMs
		)
			break;
		await sleep(r.retryAfterMs);
		// A resend that outlives the budget is abandoned (it keeps the same key on the CRM side).
		const budget = left();
		if (budget <= 0) break;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<null>((res) => {
			timer = setTimeout(() => res(null), budget);
		});
		let next: CrmResult<T> | null;
		try {
			next = await Promise.race([send(), timeout]);
		} finally {
			clearTimeout(timer);
		}
		if (next === null) break;
		r = next;
	}
	return r;
}
