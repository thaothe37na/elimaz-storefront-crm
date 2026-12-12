import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { productPath, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

for (const width of [320, 375, 390, 414, 768, 1440])
	test("no horizontal overflow at " + width, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		for (const route of [
			"/",
			"/san-pham",
			productPath("chan-vay-chu-a-xoe"),
			"/gio-hang",
			"/thong-tin/doi-san-pham",
			"/tai-khoan/dang-nhap",
			"/tai-khoan/dang-ky",
			"/tai-khoan/quen-mat-khau",
			"/dat-hang",
		]) {
			if (route === "/gio-hang")
				await page.evaluate(
					(v: Record<string, string>) =>
						localStorage.setItem(
							"elimaz-cart-v1",
							JSON.stringify({
								version: 1,
								lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
							}),
						),
					variantIds("test-skirt-navy-xl"),
				);
			await page.goto(route);
			await expect(page.locator("h1")).toBeVisible();
			expect(
				await page.evaluate(() =>
					document.documentElement.scrollWidth <= innerWidth
						? ""
						: `${location.pathname} ${document.documentElement.scrollWidth}px: ` +
							[...document.querySelectorAll("body *")]
								.filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
								.slice(0, 4)
								.map((e) => `${e.tagName}.${[...e.classList].join(".")}`)
								.join(", "),
				),
			).toBe("");
			expect(
				await page.locator(".site-header, .focus-header").evaluate((header) =>
					[...header.querySelectorAll("a,button")]
						.filter((x) => x.getClientRects().length)
						.filter((x) => {
							const r = x.getBoundingClientRect();
							return r.left < 0 || r.right > innerWidth;
						})
						.map((x) => `${location.pathname}: ${x.textContent?.trim()}`),
				),
			).toEqual([]);
		}
	});
test("core shell and product page have no critical/serious automated accessibility violations", async ({
	page,
}) => {
	test.setTimeout(180_000); // 13 pages, each compiled on first visit in dev mode
	for (const route of [
		"/",
		productPath("chan-vay-chu-a-xoe"),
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
			await page.evaluate(
				(v: Record<string, string>) =>
					localStorage.setItem(
						"elimaz-cart-v1",
						JSON.stringify({
							version: 1,
							lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
						}),
					),
				variantIds("test-skirt-navy-xl"),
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

// Owner 2026-10-24: hints are one size across the site. Since the lab "Thanh lịch tối giản" (03/11) that size is
// the field's own 16px on every width.
for (const width of [393, 1440])
	test(`field hints are one size on every form at ${width}`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		await page.evaluate(
			(v: Record<string, string>) =>
				localStorage.setItem(
					"elimaz-cart-v1",
					JSON.stringify({
						version: 1,
						lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
					}),
				),
			variantIds("test-skirt-navy-xl"),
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
			// Lab "Thanh lịch tối giản" fields: the hint is the field's own 16px text, softened in colour, on every
			// width (16px also stops iOS zooming into the field).
			const odd = await page.evaluate(() =>
				[...document.querySelectorAll("input, textarea")]
					.filter(
						(el) =>
							el.getBoundingClientRect().width > 0 &&
							(el as HTMLInputElement).placeholder,
					)
					.flatMap((el) => {
						const hint = getComputedStyle(el, "::placeholder").fontSize;
						const text = getComputedStyle(el).fontSize;
						return hint !== "16px" || text !== "16px"
							? [`${(el as HTMLInputElement).placeholder}: ${text}/${hint}`]
							: [];
					}),
			);
			expect(odd, route).toEqual([]);
		}
	});
