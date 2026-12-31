import { describe, expect, it } from "vitest";
import {
	acceptedPayments,
	faqAnswer,
	faqRows,
	payLine,
	policyPage,
} from "../src/features/content/config";

const words = (bankQr: boolean) =>
	policyPage("thanh-toan", null, { bankQr })!.sections.flatMap((s) => [
		s.title,
		...s.paragraphs.flat(),
	]);
const collected = (bankQr: boolean) =>
	faqRows("Đặt hàng", bankQr).find(([q]) => q === "Website đã thu tiền chưa?")![1];

describe("payment wording follows the shop's switch for bank transfers (owner OK 31/12/2026)", () => {
	it("on: the policy names both ways, the hold and the refund", () => {
		const text = words(true).join("\n");
		expect(text).toContain("chuyển khoản bằng mã QR và thanh toán khi nhận hàng");
		expect(text).toContain("Đơn flash sale chỉ áp dụng COD");
		expect(text).toContain("hoàn tiền trong 3 ngày làm việc");
		expect(text).toContain("ELIMAZ sẽ thu tiền khi giao hàng");
		expect(text).not.toContain("chỉ chấp nhận");
	});
	it("off: cash only, as before", () => {
		const text = words(false).join("\n");
		expect(text).toContain("ELIMAZ chỉ chấp nhận");
		expect(text).not.toContain("QR");
		expect(policyPage("thanh-toan")).toEqual(
			policyPage("thanh-toan", null, { bankQr: false }),
		);
	});
	it("FAQ, footer and the short line on product and cart pages", () => {
		expect(collected(true)).toContain("Nếu chọn chuyển khoản QR");
		expect(collected(false)).toContain("chưa tích hợp thanh toán trực tuyến");
		expect(faqAnswer(collected(true), null, "")).toBe(collected(true));
		expect(acceptedPayments(true).map((p) => p.label)).toEqual([
			"Chuyển khoản QR",
			"Thanh toán khi nhận hàng (COD)",
		]);
		expect(acceptedPayments(false)).toHaveLength(1);
		expect(payLine(true)).toBe("Chuyển khoản QR hoặc trả tiền khi nhận hàng");
		expect(payLine(false)).toBe("Thanh toán khi nhận hàng");
	});
});
