import { expect, type Page, test } from "@playwright/test";
import { productPath } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Owner 17/11 (chốt, mockup "khối mua hàng"):
// 1. Phones: quantity and both buy buttons use the whole width (the 52px kept for the floating Zalo button is gone).
// 2. "Thêm vào giỏ" / "Mua ngay" with no size outlines every size that can be bought in the sale red until one is
//    picked; a sold-out size or one missing in the colour stays grey.
const red = "rgb(192, 57, 43)";
const outline = (page: Page, size: string) =>
	page
		.getByRole("button", { name: `Chọn size ${size}`, exact: true })
		.evaluate((el) => getComputedStyle(el).borderTopColor);

for (const width of [360, 390, 1512])
	test(`buy box and missing size at ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: width > 1000 ? 767 : 800 });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		await page
			.getByRole("button", { name: "Chọn màu Đen", exact: true })
			.click();
		// The buy box ends where the size line ("Hướng dẫn chọn size") ends.
		const gap = await page.evaluate(() => {
			const b = document
				.querySelector(".pinfo .buybox")!
				.getBoundingClientRect();
			const l = document.querySelector(".pinfo .lnk")!.getBoundingClientRect();
			return Math.abs(l.right - b.right);
		});
		expect(gap).toBeLessThanOrEqual(1);
		expect(await outline(page, "M")).not.toBe(red);
		await page.locator(".pinfo .buybox .buy-now").click();
		await expect(page.locator(".pinfo .field-error")).toHaveText(
			"Chọn kích cỡ trước khi thêm vào giỏ.",
		);
		await expect(page.locator(".pinfo .size-choices")).toHaveClass(/need-size/);
		// Colours ease in (button transition): wait for the end state.
		await expect.poll(() => outline(page, "M")).toBe(red);
		// L is sold out in black, XL does not come in black: both stay grey.
		expect(await outline(page, "L")).not.toBe(red);
		expect(await outline(page, "XL")).not.toBe(red);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		).toBe(true);
		// Picking a size clears it.
		await page
			.getByRole("button", { name: "Chọn size M", exact: true })
			.click();
		await expect(page.locator(".pinfo .size-choices")).not.toHaveClass(
			/need-size/,
		);
		await expect(page.locator(".pinfo .field-error")).toHaveText("");
	});

test("the phone buy bar outlines the sizes too, and a new colour clears it", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 664 });
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	const dock = page.locator(".product-sticky-buy");
	await expect(dock).toHaveClass(/\bshow\b/);
	// In dev runs the Next.js tools badge sits over this button, so the click is sent to the button itself.
	await dock.locator(".add-line").dispatchEvent("click");
	await expect(page.locator(".pinfo .size-choices")).toHaveClass(/need-size/);
	await page.getByRole("button", { name: "Chọn màu Đen", exact: true }).click();
	await expect(page.locator(".pinfo .size-choices")).not.toHaveClass(
		/need-size/,
	);
});
