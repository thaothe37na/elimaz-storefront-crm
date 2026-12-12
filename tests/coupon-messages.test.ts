import { describe, expect, it } from "vitest";
import { couponMessage } from "../src/features/commerce/coupon-messages";
import { couponErrorOf } from "../src/server/crm/orders";

describe("coupon refusal words (Task 523)", () => {
	it("zero_discount gets its own sentence, not the generic one", () => {
		const msg = couponMessage(couponErrorOf("zero_discount"));
		expect(msg).toBe("Mã không giảm được cho đơn này.");
		expect(msg).not.toBe(couponMessage(couponErrorOf("not_found")));
	});
	it("other reasons and unknown codes keep their words", () => {
		expect(couponMessage("EXPIRED")).toBe("Mã ưu đãi đã hết hạn.");
		expect(couponMessage("whatever")).toBe(couponMessage("NOT_FOUND"));
	});
});
