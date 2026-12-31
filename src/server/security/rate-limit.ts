/**
 * Per-client limits for public endpoints that cost a CRM call (shipping fee, coupon lookups). The app runs as one
 * Node process, so the state lives in memory: a token bucket per key (burst of `limit`, refilled evenly over
 * `windowMs`). Memory stays bounded: buckets idle for a whole window are full again and are dropped, and past
 * `maxKeys` the least recently used key goes first (a flood of addresses can only reset its own oldest buckets).
 */
export type RateLimiter = {
	/** Spends one request; false = over the limit (nothing is spent then). */
	take(key: string): boolean;
	/** True while the key has no request left, without spending one. */
	blocked(key: string): boolean;
	size(): number;
};

export function createRateLimiter(options: {
	limit: number;
	windowMs: number;
	maxKeys?: number;
	now?: () => number;
}): RateLimiter {
	const { limit, windowMs, maxKeys = 10_000, now = Date.now } = options;
	const buckets = new Map<string, { tokens: number; at: number }>();
	const refill = (key: string, t: number) => {
		const bucket = buckets.get(key);
		if (!bucket) return { tokens: limit, at: t };
		bucket.tokens = Math.min(
			limit,
			bucket.tokens + ((t - bucket.at) * limit) / windowMs,
		);
		bucket.at = t;
		return bucket;
	};
	// Map order is least → most recently used, so idle buckets sit at the front.
	const sweep = (t: number) => {
		for (const [key, bucket] of buckets) {
			if (t - bucket.at < windowMs) break;
			buckets.delete(key);
		}
		while (buckets.size > maxKeys) {
			const oldest = buckets.keys().next().value;
			if (oldest === undefined) break;
			buckets.delete(oldest);
		}
	};
	return {
		take(key) {
			const t = now();
			const bucket = refill(key, t);
			const allowed = bucket.tokens >= 1;
			if (allowed) bucket.tokens -= 1;
			buckets.delete(key);
			buckets.set(key, bucket);
			sweep(t);
			return allowed;
		},
		blocked(key) {
			if (!buckets.has(key)) return false;
			return refill(key, now()).tokens < 1;
		},
		size: () => buckets.size,
	};
}

/**
 * The shared limits. Kept on globalThis so every route bundle in the process uses the same buckets.
 * Sized so a real shopper never meets them: the checkout asks for shipping options once per cart/destination change
 * and re-confirms the quote after each typing pause in the address form (hence the higher quote limit).
 */
const KEY = Symbol.for("elimaz.rateLimits");
type Limits = {
	shippingOptions: RateLimiter;
	quotes: RateLimiter;
	couponPreview: RateLimiter;
	/** Codes that do not exist (NOT_FOUND), from the preview or a quote: guessing codes is what this stops. */
	couponFailures: RateLimiter;
	/** Flash-sale clicks (Task 217): the CRM limits 30 per IP per 10 s; the website stops a flood before it spends the
	 * service key's own budget. */
	flashBuys: RateLimiter;
	/** An open QR screen asks every 5 s; also stops guessing payment-link tokens. */
	payments: RateLimiter;
};
const open: RateLimiter = {
	take: () => true,
	blocked: () => false,
	size: () => 0,
};
const unlimited: Limits = {
	shippingOptions: open,
	quotes: open,
	couponPreview: open,
	couponFailures: open,
	flashBuys: open,
	payments: open,
};
/**
 * enabled = false gives limiters that allow everything: fixture mode makes no CRM calls and only runs on localhost
 * (dev, e2e), where one shared "unknown" client would otherwise trip the limits.
 */
export function rateLimits(enabled = true): Limits {
	if (!enabled) return unlimited;
	const holder = globalThis as typeof globalThis & { [KEY]?: Limits };
	holder[KEY] ??= {
		shippingOptions: createRateLimiter({ limit: 30, windowMs: 60_000 }),
		quotes: createRateLimiter({ limit: 60, windowMs: 60_000 }),
		couponPreview: createRateLimiter({ limit: 10, windowMs: 60_000 }),
		couponFailures: createRateLimiter({ limit: 5, windowMs: 10 * 60_000 }),
		flashBuys: createRateLimiter({ limit: 30, windowMs: 10_000 }),
		payments: createRateLimiter({ limit: 120, windowMs: 60_000 }),
	};
	return holder[KEY];
}
/** Tests only: start from empty buckets. */
export function resetRateLimits() {
	delete (globalThis as typeof globalThis & { [KEY]?: Limits })[KEY];
}
