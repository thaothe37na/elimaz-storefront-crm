import { expect, test } from "@playwright/test";
import { productPath, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

test("color changes clear incompatible size; adding keeps exact SKU through reload", async ({
	page,
}) => {
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	await page.getByRole("button", { name: "Chọn size XL", exact: true }).click();
	await page.getByRole("button", { name: "Chọn màu Đen", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Chọn size M", exact: true }),
	).toHaveAttribute("aria-pressed", "false");
	await page
		.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
		.first()
		.click();
	await expect(page.locator(".field-error[role=alert]")).toContainText(
		"Chọn kích cỡ",
	);
	await page.getByRole("button", { name: "Chọn size M", exact: true }).click();
	await page
		.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
		.first()
		.click();
	await expect(
		page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	await page.getByRole("link", { name: "Xem giỏ hàng" }).click();
	await expect(page).toHaveURL(/\/gio-hang$/);
	await page.reload();
	await expect(page.getByText("Đen · Size M", { exact: true })).toBeVisible();
	expect(
		await page.evaluate(() => localStorage.getItem("elimaz-cart-v1")),
	).not.toMatch(/price|recipient|mobile/);
});
test("product policy dialog returns keyboard focus to the button that opened it", async ({
	page,
}) => {
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	// The "Dự kiến nhận hàng" block opens the shipping information.
	const trigger = page.locator(".delivery-estimate-open");
	await trigger.click();
	await expect(
		page.getByRole("dialog", { name: "Thông tin giao hàng" }),
	).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(trigger).toBeFocused();
});
for (const width of [390, 1440])
	test(`"Mua ngay" buys only this product and keeps the rest of the cart at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		// Something already in the cart, ticked.
		await page.goto("/");
		await page.evaluate(
			(v: Record<string, string>) =>
				localStorage.setItem(
					"elimaz-cart-v1",
					JSON.stringify({
						version: 1,
						lines: [{ variantId: v["test-shirt-pink-m"], quantity: 1 }],
					}),
				),
			variantIds("test-shirt-pink-m"),
		);
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		// Pressed again until it takes: right after the page loads React may not have attached yet, and the press is lost.
		const black = page.getByRole("button", {
			name: "Chọn màu Đen",
			exact: true,
		});
		await expect(async () => {
			await black.click();
			await expect(black).toHaveAttribute("aria-pressed", "true", {
				timeout: 500,
			});
		}).toPass({ timeout: 10_000 });
		const buyNow = page
			.locator(".buy-row")
			.getByRole("button", { name: "Mua ngay" });
		// No size yet: same message as adding, and nothing changes.
		await buyNow.click();
		await expect(page.locator(".field-error[role=alert]")).toContainText(
			"Chọn kích cỡ",
		);
		await expect(page).toHaveURL(/chan-vay-chu-a-xoe/);
		await page
			.getByRole("button", { name: "Chọn size M", exact: true })
			.click();
		await buyNow.click();
		await expect(page).toHaveURL(/\/dat-hang$/);
		const summary = page.locator(".checkout-summary");
		await expect(summary).toContainText("Chân váy chữ A xòe");
		await expect(summary).not.toContainText("Sơ mi cổ đức dài tay");
		// The shirt is still in the cart, unticked, for later.
		const stored = await page.evaluate(() => ({
			cart: JSON.parse(localStorage.getItem("elimaz-cart-v1") ?? "{}").lines,
			skip: JSON.parse(localStorage.getItem("elimaz-cart-skip-v1") ?? "[]"),
		}));
		expect(stored.cart).toEqual([
			{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
			{ variantId: variantId("test-skirt-black-m"), quantity: 1 },
		]);
		expect(stored.skip).toEqual([variantId("test-shirt-pink-m")]);
		// Buying it again does not double the quantity.
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		await page
			.getByRole("button", { name: "Chọn màu Đen", exact: true })
			.click();
		await page
			.getByRole("button", { name: "Chọn size M", exact: true })
			.click();
		await page
			.locator(".buy-row")
			.getByRole("button", { name: "Mua ngay" })
			.click();
		await expect(page).toHaveURL(/\/dat-hang$/);
		expect(
			await page.evaluate(
				() => JSON.parse(localStorage.getItem("elimaz-cart-v1") ?? "{}").lines,
			),
		).toContainEqual({
			variantId: variantId("test-skirt-black-m"),
			quantity: 1,
		});
		if (width < 1000) {
			// The phone bar carries both buttons and the chat, nothing spills over.
			await page.goto(productPath("chan-vay-chu-a-xoe"));
			await page.evaluate(() => scrollBy(0, 1600));
			const dock = page.locator(".product-sticky-buy");
			await expect(
				dock.getByRole("button", { name: "Mua ngay" }),
			).toBeVisible();
			await expect(
				dock.getByRole("button", { name: "Thêm vào giỏ" }),
			).toBeVisible();
			await expect(
				dock.getByRole("link", { name: "Chat Zalo với ELIMAZ" }),
			).toBeVisible();
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
		}
	});
