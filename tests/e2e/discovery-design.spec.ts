import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openSearch } from "./search";
import { categoryId, onCrm } from "./fixture-ids";

test("mobile category menu has image categories and support navigation", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	await page
		.getByRole("navigation", { name: "Điều hướng nhanh" })
		.getByRole("button", { name: "Danh mục" })
		.click();
	const menu = page.getByRole("dialog", { name: "Danh mục" });
	await expect(
		menu
			.getByRole("navigation", { name: "Danh mục sản phẩm" })
			.getByRole("link"),
	).toHaveCount(onCrm ? 3 : 4); // on the CRM the nightwear category is "Sắp ra mắt" (NO_VARIANT_MODEL)
	await expect(menu.locator(".menu-category-image img")).toHaveCount(3);
	// Let the sheet's enter motion finish; mid-fade colours are blended and not the real contrast.
	await menu.evaluate((el) =>
		Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
	);
	const box = await menu.boundingBox();
	// Lab "Thanh lịch tối giản" (03/11): a drawer from the left, full height, the page dimmed behind it.
	expect(box?.x).toBe(0);
	expect(box?.y).toBe(0);
	expect(box?.height).toBe(844);
	expect(box?.width).toBeGreaterThan(320);
	expect(box?.width).toBeLessThan(390);
	await expect(page.locator(".dialog-overlay")).toBeVisible();
	const axe = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
		.analyze();
	expect(
		axe.violations.filter(
			(v) => v.impact === "critical" || v.impact === "serious",
		),
	).toEqual([]);
	await menu.screenshot({
		path: "docs/release/screenshots/menu-design-390.png",
	});
	await menu.getByRole("link", { name: "Chân váy nữ", exact: true }).click();
	await expect(page).toHaveURL(
		new RegExp(`categoryId=${categoryId("test-skirts")}`),
	);
	await expect(menu).not.toBeVisible();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Chân váy nữ",
	);
});
// "Bộ sưu tập" was removed (owner 28/10): old links land on the product list.
test("old collection and shelf links open the product list", async ({
	page,
}) => {
	for (const path of [
		"/bo-suu-tap",
		"/bo-suu-tap/gam-nhe",
		"/goi-y/mau-moi-nen-thu",
	]) {
		await page.goto(path);
		await expect(page).toHaveURL(/\/san-pham$/);
	}
	await expect(
		page
			.getByRole("navigation", { name: "Điều hướng chính" })
			.getByRole("link", { name: "Bộ sưu tập" }),
	).toHaveCount(0);
});
test("search preview follows the query and recovers from a read error", async ({
	page,
}) => {
	await page.goto("/");
	const dialog = await openSearch(page);
	await dialog
		.getByRole("searchbox", { name: "Tìm sản phẩm", exact: true })
		.fill("chan vay");
	await expect(dialog.locator(".search-preview-item")).toHaveCount(2);
	await dialog.screenshot({
		path: "docs/release/screenshots/search-preview.png",
	});
	await dialog
		.getByRole("searchbox", { name: "Tìm sản phẩm", exact: true })
		.fill("does-not-exist");
	await expect(
		dialog.getByText("Chưa tìm thấy “does-not-exist”"),
	).toBeVisible();
	await page.route("**/commerce/v1/catalog?*", (route) =>
		route.fulfill({
			status: 503,
			contentType: "application/json",
			body: JSON.stringify({ error: { code: "CRM_UNAVAILABLE" } }),
		}),
	);
	await dialog
		.getByRole("searchbox", { name: "Tìm sản phẩm", exact: true })
		.fill("so mi");
	await expect(
		dialog.getByRole("button", { name: "Thử lại tìm kiếm" }),
	).toBeVisible();
	await page.unroute("**/commerce/v1/catalog?*");
	await dialog.getByRole("button", { name: "Thử lại tìm kiếm" }).click();
	await expect(dialog.locator(".search-preview-item")).toHaveCount(4);
	await dialog.locator(".search-preview-item").first().click();
	await expect(page).toHaveURL(/san-pham\/so-mi/);
	// The search closes on the new page.
	await expect(page.locator(".header-search-panel")).toHaveCount(0);
});
