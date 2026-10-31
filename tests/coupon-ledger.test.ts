import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCommerce } from "../src/server/commerce/service";
import {
	applyPromotions,
	type Coupon,
	couponRemaining,
} from "../src/server/promotions/engine";
import { mapNhanhCoupon } from "../src/server/promotions/source";

const coupon = (over: Partial<Coupon> = {}): Coupon => ({
	code: "ONCE",
	valueType: 1,
	value: 20000,
	startsAt: "2026-01-01T00:00:00.000Z",
	endsAt: "2099-01-01T00:00:00.000Z",
	active: true,
	remainingUses: 1,
	usedCount: 0,
	productCodes: [],
	notWithSale: false,
	...over,
});

describe("uses left = Nhanh limit − max(Nhanh used, website ledger)", () => {
	it("counts the ledger when Nhanh does not count web orders", () => {
		expect(couponRemaining(coupon(), 0)).toBe(1);
		expect(couponRemaining(coupon(), 1)).toBe(0);
	});
	it("does not add both when Nhanh already counted the same use", () => {
		// limit 1, Nhanh used 1, ledger 1 → 0 left, not −1.
		expect(couponRemaining(coupon({ remainingUses: 0, usedCount: 1 }), 1)).toBe(
			0,
		);
		// limit 3, Nhanh used 2 (one web + one at the shop), ledger 1 → 1 left.
		expect(couponRemaining(coupon({ remainingUses: 1, usedCount: 2 }), 1)).toBe(
			1,
		);
		// No limit in Nhanh stays unlimited.
		expect(
			couponRemaining(
				coupon({ remainingUses: Number.POSITIVE_INFINITY, usedCount: 4 }),
				9,
			),
		).toBe(Number.POSITIVE_INFINITY);
	});
	it("maps Nhanh totalCanUsed/totalUsed into the limit and the used count", () => {
		const c = mapNhanhCoupon(
			{
				id: 1,
				startDate: "2026-01-01",
				endDate: "2099-01-01",
				status: 1,
				valueType: 1,
				value: 20000,
			},
			{ code: "once", status: 1, totalCanUsed: 3, totalUsed: 2 },
			[],
			9,
		);
		expect(c).toMatchObject({ code: "ONCE", remainingUses: 1, usedCount: 2 });
	});
	it("the engine answers USED_UP from the ledger", () => {
		const run = (localUses: number) =>
			applyPromotions(
				{
					lines: [{ variantId: "v", unitPrice: 300000, quantity: 1 }],
					couponCode: "once",
				},
				{
					now: Date.parse("2026-06-01T00:00:00Z"),
					flags: { voucher: true, flash: false, loyalty: false },
					flash: [],
					findCoupon: () => coupon(),
					localUses: () => localUses,
				},
			);
		expect(run(0).coupon).toEqual({ code: "ONCE", amount: 20000 });
		expect(run(1).couponError).toBe("USED_UP");
	});
});

describe("fixture checkout records the use and old rows are purged", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	});
	const recipient = {
		name: "Khách thử",
		mobile: "0900000000",
		address: "Địa chỉ thử nghiệm",
		cityId: 101,
		wardId: 10101,
		locationVersion: "v2" as const,
	};
	it("holds one ledger row per accepted fixture order with a voucher", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-ledger-"));
		const api = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir,
			freeShipThreshold: null,
		});
		const lines = [{ variantId: "test-shirt-pink-m", quantity: 1 }];
		const options = await api.shippingOptions("a", { lines, recipient });
		const q = await api.quote("a", {
			lines,
			recipient,
			shippingOptionRef: options.options[0].ref,
			couponCode: "ELIMAZTHU10",
		});
		const body = {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "fixture-ledger-key-1",
		};
		await api.checkout("a", body);
		await api.checkout("a", body);
		const db = new Database(join(dataDir, "commerce.sqlite"), {
			readonly: true,
		});
		expect(
			db.prepare("SELECT code, released_at FROM coupon_uses").all(),
		).toEqual([{ code: "ELIMAZTHU10", released_at: null }]);
		db.close();
	});
	it("drops quotes and shipping options expired over two days ago and lookup failures over a day old, at most hourly", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		const start = Date.parse("2026-10-01T00:00:00Z");
		vi.setSystemTime(start);
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-purge-"));
		const api = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir,
		});
		const lines = [{ variantId: "test-shirt-pink-m", quantity: 1 }];
		const options = await api.shippingOptions("a", { lines, recipient });
		const old = await api.quote("a", {
			lines,
			recipient,
			shippingOptionRef: options.options[0].ref,
		});
		expect(() =>
			api.lookupOrder("a", {
				orderRef: "ELIMAZ-khong-co",
				mobile: "0900000000",
			}),
		).toThrow();
		const count = () => {
			const db = new Database(join(dataDir, "commerce.sqlite"), {
				readonly: true,
			});
			try {
				return ["quotes", "shipping", "order_lookup_failures"].map(
					(t) =>
						(db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number })
							.n,
				);
			} finally {
				db.close();
			}
		};
		expect(count()).toEqual([1, 2, 1]);
		// Two days later the failure is over a day old; the first quote (expired at +10 min) is not two days past yet.
		vi.setSystemTime(start + 2 * 86400_000 + 5 * 60_000);
		await api.shippingOptions("a", { lines, recipient });
		expect(count()).toEqual([1, 4, 0]);
		// Due now, but the last purge was under an hour ago: nothing goes.
		vi.setSystemTime(start + 2 * 86400_000 + 30 * 60_000);
		await api.shippingOptions("a", { lines, recipient });
		expect(count()).toEqual([1, 6, 0]);
		// Next hour: the first quote and its two options go; the newer options stay.
		vi.setSystemTime(start + 2 * 86400_000 + 66 * 60_000);
		await api.shippingOptions("a", { lines, recipient });
		expect(count()).toEqual([0, 6, 0]);
		await expect(
			api.checkout("a", {
				quoteId: old.id,
				quoteVersion: 1,
				idempotencyKey: "purged-quote-key-1",
			}),
		).rejects.toMatchObject({ status: 404 });
	});
});
