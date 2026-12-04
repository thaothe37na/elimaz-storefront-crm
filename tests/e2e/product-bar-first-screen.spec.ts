import { expect, type Page, test } from "@playwright/test";
import { productPath } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Owner 17/11 (chốt, mockup "thanh mua ở màn hình đầu"): the product buy bar shows whenever the buy row is not fully
// on screen, on phones too. In the Facebook app the first screen held only the photo, with "Mua ngay" about two
// screens down; now price and both buttons are there from the first screen. The bar hides while the buy row is in
// view and comes back once it has scrolled past. Phone sizes are the screen left inside the Facebook app (and one
// plain Safari height); laptops keep their rule.
const sizes = [
	{ width: 360, height: 560 },
	{ width: 390, height: 664 },
	{ width: 430, height: 760 },
	{ width: 390, height: 750 },
	{ width: 1280, height: 720 },
	{ width: 1512, height: 767 },
];

const rowInView = (page: Page) =>
	page.locator(".buy-row").evaluate((row) => {
		const r = row.getBoundingClientRect();
		return r.top >= 0 && r.bottom <= innerHeight;
	});

async function expectBar(page: Page, shown: boolean) {
	const dock = page.locator(".product-sticky-buy");
	if (shown) {
		await expect(dock).toHaveClass(/\bshow\b/);
		await expect(dock).not.toHaveAttribute("aria-hidden", "true");
	} else {
		await expect(dock).not.toHaveClass(/\bshow\b/);
		await expect(dock).toHaveAttribute("aria-hidden", "true");
	}
}

for (const { width, height } of sizes) {
	test(`buy bar follows the buy row at ${width}×${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		await expect(page.locator(".buy-row")).toBeVisible();
		const dock = page.locator(".product-sticky-buy");

		// First screen: the bar shows exactly when the buy row is not fully on screen.
		const inView = await rowInView(page);
		if (width < 760) expect(inView).toBe(false); // every phone height here
		await expectBar(page, !inView);

		if (!inView) {
			// Price and both buttons sit inside the first screen, nothing spills sideways.
			await expect
				.poll(() => dock.evaluate((e) => getComputedStyle(e).transform))
				.toBe("none");
			for (const part of [".dk-meta .money", ".add-line", ".buy-now"]) {
				const box = (await dock.locator(part).boundingBox())!;
				expect(box.y + box.height).toBeLessThanOrEqual(height);
				expect(box.x + box.width).toBeLessThanOrEqual(width);
			}
			if (width < 760)
				// The bar has its own chat square; the floating Zalo button gives way.
				await expect(page.locator(".contact-actions")).toBeHidden();
		}
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);

		// Buy row in view: the bar hides, so there are never two sets of buttons on screen.
		await page
			.locator(".buy-row")
			.evaluate((row) => row.scrollIntoView({ block: "center" }));
		await expect.poll(() => rowInView(page)).toBe(true);
		await expectBar(page, false);

		// Scrolled past it: the bar comes back.
		await page.evaluate(() => scrollBy(0, 1600));
		await expectBar(page, true);
	});
}

test("phone first screen: Mua ngay in the bar without a size leads to the sizes", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 664 });
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	const dock = page.locator(".product-sticky-buy");
	await expectBar(page, true);
	await dock.getByRole("button", { name: "Mua ngay" }).click();
	await expect(page).toHaveURL(/\/san-pham\/chan-vay-chu-a-xoe/);
	await expect
		.poll(() =>
			page.locator(".pinfo .sizes").evaluate((e) => {
				const r = e.getBoundingClientRect();
				return r.top >= 0 && r.bottom <= innerHeight;
			}),
		)
		.toBe(true);
});
