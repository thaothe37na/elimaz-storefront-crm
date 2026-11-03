import { expect, test } from "@playwright/test";

// Fixture mode stands in for the CRM delivery times with 3–5 days.
const dates = /Thứ (Hai|Ba|Tư|Năm|Sáu|Bảy)|Chủ nhật/;

test("product page shows the expected delivery dates merged with the delivery row", async ({
	page,
}) => {
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	const block = page.locator(".delivery-estimate");
	await expect(block).toContainText("Dự kiến nhận hàng:");
	await expect(block.locator("strong")).toContainText(dates);
	await expect(block).toContainText("Miễn phí giao từ 500.000");
	await expect(block).toContainText("Thanh toán khi nhận hàng");
	// The old separate "Giao hàng" row is gone (no duplicate).
	await expect(
		page.getByRole("button", { name: /^Giao hàng Miễn phí/ }),
	).toHaveCount(0);
	// The row itself is the button (lab "Thanh lịch tối giản" perks row).
	await block.click();
	await expect(
		page.getByRole("dialog", { name: "Thông tin giao hàng" }),
	).toBeVisible();
});

test("checkout shows the expected delivery dates for the chosen province", async ({
	page,
}) => {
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
	await page.goto("/dat-hang");
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	const line = page.locator("#shipping-section .delivery-estimate");
	await expect(line).toContainText(
		"Dự kiến nhận hàng tại Tỉnh/thành thử nghiệm A:",
	);
	await expect(line.locator("strong")).toContainText(dates);
});
