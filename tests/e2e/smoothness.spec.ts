import { expect, test } from "@playwright/test";
import { variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Audit 2026-10-24: things that made the site feel "giật" on desktop.
test("opening a panel keeps the sticky header and the page width where they were", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1366, height: 800 });
	await page.goto("/san-pham");
	const sort = page.getByRole("button", { name: /^Sắp xếp: / });
	// Scrolled so the sticky header is stuck and the button is on screen (as a shopper would tap it).
	await page.evaluate(() => scrollTo(0, 200));
	await sort.scrollIntoViewIfNeeded();
	const header = page.locator(".site-header");
	const before = await header.boundingBox();
	await sort.click();
	await expect(page.getByRole("dialog")).toBeVisible();
	const during = await header.boundingBox();
	expect(during?.y).toBe(before?.y);
	expect(during?.x).toBe(before?.x);
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);
	expect((await header.boundingBox())?.y).toBe(before?.y);
});

test("a new page opens at the top without sliding the announcement bar away", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/");
	// The first category of the menu (boss's menu 29/10 has no "Tất cả").
	await page
		.getByRole("navigation", { name: "Điều hướng chính" })
		.getByRole("link", { name: "Sơ mi nữ", exact: true })
		.click();
	await expect(page).toHaveURL(/\/san-pham\?categoryId=/);
	await expect(page.locator(".loading-page, .page-skeleton")).toHaveCount(0);
	expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("checkout keeps what was typed after a trip back to the cart", async ({
	page,
}) => {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-black-m"], quantity: 1 }],
				}),
			),
		variantIds("test-skirt-black-m"),
	);
	await page.goto("/dat-hang");
	await page.getByLabel("Họ và tên", { exact: true }).fill("Nguyễn Thị Lan");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0912345678");
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	await page.goto("/gio-hang");
	await page
		// Laptops: the summary's button; phones: the bottom bar's (07/11).
		.locator(".cart-summary, .cart-total-bar")
		.getByRole("link", { name: /^Đặt hàng \(/ })
		.click();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveValue(
		"Nguyễn Thị Lan",
	);
	await expect(page.getByLabel("Số điện thoại", { exact: true })).toHaveValue(
		"0912345678",
	);
	// The restored province and ward show their names (not "Chọn tỉnh/thành") and the fee loads for them.
	await expect(page.locator("#checkout-form")).toContainText(
		"Tỉnh/thành thử nghiệm A",
	);
	await expect(page.locator("#checkout-form")).toContainText(
		"Phường thử nghiệm A",
	);
	await expect(page.locator(".shipping-option").first()).toBeVisible();
});
