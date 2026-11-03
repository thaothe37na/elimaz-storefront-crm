import type { Page } from "@playwright/test";

/**
 * Opens the header search (lab "Thanh lịch tối giản", owner 03/11/2026): "Tìm kiếm" on laptops, the magnifier on
 * phones. Returns the "Tìm sản phẩm" search region (field and suggestions).
 */
export async function openSearch(page: Page) {
	await page
		.locator(".header-search-open:visible, .header-search-icon:visible")
		.first()
		.click();
	return page.getByRole("search", { name: "Tìm sản phẩm" });
}
