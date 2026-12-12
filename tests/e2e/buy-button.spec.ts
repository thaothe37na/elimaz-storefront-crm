import { expect, test } from "@playwright/test";
import { categoryId, productPath } from "./fixture-ids";

// Owner 29/10: every add-to-cart and order button is the site red (#c0392b), white text (palette A), from the product
// page through the toast and the cart to "Đặt hàng" on the checkout page.
const RED = "rgb(192, 57, 43)";
// Text on the red: the page colour, white since palette A (02/11).
const TEXT = "rgb(255, 255, 255)";
const colours = (button: import("@playwright/test").Locator) =>
	button.evaluate((b) => {
		const cs = getComputedStyle(b);
		return [cs.backgroundColor, cs.color];
	});

for (const width of [390, 1440]) {
	test(`add-to-cart buttons are red at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });

		// Product page: "Mua ngay" filled red and "Thêm vào giỏ" outlined red (owner 02/11), in the buy row and, on a
		// phone, in the bottom bar.
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		const outlined = [TEXT, RED];
		expect(await colours(page.locator(".buy-row .buy-now"))).toEqual([
			RED,
			TEXT,
		]);
		expect(await colours(page.locator(".buy-row .add-line"))).toEqual(outlined);
		if (width < 1000) {
			const dock = page.locator(".product-sticky-buy");
			await page.evaluate(() => scrollBy(0, 1600));
			await expect(dock).toBeVisible();
			expect(await colours(dock.locator(".buy-now"))).toEqual([RED, TEXT]);
			expect(await colours(dock.locator(".add-line"))).toEqual(outlined);
		}

		// Quick add from the list: a round bag on the photo (lab "Thanh lịch tối giản": a 36px circle inside a 44px
		// tap area), then light red until a size is chosen (07/11: pale red fill with red text, readable), then red.
		await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
		const bag = page
			.locator(".product-card")
			.first()
			.getByRole("button", { name: /^Thêm nhanh/ });
		expect(
			await bag.evaluate((b: HTMLElement) => [b.offsetWidth, b.offsetHeight]),
		).toEqual([44, 44]);
		expect(
			await bag.locator("span").evaluate((b: HTMLElement) => {
				const cs = getComputedStyle(b);
				return [b.offsetWidth, b.offsetHeight, cs.borderRadius];
			}),
		).toEqual([36, 36, "50%"]);
		await page
			.locator(".product-card")
			.first()
			.getByRole("button", { name: /^Thêm nhanh/ })
			.click();
		const sheet = page.locator(".dialog-quick");
		const add = sheet.locator(".button.buy");
		await expect(add).toBeDisabled();
		expect(await colours(add)).toEqual(["rgb(252, 242, 239)", RED]);
		await sheet
			.getByRole("button", { name: /^Chọn size/ })
			.filter({ hasNotText: "hết" })
			.first()
			.click();
		await expect(add).toBeEnabled();
		expect(await colours(add)).toEqual([RED, TEXT]);
		await add.click();

		// The toast: "Xem giỏ hàng" outlined beside a red "Đặt hàng", both on one row.
		const toast = page.getByRole("status", { name: "Đã thêm vào giỏ hàng" });
		const order = toast.getByRole("link", { name: "Đặt hàng", exact: true });
		const view = toast.getByRole("link", { name: /^Xem giỏ hàng/ });
		expect(await colours(order)).toEqual([RED, TEXT]);
		// Lab outlined button: the toast's own white behind a dark outline.
		expect((await colours(view))[0]).toBe("rgb(255, 255, 255)");
		// Both on one row once the toast has settled (it slides in; measured until it stops moving).
		await expect
			.poll(async () =>
				Math.abs(
					(await order.boundingBox())!.y - (await view.boundingBox())!.y,
				),
			)
			.toBeLessThanOrEqual(1);

		// The cart: the order button (summary on a laptop, bottom bar on a phone).
		await view.click();
		await expect(page).toHaveURL(/\/gio-hang$/);
		const next =
			width < 1000
				? page.locator(".cart-total-bar .button")
				: page.getByRole("link", { name: /^Đặt hàng \(/ });
		await expect(next).toBeVisible();
		expect(await colours(next)).toEqual([RED, TEXT]);

		// Checkout: "Đặt hàng" is red (faded while the form is incomplete).
		await next.click();
		await expect(page).toHaveURL(/\/dat-hang$/);
		const submit = page.getByRole("button", { name: "Đặt hàng", exact: true });
		await expect(submit).toBeVisible();
		// The phone dock sits where the cart's bar was: move the pointer off it so the hover shade is not read.
		await page.mouse.move(0, 0);
		// Lab buttons ease their colour (0.15 s); read it once the hover shade has gone.
		await expect.poll(async () => (await colours(submit))[0]).toBe(RED);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
}
