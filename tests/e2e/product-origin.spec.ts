import { expect, test } from "@playwright/test";
import { productPath } from "./fixture-ids";

// Nhanh "Xuất xứ" on the product page (owner 2026-10-27): a row in Thông tin sản phẩm only when it is set.
for (const width of [390, 1440]) {
	test(`origin row shows only when set, at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		const info = page.locator(".product-information dl").first();
		const row = info.locator("div", {
			has: page.locator("dt", { hasText: "Xuất xứ" }),
		});
		await expect(row.locator("dd")).toHaveText("Việt Nam");
		// Directly under the brand, like the approved mockup.
		await expect(info.locator("dt").nth(1)).toHaveText("Xuất xứ");
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		await page.goto(productPath("so-mi-co-duc-dai-tay"));
		await expect(
			page.locator(".product-information dt", { hasText: "Xuất xứ" }),
		).toHaveCount(0);
		await expect(
			page.locator(".product-information dt", { hasText: "Thương hiệu" }),
		).toHaveCount(1);
	});
}
