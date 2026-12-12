import { describe, expect, it } from "vitest";
import { deliveryRange } from "../src/features/catalog/delivery";

describe("Dự kiến nhận hàng", () => {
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
