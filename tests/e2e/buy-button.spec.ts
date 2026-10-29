import { expect, test } from "@playwright/test";

// Owner 29/10: every add-to-cart and order button is brick (the top bar's sale red), white text, from the product
// page through the toast and the cart to "Đặt hàng" on the checkout page.
const BRICK = "rgb(157, 63, 53)";
const colours = (button: import("@playwright/test").Locator) =>
	button.evaluate((b) => {
		const cs = getComputedStyle(b);
		return [cs.backgroundColor, cs.color];
	});

for (const width of [390, 1440]) {
	test(`add-to-cart buttons are brick at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });

		// Product page: the main button, and on a phone the bottom bar.
		await page.goto("/san-pham/chan-vay-chu-a-xoe");
		const buy = page.locator(".buy-row .button");
		expect(await colours(buy)).toEqual([BRICK, "rgb(255, 255, 255)"]);
		if (width < 1000) {
			const dock = page.locator(".product-sticky-buy .button");
			await page.evaluate(() => scrollBy(0, 1600));
			await expect(dock).toBeVisible();
			expect(await colours(dock)).toEqual([BRICK, "rgb(255, 255, 255)"]);
		}

		// Quick add from the list: a round bag button on the photo (mockup A), then faded brick until a size is
		// chosen, then brick.
		await page.goto("/san-pham?categoryId=test-skirts");
		const bag = page
			.locator(".product-card")
			.first()
			.getByRole("button", { name: /^Thêm nhanh/ });
		expect(
			await bag.evaluate((b: HTMLElement) => {
				const cs = getComputedStyle(b);
				return [b.offsetWidth, b.offsetHeight, cs.borderRadius];
			}),
		).toEqual([34, 34, "50%"]);
		await page
			.locator(".product-card")
			.first()
			.getByRole("button", { name: /^Thêm nhanh/ })
			.click();
		const sheet = page.locator(".dialog-quick");
		const add = sheet.locator(".button.buy");
		await expect(add).toBeDisabled();
		expect((await colours(add))[0]).toBe(BRICK);
		await sheet
			.getByRole("button", { name: /^Chọn size/ })
			.filter({ hasNotText: "hết" })
			.first()
			.click();
		await expect(add).toBeEnabled();
		expect(await colours(add)).toEqual([BRICK, "rgb(255, 255, 255)"]);
		await add.click();

		// The toast: "Xem giỏ hàng" outlined beside a brick "Đặt hàng", both on one row.
		const toast = page.getByRole("status", { name: "Đã thêm vào giỏ hàng" });
		const order = toast.getByRole("link", { name: "Đặt hàng", exact: true });
		const view = toast.getByRole("link", { name: /^Xem giỏ hàng/ });
		expect(await colours(order)).toEqual([BRICK, "rgb(255, 255, 255)"]);
		expect((await colours(view))[0]).toBe("rgba(0, 0, 0, 0)");
		expect(Math.round((await order.boundingBox())!.y)).toBe(
			Math.round((await view.boundingBox())!.y),
		);

		// The cart: the order button (summary on a laptop, bottom bar on a phone).
		await view.click();
		await expect(page).toHaveURL(/\/gio-hang$/);
		const next =
			width < 1000
				? page.locator(".cart-total-bar .button")
				: page.getByRole("link", { name: "Tiếp tục đặt hàng" });
		await expect(next).toBeVisible();
		expect(await colours(next)).toEqual([BRICK, "rgb(255, 255, 255)"]);

		// Checkout: "Đặt hàng" is brick (faded while the form is incomplete).
		await next.click();
		await expect(page).toHaveURL(/\/dat-hang$/);
		const submit = page.getByRole("button", { name: "Đặt hàng", exact: true });
		await expect(submit).toBeVisible();
		// The phone dock sits where the cart's bar was: move the pointer off it so the hover shade is not read.
		await page.mouse.move(0, 0);
		expect((await colours(submit))[0]).toBe(BRICK);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
}
