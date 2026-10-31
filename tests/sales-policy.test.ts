import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	delivery,
	faq,
	policyPage,
	withFreeShip,
} from "../src/features/content/config";
import { createCommerce } from "../src/server/commerce/service";

// Owner 27/10/2026: delivery in 3–5 days, free shipping from the configured threshold, privacy commitment.
describe("sales policy copy", () => {
	it("names the configured free-shipping threshold, never a hard-coded amount", () => {
		const page = policyPage("giao-hang", 498000);
		expect(page?.sections[0].title).toBe("Giao hàng trong 3–5 ngày");
		expect(page?.sections[1].title).toBe("Miễn phí giao hàng từ 498.000đ");
		expect(JSON.stringify([page, faq])).not.toContain("500.000");
	});
	it("leaves out free-shipping copy when no threshold is configured", () => {
		const page = policyPage("giao-hang", undefined);
		expect(page?.sections.map((s) => s.title)).not.toContain(
			"Miễn phí giao hàng từ {freeShip}",
		);
		expect(JSON.stringify(page)).not.toContain("{freeShip}");
		expect(withFreeShip("Đơn từ {freeShip}", null)).toBeNull();
		expect(withFreeShip("Không có số", null)).toBe("Không có số");
	});
	it("opens the privacy page with the customer-information commitment", () => {
		expect(policyPage("bao-mat")?.sections[0].title).toBe(
			"Cam kết bảo mật thông tin khách hàng",
		);
	});
	it("shows the promised 3–5 days as the expected delivery", () => {
		const api = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://localhost:4175",
			dataDir: mkdtempSync(join(tmpdir(), "sales-policy-")),
		});
		expect(api.deliveryEstimate()).toEqual({ minDays: 3, maxDays: 5 });
		expect(delivery).toEqual({ minDays: 3, maxDays: 5 });
	});
});

describe("privacy page cookie paragraph", () => {
	const text = (askConsent: boolean) =>
		JSON.stringify(policyPage("bao-mat", 498000, { askConsent }));
	it("says the tools wait for consent while the cookie bar is on", () => {
		expect(text(true)).toContain("Chỉ khi bạn bấm");
		expect(text(true)).not.toContain("Website cũng dùng Google Analytics");
	});
	it("says plainly that the tools run when the bar is off", () => {
		expect(text(false)).toContain("Website cũng dùng Google Analytics");
		expect(text(false)).not.toContain("Chỉ khi bạn bấm");
	});
});
