import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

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
	).toHaveCount(4);
	await expect(menu.locator(".menu-category-image img")).toHaveCount(3);
	// Let the sheet's enter motion finish; mid-fade colours are blended and not the real contrast.
	await menu.evaluate((el) =>
		Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
	);
	const box = await menu.boundingBox();
	expect(box?.width).toBe(390);
	// The sheet sits between the header (wordmark and search stay visible) and the tab bar (stays usable).
	const tabBar = page.getByRole("navigation", { name: "Điều hướng nhanh" });
	const bar = await tabBar.boundingBox();
	const header = await page.locator(".site-header").boundingBox();
	// Within a pixel: the menu top is the header bottom rounded to whole pixels.
	expect(
		Math.abs((box?.y ?? 0) - ((header?.y ?? 0) + (header?.height ?? 0))),
	).toBeLessThanOrEqual(1);
	expect(
		Math.abs((box?.y ?? 0) + (box?.height ?? 0) - (bar?.y ?? 0)),
	).toBeLessThanOrEqual(1);
	await expect(
		page.getByRole("search", { name: "Tìm sản phẩm" }),
	).toBeVisible();
	await expect(tabBar.getByRole("link", { name: "Giỏ hàng" })).toBeVisible();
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
	await menu
		.getByRole("link", { name: "Chân váy nữ Chất liệu dễ mặc mỗi ngày" })
		.click();
	await expect(page).toHaveURL(/categoryId=test-skirts/);
	await expect(menu).not.toBeVisible();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Chân váy nữ",
	);
});
for (const width of [390, 1440])
	test(`collection entry and editorial detail at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/bo-suu-tap");
		await expect(
			page.getByRole("heading", { level: 1, name: "Những gợi ý của ELIMAZ" }),
		).toBeVisible();
		await expect(page.locator(".collection-entry")).toHaveCount(3);
		await page.screenshot({
			path: `docs/release/screenshots/collections-design-${width}.png`,
			fullPage: true,
		});
		await page
			.getByRole("link", {
				name: "Khám phá gợi ý Gam màu nhẹ nhàng",
			})
			.click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Gam màu nhẹ nhàng",
		);
		await expect(page.locator(".product-card")).toHaveCount(2);
		await expect(page.locator(".collection-cover img")).toHaveCount(2);
		await page.screenshot({
			path: `docs/release/screenshots/collection-detail-${width}.png`,
			fullPage: true,
		});
	});
test("search preview follows the query and recovers from a read error", async ({
	page,
}) => {
	await page.goto("/");
	const dialog = page.getByRole("search", { name: "Tìm sản phẩm" });
	await dialog
		.getByRole("searchbox", { name: "Tìm sản phẩm", exact: true })
		.click();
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
	// The header field stays; its suggestions close on the new page.
	await expect(page.locator(".header-search-panel")).toHaveCount(0);
});
