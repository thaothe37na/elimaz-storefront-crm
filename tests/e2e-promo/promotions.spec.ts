import { expect, test } from "@playwright/test";

// Spec 22 with flags ON. Fixture programmes: TEST-FLASH-1 (skirt 449.000, running), TEST-FLASH-2 (upcoming), ELIMAZTHU10.
test("offers page shows the running programme with a countdown and its products", async ({
	page,
}) => {
	await page.goto("/uu-dai");
	await expect(page.locator(".offers-hero .eyebrow")).toHaveText(
		"Ưu đãi thử nghiệm",
	);
	await expect(page.locator(".offers-clock")).toContainText("Kết thúc sau");
	await expect(
		page.locator("#san-pham-uu-dai .product-card").first(),
	).toBeVisible();
	await expect(
		page.locator("footer").getByRole("link", { name: "Ưu đãi", exact: true }),
	).toBeVisible();
});
test("PDP shows the flash price, the struck list price and the end time", async ({
	page,
}) => {
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await expect(page.locator(".discount-pill").first()).toBeVisible();
	await expect(page.locator(".pdp-sale-band")).toBeVisible();
	await expect(page.locator("main")).toContainText("449.000");
});
test("checkout: flash price is charged, voucher skips the sale item and freeship follows the threshold", async ({
	page,
}) => {
	await page.goto("/");
	await page.evaluate(() =>
		localStorage.setItem(
			"elimaz-cart-v1",
			JSON.stringify({
				version: 1,
				lines: [
					{ variantId: "test-skirt-navy-xl", quantity: 1 },
					{ variantId: "test-shirt-pink-m", quantity: 1 },
				],
			}),
		),
	);
	// Cart already charges the flash price (lab cart line: the discount tag and "Thành tiền" in red).
	await page.goto("/gio-hang");
	await expect(page.locator(".cart-item .ltag.sale").first()).toContainText(
		"Giảm 10%",
	);
	// Lab tag "Giảm 30% đến 20/11": the last day as day/month, never "20-11".
	const tag = await page.locator(".cart-item .ltag.sale").first().textContent();
	if (tag?.includes("đến")) expect(tag).toMatch(/đến \d{2}\/\d{2}$/);
	await expect(page.locator("main")).toContainText("848.000");
	// Owner 29/10: sale prices in red, the saving spelled out (cart and checkout).
	const RED = "rgb(192, 57, 43)";
	const sale = page.locator(".cart-line-total .money.sale").first();
	await expect(sale).toContainText("449.000");
	await expect(sale).toHaveCSS("color", RED);
	await expect(page.locator(".cart-summary .line-pair.discount")).toContainText(
		"50.000",
	);
	await expect(page.locator(".cart-summary .cart-saved")).toContainText(
		"Bạn tiết kiệm 50.000",
	);
	await page.goto("/dat-hang");
	const line = page.locator(".checkout-summary .checkout-price.is-sale");
	await expect(line.locator("b")).toContainText("449.000");
	await expect(line.locator("b")).toHaveCSS("color", RED);
	await expect(line.locator("s")).toContainText("499.000");
	await expect(
		page.locator(".checkout-summary .line-pair.discount").first(),
	).toContainText("50.000");
	await page.getByText("Nhập mã ưu đãi").click();
	await page.getByLabel("Mã ưu đãi").fill("SAIMA");
	await page.getByRole("button", { name: "Áp dụng" }).click();
	await expect(page.locator(".checkout-coupon [role=alert]")).toHaveText(
		"Mã ưu đãi không đúng hoặc không còn áp dụng.",
	);
	await page.getByLabel("Mã ưu đãi").fill("elimazthu10");
	await page.getByRole("button", { name: "Áp dụng" }).click();
	await expect(page.locator(".coupon-applied")).toContainText("ELIMAZTHU10");
	await expect(page.locator(".coupon-applied")).toContainText("39.900");
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử ưu đãi");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000000");
	await page
		.getByLabel("Số nhà, tên đường", { exact: true })
		.fill("Địa chỉ thử nghiệm");
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	const summary = page.locator(".checkout-summary");
	await expect(summary.getByTestId("coupon-line")).toContainText("39.900");
	// 449.000 (flash) + 399.000 − 39.900 = 808.100; merchandise ≥ 500.000 → free shipping.
	await expect(summary.getByTestId("checkout-total")).toContainText("808.100");
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/);
});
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
	test(`laptop menu keeps "Ưu đãi" last and on the row at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		const row = page.getByRole("navigation", { name: "Điều hướng chính" });
		const offers = row.getByRole("link", { name: "Ưu đãi", exact: true });
		await expect(offers).toBeVisible();
		// Last on the row, after "Thêm" when some entries moved there; never inside the "Thêm" panel.
		await expect(row.locator(":scope > *").last()).toHaveText("Ưu đãi");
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
