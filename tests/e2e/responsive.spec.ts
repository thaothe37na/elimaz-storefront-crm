import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const width of [320, 375, 390, 414, 768, 1440])
	test("no horizontal overflow at " + width, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		for (const route of [
			"/",
			"/san-pham",
			"/bo-suu-tap",
			"/bo-suu-tap/gam-nhe",
			"/san-pham/chan-vay-chu-a-xoe",
			"/gio-hang",
			"/thong-tin/doi-san-pham",
			"/tai-khoan/dang-nhap",
			"/tai-khoan/dang-ky",
			"/tai-khoan/quen-mat-khau",
			"/dat-hang",
		]) {
			if (route === "/gio-hang")
				await page.evaluate(() =>
					localStorage.setItem(
						"elimaz-cart-v1",
						JSON.stringify({
							version: 1,
							lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
						}),
					),
				);
			await page.goto(route);
			await expect(page.locator("h1")).toBeVisible();
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
			expect(
				await page.locator(".site-header, .focus-header").evaluate((header) =>
					[...header.querySelectorAll("a,button")]
						.filter((x) => x.getClientRects().length)
						.every((x) => {
							const r = x.getBoundingClientRect();
							return r.left >= 0 && r.right <= innerWidth;
						}),
				),
			).toBe(true);
		}
	});
test("core shell and product page have no critical/serious automated accessibility violations", async ({
	page,
}) => {
	test.setTimeout(180_000); // 13 pages, each compiled on first visit in dev mode
	for (const route of [
		"/",
		"/san-pham/chan-vay-chu-a-xoe",
		"/tai-khoan/dang-nhap",
		"/tai-khoan/dang-ky",
		"/tai-khoan/quen-mat-khau",
		"/san-pham",
		"/tim-kiem?q=v%C3%A1y",
		"/tra-cuu",
		"/uu-dai",
		"/khong-co-trang-nay",
		"/gio-hang",
		"/dat-hang",
	]) {
		if (route === "/gio-hang")
			await page.evaluate(() =>
				localStorage.setItem(
					"elimaz-cart-v1",
					JSON.stringify({
						version: 1,
						lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
					}),
				),
			);
		await page.goto(route);
		const report = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
			.analyze();
		expect(
			report.violations.filter(
				(v) => v.impact === "critical" || v.impact === "serious",
			),
		).toEqual([]);
	}
});

// Owner 2026-10-24: hints are one size across the site (13px); typed text is 16px on phones (no iOS zoom on focus)
// and 13px in desktop forms. The header search keeps its larger, approved hint.
for (const width of [393, 1440])
	test(`field hints are one size on every form at ${width}`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		await page.evaluate(() =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
				}),
			),
		);
		for (const route of [
			"/dat-hang",
			"/tra-cuu",
			"/thong-tin/lien-he",
			"/thong-tin/cau-hoi",
			"/tai-khoan/dang-ky",
		]) {
			await page.goto(route);
			await page.waitForTimeout(500);
			const odd = await page.evaluate(
				(desktop) =>
					[...document.querySelectorAll("input, textarea")]
						.filter(
							(el) =>
								el.getBoundingClientRect().width > 0 &&
								!el.closest(".searchbar") &&
								(el as HTMLInputElement).placeholder,
						)
						.flatMap((el) => {
							const hint = getComputedStyle(el, "::placeholder").fontSize;
							const text = getComputedStyle(el).fontSize;
							const form = !!el.closest(".form-field");
							const bad =
								hint !== "13px" ||
								(!desktop && text !== "16px") ||
								(desktop && form && text !== "13px");
							return bad
								? [`${(el as HTMLInputElement).placeholder}: ${text}/${hint}`]
								: [];
						}),
				width >= 1000,
			);
			expect(odd, route).toEqual([]);
		}
	});
