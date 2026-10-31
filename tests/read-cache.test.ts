import { describe, expect, it } from "vitest";
import {
	couponKey,
	createReadCache,
	shippingFeeKey,
} from "../src/server/nhanh/read-cache";

describe("Nhanh read cache", () => {
	it("reuses an answer until it expires, including a negative one", async () => {
		let now = 0,
			calls = 0;
		const cache = createReadCache<string | undefined>({
			ttlMs: 60_000,
			maxEntries: 10,
			now: () => now,
		});
		const load = async () => {
			calls++;
			return undefined; // "coupon does not exist"
		};
		expect(await cache.get("NOPE", load)).toBeUndefined();
		expect(await cache.get("NOPE", load)).toBeUndefined();
		expect(calls).toBe(1);
		now += 59_999;
		await cache.get("NOPE", load);
		expect(calls).toBe(1);
		now += 1;
		await cache.get("NOPE", load);
		expect(calls).toBe(2);
	});
	it("never keeps a failure, shares a call in flight and can be bypassed", async () => {
		const cache = createReadCache<number>({ ttlMs: 60_000, maxEntries: 10 });
		await expect(
			cache.get("k", async () => {
				throw new Error("Nhanh down");
			}),
		).rejects.toThrow("Nhanh down");
		await new Promise((r) => setTimeout(r, 0));
		expect(cache.size()).toBe(0);
		let calls = 0;
		const load = async () => {
			calls++;
			await new Promise((r) => setTimeout(r, 5));
			return calls;
		};
		const [a, b] = await Promise.all([
			cache.get("k", load),
			cache.get("k", load),
		]);
		expect([a, b, calls]).toEqual([1, 1, 1]);
		expect(await cache.get("k", load, { fresh: true })).toBe(2);
		// The fresh answer replaces the cached one.
		expect(await cache.get("k", load)).toBe(2);
	});
	it("stays bounded: expired entries first, then the oldest", async () => {
		let now = 0;
		const cache = createReadCache<number>({
			ttlMs: 1000,
			maxEntries: 2,
			now: () => now,
		});
		await cache.get("a", async () => 1);
		await cache.get("b", async () => 2);
		await cache.get("c", async () => 3);
		expect(cache.size()).toBe(2);
		expect(await cache.get("a", async () => 10)).toBe(10); // "a" had been dropped
		now += 1000;
		await cache.get("d", async () => 4);
		expect(cache.size()).toBe(1);
	});
	it("keys a shipping fee by the whole request, so another ward, weight, value or carrier never shares it", () => {
		const scope = { businessId: 1, dataDir: "/d" };
		const body = (over: Record<string, unknown> = {}) => ({
			filters: {
				type: 2,
				depotId: 9,
				shippingWeight: 350,
				price: 499000,
				totalCod: 499000,
				shippingTo: {
					cityId: 1,
					wardId: 11,
					address: "",
					locationVersion: "v2",
				},
				carrier: { id: 26 },
				...over,
			},
		});
		const base = shippingFeeKey(scope, body());
		// Field order does not matter.
		expect(
			shippingFeeKey(scope, {
				filters: { ...body().filters, carrier: { id: 26 }, type: 2 },
			}),
		).toBe(base);
		for (const changed of [
			body({
				shippingTo: {
					cityId: 1,
					wardId: 12,
					address: "",
					locationVersion: "v2",
				},
			}),
			body({ shippingWeight: 351 }),
			body({ price: 498000, totalCod: 498000 }),
			body({ carrier: { id: 29 } }),
		])
			expect(shippingFeeKey(scope, changed)).not.toBe(base);
		expect(shippingFeeKey({ businessId: 2, dataDir: "/d" }, body())).not.toBe(
			base,
		);
	});
	it("keys a coupon by business, depot and the normalised code", () => {
		const scope = { businessId: 1, depotId: 9, dataDir: "/d" };
		expect(couponKey(scope, " web50 ")).toBe(couponKey(scope, "WEB50"));
		expect(couponKey({ ...scope, depotId: 8 }, "WEB50")).not.toBe(
			couponKey(scope, "WEB50"),
		);
	});
});
