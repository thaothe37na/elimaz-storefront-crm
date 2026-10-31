/**
 * Short-lived memory cache for read-only Nhanh answers that public pages can trigger (shipping fee, coupon lookup).
 * The commerce service is rebuilt per request, so the cache lives on globalThis (one per process, shared by every
 * route bundle). Identical lookups in flight share one call; a failed call is never cached, so the next request asks
 * Nhanh again. Bounded: expired entries are dropped first, then the oldest.
 */
export type ReadCache<V> = {
	get(
		key: string,
		load: () => Promise<V>,
		options?: { fresh?: boolean },
	): Promise<V>;
	size(): number;
	clear(): void;
};

export function createReadCache<V>(options: {
	ttlMs: number;
	maxEntries: number;
	now?: () => number;
}): ReadCache<V> {
	const { ttlMs, maxEntries, now = Date.now } = options;
	const entries = new Map<string, { at: number; value: Promise<V> }>();
	const prune = (t: number) => {
		for (const [key, entry] of entries) {
			if (entries.size <= maxEntries && t - entry.at < ttlMs) break;
			entries.delete(key);
		}
	};
	return {
		get(key, load, { fresh = false } = {}) {
			const t = now();
			const hit = entries.get(key);
			if (!fresh && hit && t - hit.at < ttlMs) return hit.value;
			const value = load();
			const entry = { at: t, value };
			entries.delete(key);
			entries.set(key, entry);
			value.catch(() => {
				if (entries.get(key) === entry) entries.delete(key);
			});
			prune(t);
			return value;
		},
		size: () => entries.size,
		clear: () => entries.clear(),
	};
}

const KEY = Symbol.for("elimaz.nhanhReadCache");
type Caches = {
	/** Raw shipping/fee answers by the exact request body: 10 minutes. */
	shippingFee: ReadCache<unknown>;
	/** Coupon by business, depot and normalised code, "does not exist" included: 60 seconds. */
	coupon: ReadCache<unknown>;
};
export function nhanhReadCache(): Caches {
	const holder = globalThis as typeof globalThis & { [KEY]?: Caches };
	holder[KEY] ??= {
		shippingFee: createReadCache({ ttlMs: 10 * 60_000, maxEntries: 5000 }),
		coupon: createReadCache({ ttlMs: 60_000, maxEntries: 2000 }),
	};
	return holder[KEY];
}

/** Cache key for one shipping/fee call: everything sent decides the fee, so all of it is the key (nothing rounded). */
export function shippingFeeKey(
	scope: { businessId: number; dataDir: string },
	body: unknown,
) {
	return JSON.stringify([scope.businessId, scope.dataDir, canonical(body)]);
}
export function couponKey(
	scope: { businessId: number; depotId: number; dataDir: string },
	code: string,
) {
	return JSON.stringify([
		scope.businessId,
		scope.depotId,
		scope.dataDir,
		code.trim().toUpperCase(),
	]);
}
// Same object, same key, whatever order its fields were built in.
function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical);
	if (value && typeof value === "object")
		return Object.fromEntries(
			Object.keys(value)
				.sort()
				.map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
		);
	return value;
}
