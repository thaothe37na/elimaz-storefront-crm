import { expect, test } from "@playwright/test";

// Owner 28/10: general questions go to Zalo; requests about an order (hủy, đổi hàng) start from the order. No form.
for (const width of [390, 1440]) {
	test(`contact page points to Zalo and to the order, without a form, at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/thong-tin/lien-he");
		await expect(
			page.getByRole("link", { name: /Trò chuyện qua Zalo/ }),
		).toHaveAttribute("href", /zalo/);
		// The header search stays; the page itself asks for nothing.
		const content = page.locator(".contact-page");
		await expect(content.getByRole("form")).toHaveCount(0);
		await expect(content.getByRole("textbox")).toHaveCount(0);
		await expect(
			page.getByText(
				"Mở đơn đã đặt để gửi yêu cầu hủy, đổi hàng hoặc hỏi về đơn",
			),
		).toBeVisible();
		// The top bar and footer also link "Tra cứu đơn hàng" (lab header, 03/11); this is the page's own.
		await content.getByRole("link", { name: "Tra cứu đơn hàng" }).click();
		await expect(page).toHaveURL(/\/tra-cuu/);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
}
