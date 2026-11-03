import { expect, test } from "@playwright/test";

// Owner 28/10 ("học theo SHEIN"): one product grid everywhere, categories in the desktop menu row, no MỚI badge or
// "Đã bán" line on cards.
const columns = async (page: import("@playwright/test").Page) =>
	page
		.locator("main .product-grid")
		.first()
		.evaluate(
			(grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length,
		);

// Lab "Thanh lịch tối giản" (owner 03/11): two columns on phones, four from 760px.
for (const [width, cols] of [
	[390, 2],
	[700, 2],
	[1000, 4],
	[1440, 4],
] as const)
	test(`catalog, search and home share the ${cols}-column grid with 3:4 photos at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		for (const url of ["/san-pham", "/tim-kiem?q=v%C3%A1y", "/"]) {
			await page.goto(url);
			await expect(page.locator("main .product-card").first()).toBeVisible();
			expect(await columns(page)).toBe(cols);
			const box = await page
				.locator("main .product-picture")
				.first()
				.boundingBox();
			expect(
				Math.abs((box?.height ?? 0) / (box?.width ?? 1) - 4 / 3),
			).toBeLessThan(0.02);
			await expect(page.locator(".badge-new, .card-sold")).toHaveCount(0);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
		}
		// "Thiết kế mới" shows its eight newest models: two rows on laptops, four on phones.
		await page.goto("/");
		const latest = page.getByRole("region", { name: "Thiết kế mới" });
		const total = await latest.locator(".product-card").count();
		await expect(latest.locator(".product-card:visible")).toHaveCount(
			Math.min(total, 8),
		);
	});

test("desktop menu row lists every category and marks the open one", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/");
	const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
	// Boss's menu (29/10): the lists the site fills itself, then the categories; no "Tất cả", no "Bộ sưu tập".
	await expect(
		nav.getByRole("link", { name: "Tất cả", exact: true }),
	).toHaveCount(0);
	await expect(nav.getByRole("link", { name: "Bộ sưu tập" })).toHaveCount(0);
	// The category tiles' labels (lab "Mua theo nhu cầu"); a tile without a photo also shows the ELIMAZ mark.
	const names = (
		await page
			.getByRole("navigation", { name: "Danh mục" })
			.locator("a > span:not(.noimg)")
			.allInnerTexts()
	)
		.map((n) => n.trim())
		.filter((n) => n && n !== "Tất cả");
	expect(names.length).toBeGreaterThan(0);
	for (const name of names)
		await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
	await nav.getByRole("link", { name: names[0], exact: true }).click();
	await expect(page).toHaveURL(/categoryId=/);
	await expect(
		nav.getByRole("link", { name: names[0], exact: true }),
	).toHaveAttribute("aria-current", "page");
	await expect(
		nav.getByRole("link", { name: names[1], exact: true }),
	).not.toHaveAttribute("aria-current", "page");
	// The row fits without scrolling at the narrowest desktop width.
	await page.setViewportSize({ width: 1000, height: 900 });
	expect(await nav.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true);
});

test("pointing at a category opens its panel; the chevron opens it without a mouse", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/");
	const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
	// textContent: the band shows names in capitals (CSS), the accessible name keeps their case.
	const name = (
		(await nav.locator(".desktop-nav-item > a").first().textContent()) ?? ""
	).trim();
	const panel = page.locator("#desktop-nav-panel");
	await nav.getByRole("link", { name, exact: true }).hover();
	await expect(panel).toBeVisible();
	await expect(
		panel.getByRole("link", { name: new RegExp(`^Tất cả ${name}$`, "i") }),
	).toBeVisible();
	// Leaving the band and the panel closes it.
	await page.mouse.move(700, 880);
	await expect(panel).toHaveCount(0);
	// Keyboard / touch: the chevron toggles it; Escape closes.
	await nav
		.getByRole("button", { name: new RegExp(`^Mở danh mục ${name}$`, "i") })
		.click();
	await expect(panel).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(panel).toHaveCount(0);
	// The row never scrolls sideways at laptop widths.
	for (const width of [1000, 1280, 1512]) {
		await page.setViewportSize({ width, height: 900 });
		expect(await nav.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(
			true,
		);
	}
});
