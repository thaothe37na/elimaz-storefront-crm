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
		expect(page?.title).toBe("Chính sách vận chuyển");
		expect(page?.sections[0].title).toBe("Phạm vi và thời gian giao hàng");
		expect(page?.sections[2].title).toBe("Miễn phí giao hàng từ 498.000đ");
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
	it("opens the privacy page with the owner's first section", () => {
		expect(policyPage("bao-mat")?.sections[0].title).toBe(
			"1. Mục đích thu thập và sử dụng thông tin cá nhân",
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

// Owner 07/11/2026: the seven footer policies use the owner's documents, with the two template slips fixed.
describe("owner policy documents", () => {
	const slugs = [
		"bao-mat",
		"khieu-nai",
		"chinh-sach-gia",
		"thanh-toan",
		"dieu-khoan",
		"giao-hang",
		"doi-san-pham",
	];
	it("has a page with sections for every footer policy", () => {
		for (const slug of slugs) {
			const page = policyPage(slug, 498000);
			expect(page?.sections.length, slug).toBeGreaterThan(0);
			for (const s of page?.sections ?? [])
				expect(
					s.paragraphs.flat().every((p) => p.trim()),
					slug,
				).toBe(true);
		}
	});
	it("keeps no wording copied from another shop's template", () => {
		const all = JSON.stringify(slugs.map((s) => policyPage(s, 498000)));
		expect(all).not.toMatch(/bóng rổ|thể thao|Hàng tốt giá mềm|\{freeShip\}/);
		expect(all).toContain("thời trang công sở nữ");
	});
	it("keeps bulleted lists as lists and fills the free-shipping amount inside them", () => {
		const page = policyPage("doi-san-pham");
		expect(Array.isArray(page?.sections[1].paragraphs[1])).toBe(true);
		expect(
			policyPage("giao-hang", undefined)?.sections.map((s) => s.title),
		).not.toContain("Miễn phí giao hàng từ {freeShip}");
	});
});
