import { describe, expect, it } from "vitest";
import { deliveryRange } from "../src/features/catalog/delivery";
import { deliveryTimes } from "../src/server/nhanh/mapping";

const day = 86400;
const order = (cityId: number, days: number, sent = true) => ({
	info: { createdAt: 1_000_000 },
	carrier: {
		sendCarrierAt: sent ? 1_000_000 + 3600 : 0,
		deliveryAt: 1_000_000 + days * day,
	},
	shippingAddress: { cityId },
});

describe("Dự kiến nhận hàng from delivered CRM orders", () => {
	it("takes the median and the 80th percentile, per province once there are enough orders", () => {
		const hanoi = Array.from({ length: 20 }, (_, i) => order(1, 3 + (i % 5)));
		const others = Array.from({ length: 20 }, (_, i) => order(2, 5 + (i % 5)));
		const t = deliveryTimes([...hanoi, ...others]);
		expect(t.byCity["1"]).toEqual({ minDays: 5, maxDays: 7, orders: 20 });
		expect(t.overall?.orders).toBe(40);
	});
	it("ignores orders never handed to a carrier, impossible dates and far outliers", () => {
		const t = deliveryTimes([
			...Array.from({ length: 30 }, () => order(1, 4)),
			order(1, 2, false),
			{ ...order(1, 4), carrier: { sendCarrierAt: 9_999_999, deliveryAt: 1 } },
			order(1, 45),
			{ junk: true },
		]);
		expect(t.overall).toEqual({ minDays: 4, maxDays: 5, orders: 30 });
	});
	it("says nothing when too few orders were delivered", () => {
		expect(deliveryTimes([order(1, 4)])).toEqual({ byCity: {} });
	});
	it("turns days into Vietnamese dates from today", () => {
		// Saturday 24/10/2026, 10:00 in Vietnam
		const now = new Date("2026-10-24T03:00:00Z");
		expect(deliveryRange({ minDays: 5, maxDays: 9 }, now)).toBe(
			"Thứ Năm 29/10 – Thứ Hai 2/11",
		);
		expect(deliveryRange({ minDays: 1, maxDays: 8 }, now)).toBe(
			"Chủ nhật 25/10 – Chủ nhật 1/11",
		);
	});
});
