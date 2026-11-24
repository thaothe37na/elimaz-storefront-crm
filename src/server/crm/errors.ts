// How the storefront reads a CRM answer (Task 210, M5-27). Three ways to fail, so callers never guess:
//   final        the CRM decided (4xx): do not send the same request again; show or record the reason.
//   retry        the CRM is busy or the same request is still running (503, 429, 409 request_in_progress): send
//                the same request again, with the same Idempotency-Key, after retryAfterMs.
//   unreachable  no usable answer (timeout, network, other 5xx, unreadable body): the CRM may or may not have
//                written. Writes are sent again later with the same Idempotency-Key; reads fall back to the copy.
// Nothing here ever holds the service key: callers log `error`/`cause`, never request headers.

export type CrmOk<T> =
	| {
			ok: true;
			status: number;
			data: T;
			/** Idempotent-Replayed: true — the CRM returned the answer it stored for this Idempotency-Key. */
			replayed: boolean;
			etag?: string;
			notModified?: false;
	  }
	| {
			/** 304: the If-None-Match ETag still matches; keep the copy you have. */
			ok: true;
			status: 304;
			data: undefined;
			replayed: false;
			etag?: string;
			notModified: true;
	  };

export type CrmFinal = {
	ok: false;
	kind: "final";
	status: number;
	/** Machine code from the CRM Error body (e.g. quote_changed, out_of_stock); `http_<status>` when absent. */
	error: string;
	body: unknown;
};
/** Retry-After is the CRM's minimum wait, not a promise of success: some causes last long (503 web_orders_paused
 * has no Retry-After while the shop pauses web orders; 429 coupon_attempts_exceeded lasts up to its window), so a
 * caller that resends on its own must cap the attempts and back off (Task 212 onwards). */
export type CrmRetry = {
	ok: false;
	kind: "retry";
	retryAfterMs: number;
	error: string;
};
export type CrmUnreachable = {
	ok: false;
	kind: "unreachable";
	/** timeout | network:<code> | http_<status> | bad_response */
	cause: string;
};
export type CrmFailure = CrmFinal | CrmRetry | CrmUnreachable;
export type CrmResult<T> = CrmOk<T> | CrmFailure;

/** Default wait when a 503/429/409 carries no usable Retry-After (plan: 1 s). */
export const DEFAULT_RETRY_AFTER_MS = 1000;

/** Retry-After as seconds or an HTTP date → milliseconds; missing or unreadable → 1 s. */
export function retryAfterMs(
	header: string | null,
	now: number = Date.now(),
): number {
	const value = header?.trim();
	if (!value) return DEFAULT_RETRY_AFTER_MS;
	if (/^\d+$/.test(value)) return Number(value) * 1000;
	const at = Date.parse(value);
	return Number.isNaN(at) ? DEFAULT_RETRY_AFTER_MS : Math.max(0, at - now);
}

export function errorCode(body: unknown, status: number): string {
	const code =
		body && typeof body === "object" && "error" in body
			? (body as { error: unknown }).error
			: undefined;
	return typeof code === "string" && code ? code : `http_${status}`;
}

/** Classify a non-2xx, non-304 answer. */
export function classifyFailure(
	status: number,
	retryAfter: string | null,
	body: unknown,
): CrmFailure {
	const error = errorCode(body, status);
	if (status === 503 || status === 429)
		return {
			ok: false,
			kind: "retry",
			retryAfterMs: retryAfterMs(retryAfter),
			error,
		};
	// 409 is also out_of_stock (a final answer); only request_in_progress means "same key still running".
	if (status === 409 && error === "request_in_progress")
		return {
			ok: false,
			kind: "retry",
			retryAfterMs: retryAfterMs(retryAfter),
			error,
		};
	if (status >= 400 && status < 500)
		return { ok: false, kind: "final", status, error, body };
	return { ok: false, kind: "unreachable", cause: `http_${status}` };
}

/** Network error → short cause with no message text (messages can carry URLs or headers). */
export function networkCause(err: unknown): string {
	const e = err as {
		code?: unknown;
		cause?: { code?: unknown };
		name?: unknown;
	};
	const code = e?.cause?.code ?? e?.code ?? e?.name;
	return `network:${typeof code === "string" && /^[\w-]{1,40}$/.test(code) ? code : "error"}`;
}
