import { expect, test } from "@playwright/test";

// Owner 28/10: every add-to-cart button is bright red (the colour of buying), white text.
const RED = "rgb(227, 0, 27)";
const colours = (button: import("@playwright/test").Locator) =>
	button.evaluate((b) => {
		const cs = getComputedStyle(b);
		return [cs.backgroundColor, cs.color];
	});

for (const width of [390, 1440]) {
	test(`add-to-cart buttons are the buying red at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });

		// Product page: the main button, and on a phone the bottom bar.
		await page.goto("/san-pham/chan-vay-chu-a-xoe");
		const buy = page.locator(".buy-row .button");
		expect(await colours(buy)).toEqual([RED, "rgb(255, 255, 255)"]);
		if (width < 1000) {
			const dock = page.locator(".product-sticky-buy .button");
			await page.evaluate(() => scrollBy(0, 1600));
			await expect(dock).toBeVisible();
			expect(await colours(dock)).toEqual([RED, "rgb(255, 255, 255)"]);
		}

		// Quick add from the list: faded red until a size is chosen, then red.
		await page.goto("/san-pham?categoryId=test-skirts");
		await page
			.locator(".product-card")
			.first()
			.getByRole("button", { name: /^Thêm nhanh/ })
			.click();
		const sheet = page.locator(".dialog-quick");
		const add = sheet.locator(".button.buy");
		await expect(add).toBeDisabled();
		expect((await colours(add))[0]).toBe(RED);
		await sheet
			.getByRole("button", { name: /^Chọn size/ })
			.filter({ hasNotText: "hết" })
			.first()
			.click();
		await expect(add).toBeEnabled();
		expect(await colours(add)).toEqual([RED, "rgb(255, 255, 255)"]);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
}
