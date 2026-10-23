import { test, expect } from "@playwright/test";
// Search-first home from the owner's brief (2026-10-23): slogan + find box on top, then shelves of products.
for (const width of [390, 1440])
	test(`home is search-first with product shelves at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		const finder = page.getByRole("region", { name: "Thoải mái mua sắm" });
		await expect(finder.getByText("FEEL FREE TO BUY")).toBeVisible();
		await expect(
			finder.getByRole("searchbox", { name: "Tìm sản phẩm" }),
		).toBeVisible();
		const rail = page.getByRole("region", { name: "Danh mục" });
		await expect(rail.getByRole("link", { name: "Sơ mi nữ" })).toBeVisible();
		// Departments without products yet are shown, not linked.
		await expect(rail.getByText("Áo vest nữ").first()).toBeVisible();
		await expect(rail.getByRole("link", { name: /Áo vest/ })).toHaveCount(0);
		await expect(
			page.getByRole("heading", { name: "Mới về", level: 2 }),
		).toBeVisible();
		await expect(
			page
				.getByRole("region", { name: "Sơ mi nữ" })
				.locator(".product-card")
				.first(),
		).toBeVisible();
		await expect(page.locator(".home-campaign")).toHaveCount(0);
		await page.screenshot({
			path: `docs/release/screenshots/home-design-${width}.png`,
			fullPage: true,
		});
		await finder.getByRole("link", { name: "Cổ sen" }).click();
		await expect(page).toHaveURL(/\/tim-kiem\?q=C/);
	});
test("search box on the home opens results", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const box = page
		.getByRole("region", { name: "Thoải mái mua sắm" })
		.getByRole("searchbox", { name: "Tìm sản phẩm" });
	await box.fill("sơ mi");
	await box.press("Enter");
	await expect(page).toHaveURL(/\/tim-kiem\?q=s/);
});
