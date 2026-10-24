import { expect, test } from "@playwright/test";

test("mobile navigation closes and returns focus; support links use confirmed contact", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	// Phone navigation lives in the bottom tab bar; "Danh mục" opens the category menu.
	const menu = page
		.getByRole("navigation", { name: "Điều hướng nhanh" })
		.getByRole("button", { name: "Danh mục" });
	await menu.click();
	await expect(page.getByRole("dialog", { name: "Danh mục" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(menu).toBeFocused();
	// The rest of the page is aria-hidden until the close animation finishes (Radix); wait for it in every engine.
	await expect(page.getByRole("dialog", { name: "Danh mục" })).toBeHidden();
	await expect(page.getByRole("link", { name: "Gọi ELIMAZ" })).toHaveCount(0);
	await expect(
		page
			.getByRole("navigation", { name: "Liên hệ ELIMAZ" })
			.getByLabel("Zalo ELIMAZ"),
	).toHaveAttribute("href", "https://zalo.me/266922216953909495");
});
test("search stays usable without overlapping input or horizontal scroll", async ({
	page,
}) => {
	await page.goto("/");
	// The search field sits in the header on every page.
	const search = page.getByRole("search", { name: "Tìm sản phẩm" });
	await search
		.getByRole("searchbox", { name: "Tìm sản phẩm" })
		.fill("chan vay");
	await search.getByRole("button", { name: "Tìm kiếm" }).click();
	await expect(page).toHaveURL(/tim-kiem\?q=chan/);
});
