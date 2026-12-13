import { expect, test } from "@playwright/test";
import { restoreFixtureStockOnCrm } from "../e2e/crm-staff";

restoreFixtureStockOnCrm();

test("membership page and footer entry are visible while loyalty is on", async ({
	page,
}) => {
	await page.goto("/thanh-vien");
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "Tích điểm khi mua sắm cùng ELIMAZ",
		}),
	).toBeVisible();
	await expect(page.locator("main")).toContainText("1.000đ");
	await expect(
		page.locator("footer").getByRole("link", { name: "Thành viên" }),
	).toBeVisible();
});
for (const width of [800, 1000, 1280, 1512]) {
	// Owner 05/11 ("Bỏ mục Ưu đãi"): the menu row has no "Ưu đãi" entry, not even inside "Thêm", while offers run;
	// the flash sale block on the home carries them instead.
	test(`laptop menu has no "Ưu đãi" entry and stays on one row at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		const row = page.getByRole("navigation", { name: "Điều hướng chính" });
		await expect(row).toBeVisible();
		await expect(
			row.getByRole("link", { name: "Ưu đãi", exact: true }),
		).toHaveCount(0);
		const more = row.getByRole("button", { name: "Thêm" });
		if (await more.count()) {
			await more.click();
			await expect(
				page
					.locator("#desktop-nav-panel")
					.getByRole("link", { name: "Ưu đãi", exact: true }),
			).toHaveCount(0);
			await page.keyboard.press("Escape");
		}
		// One line, inside the window: no entry wraps and the row never scrolls.
		const box = await row.evaluate((nav) => ({
			overflow: nav.scrollWidth - nav.clientWidth,
			tall: [...nav.children].filter(
				(c) => c.getBoundingClientRect().height > 46,
			).length,
			right: Math.max(
				...[...nav.children].map((c) => c.getBoundingClientRect().right),
			),
		}));
		expect(box.overflow).toBeLessThanOrEqual(0);
		expect(box.tall).toBe(0);
		expect(box.right).toBeLessThanOrEqual(width);
	});
}
