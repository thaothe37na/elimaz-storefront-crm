import { expect, test } from "@playwright/test";

test("color changes clear incompatible size; adding keeps exact SKU through reload", async ({
	page,
}) => {
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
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
	await expect(page.getByText("Đen / M", { exact: true })).toBeVisible();
	expect(
		await page.evaluate(() => localStorage.getItem("elimaz-cart-v1")),
	).not.toMatch(/price|recipient|mobile/);
});
test("product policy dialog returns keyboard focus to the button that opened it", async ({
	page,
}) => {
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	// The "Dự kiến nhận hàng" block opens the shipping information.
	const trigger = page.locator(".delivery-estimate-open");
	await trigger.click();
	await expect(
		page.getByRole("dialog", { name: "Thông tin giao hàng" }),
	).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(trigger).toBeFocused();
});
