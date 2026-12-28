import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	delivery,
	faq,
	faqAnswer,
	policyPage,
	support,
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

// Owner 28/12/2026: the contact details in the policy pages follow the CRM's website settings, like the footer.
describe("contact details in the policy pages", () => {
	const slugs = ["bao-mat", "khieu-nai", "doi-san-pham"];
	const text = (contact?: Parameters<typeof policyPage>[2]) =>
		JSON.stringify(slugs.map((s) => policyPage(s, 498000, contact)));
	it("keeps the owner's documents word for word until the CRM has details", () => {
		expect(text()).toContain("Hotline: 0982498650");
		expect(text()).toContain(
			"qua điện thoại 0982498650 hoặc email Elimazfashion@gmail.com.",
		);
	});
	it("shows the CRM's details everywhere and none of the old ones", () => {
		const all = text({
			contact: {
				name: "Hộ kinh doanh Thử",
				address: "1 Phố Thử",
				hotline: "0900 000 001",
				email: "shop@elimaz.test",
			},
		});
		expect(all).toContain("HỘ KINH DOANH THỬ");
		expect(all).toContain("Địa chỉ: 1 Phố Thử");
		expect(all).toContain("Hotline chăm sóc khách hàng: 0900 000 001.");
		expect(all).toContain(
			"qua điện thoại 0900 000 001 hoặc email shop@elimaz.test.",
		);
		expect(all).not.toMatch(/0982498650|Elimazfashion@|Bùi Quốc Khái/);
	});
	it("leaves out what the shop left empty, and still names a way to reach it", () => {
		const one = text({ contact: { hotline: "0900 000 001" } });
		expect(one).toContain("liên hệ qua điện thoại 0900 000 001.");
		expect(one).not.toMatch(/Email:|Email chăm sóc|Địa chỉ: |undefined|\{\w+\}/);
		const none = text({ contact: {} });
		expect(none).toContain("liên hệ qua Zalo ELIMAZ.");
		expect(none).not.toMatch(/Hotline|undefined/);
		for (const slug of slugs)
			for (const s of policyPage(slug, 498000, { contact: {} })?.sections ?? [])
				for (const p of s.paragraphs) expect(p.length, slug).toBeGreaterThan(0);
	});
	it("answers the FAQ about support hours with the hours in use", () => {
		const raw = Object.values(faq)
			.flat()
			.find(([q]) => q === "Hỗ trợ lúc nào?")![1];
		expect(faqAnswer(raw, null, support.hours)).toBe(
			"8:30–17:30 từ thứ Hai đến Chủ nhật qua Zalo ELIMAZ.",
		);
		expect(faqAnswer(raw, null, "9:00–18:00 hằng ngày")).toBe(
			"9:00–18:00 hằng ngày qua Zalo ELIMAZ.",
		);
	});
});
