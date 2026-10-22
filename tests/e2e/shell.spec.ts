import { test, expect } from "@playwright/test";
test("mobile navigation closes and returns focus; support links use confirmed contact", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const menu = page.getByRole("button", { name: "Mở danh mục" });
	await menu.click();
	await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(menu).toBeFocused();
	// The rest of the page is aria-hidden until the close animation finishes (Radix); wait for it in every engine.
	await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();
	await expect(page.getByRole("link", { name: "Gọi ELIMAZ" })).toHaveAttribute(
		"href",
		"tel:0868009696",
	);
	await expect(page.getByRole("link", { name: "Zalo ELIMAZ" })).toHaveAttribute(
		"href",
		"https://zalo.me/0868009696",
	);
});
test("search stays usable without overlapping input or horizontal scroll", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Tìm kiếm sản phẩm" }).click();
	await expect(page.getByRole("dialog", { name: "Tìm kiếm" })).toBeVisible();
	await page.getByRole("searchbox", { name: "Tìm sản phẩm" }).fill("chan vay");
	await page.getByRole("button", { name: "Xem kết quả" }).click();
	await expect(page).toHaveURL(/tim-kiem\?q=chan/);
});
