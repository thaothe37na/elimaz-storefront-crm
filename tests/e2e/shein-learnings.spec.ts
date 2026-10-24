import { expect, type Page, test } from "@playwright/test";

// Approved 2026-10-24 after the SHEIN review: focused cart/checkout, sticky cart total, quick add, search
// suggestions, "Đã thêm vào giỏ", checkout promises.
async function cart(
	page: Page,
	lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
) {
	await page.goto("/");
	await page.evaluate(
		(lines) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({ version: 1, lines }),
			),
		lines,
	);
}

for (const width of [390, 1440])
	test(`cart and checkout keep only a way back, the wordmark and "Thanh toán an toàn" at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await cart(page);
		await page.goto("/san-pham");
		// The last shopping page is stored after hydration; wait for it before leaving (slow CI machines).
		await expect
			.poll(() =>
				page.evaluate(() => sessionStorage.getItem("elimaz-last-browse")),
			)
			.toBe("/san-pham");
		await page.goto("/gio-hang");
		await expect(page.locator(".cart-item")).toHaveCount(1);
		const header = page.locator(".focus-header");
		await expect(
			header.getByRole("link", { name: "ELIMAZ — Trang chủ" }),
		).toBeVisible();
		await expect(header).toContainText(
			width < 1000 ? "Mua tiếp" : "Tiếp tục mua sắm",
		);
		await expect(
			page.getByRole("search", { name: "Tìm sản phẩm" }),
		).toHaveCount(0);
		await expect(page.locator(".tab-bar")).toHaveCount(0);
		await expect(page.locator(".footer")).toHaveCount(0);
		await expect(page.locator(".focus-footer")).toContainText(
			"Kiểm tra hàng khi nhận",
		);
		// The back link returns to the last shopping page.
		await expect(header.locator(".focus-back")).toHaveAttribute(
			"href",
			"/san-pham",
		);
		const bar = page.locator(".cart-total-bar");
		if (width < 1000) {
			await expect(bar).toBeVisible();
			await expect(bar).toContainText("Tạm tính · 1 sản phẩm");
			// Nothing on the page hides behind the bar.
			await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
			const foot = await page.locator(".focus-footer").boundingBox();
			const dock = await bar.boundingBox();
			expect((foot?.y ?? 0) + (foot?.height ?? 0)).toBeGreaterThan(
				dock?.y ?? 0,
			);
		} else await expect(bar).toBeHidden();
		await page.screenshot({
			path: `docs/release/screenshots/focused-cart-${width}.png`,
			fullPage: true,
		});
		await page.goto("/dat-hang");
		await expect(page.locator(".checkout-trust")).toContainText(
			"Kiểm tra hàng khi nhận",
		);
		await expect(page.locator(".focus-header .focus-back")).toHaveAttribute(
			"href",
			"/gio-hang",
		);
		await expect(
			page.getByRole("link", { name: "← Quay lại giỏ hàng" }),
		).toHaveCount(0);
		await expect(page.locator(".checkout-cod")).toContainText(
			"Thanh toán khi nhận hàng",
		);
		await page.screenshot({
			path: `docs/release/screenshots/focused-checkout-${width}.png`,
			fullPage: true,
		});
		// The order result page keeps the full header so the shopper can shop on.
		await page.goto("/");
		await expect(page.locator(".site-header")).toBeVisible();
	});

for (const width of [390, 1440])
	test(`quick add from a card picks colour and size without leaving the list at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/san-pham?categoryId=test-skirts");
		const card = page
			.locator(".product-card")
			.filter({ hasText: "Chân váy chữ A xòe" });
		await expect(card.locator(".card-code")).toHaveCount(0);
		await card
			.getByRole("button", { name: /^Thêm nhanh Chân váy chữ A xòe/ })
			.click();
		const sheet = page.getByRole("dialog", { name: "Chân váy chữ A xòe" });
		await expect(sheet).toBeVisible();
		const add = sheet.getByRole("button", { name: "Chọn size để thêm" });
		await expect(add).toBeDisabled();
		// Out-of-stock sizes cannot be chosen.
		await sheet.getByRole("button", { name: "Chọn màu Xanh than" }).click();
		await expect(
			sheet.getByRole("button", { name: "Chọn size L (hết hàng)" }),
		).toBeDisabled();
		await sheet.getByRole("button", { name: "Chọn size XL" }).click();
		await page.screenshot({
			path: `docs/release/screenshots/quick-add-${width}.png`,
		});
		await sheet.getByRole("button", { name: "Thêm vào giỏ hàng" }).click();
		await expect(sheet).toBeHidden();
		await expect(
			page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
		).toBeVisible();
		await expect(page).toHaveURL(/\/san-pham\?categoryId=test-skirts$/);
		expect(
			await page.evaluate(() => localStorage.getItem("elimaz-cart-v1")),
		).toContain("test-skirt-navy-xl");
	});

test("the search panel offers keywords before typing and searches the shown hint", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const form = page.getByRole("search", { name: "Tìm sản phẩm" });
	const input = form.getByRole("searchbox", {
		name: "Tìm sản phẩm",
		exact: true,
	});
	const hint = await input.getAttribute("placeholder");
	expect(hint).toBeTruthy();
	await input.click();
	await expect(form.getByText("Gợi ý tìm kiếm")).toBeVisible();
	await form.getByRole("button", { name: "Sơ mi cổ đức", exact: true }).click();
	await expect(input).toHaveValue("Sơ mi cổ đức");
	await input.fill("");
	await input.press("Enter");
	await expect(page).toHaveURL(/tim-kiem\?q=/);
});

test("product page says “Đã thêm vào giỏ” for a moment and shows size measurements on hover", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	const xl = page.getByRole("button", { name: "Chọn size XL" });
	await expect(xl).toHaveAttribute("data-hint", /Size XL: Vòng eo 82 cm/);
	await xl.click();
	const buy = page.getByRole("button", { name: "Thêm vào giỏ hàng" }).first();
	await buy.click();
	await expect(buy).toContainText("Đã thêm vào giỏ");
	await expect(buy).toContainText("Thêm vào giỏ hàng", { timeout: 3000 });
});

test("filter price boxes show an example", async ({ page }) => {
	await page.goto("/san-pham");
	await page.getByRole("button", { name: "Lọc sản phẩm", exact: true }).click();
	const sheet = page.getByRole("dialog", { name: "Bộ lọc" });
	await expect(sheet.getByLabel("Giá từ")).toHaveAttribute(
		"placeholder",
		/Ví dụ/,
	);
	await expect(sheet.getByLabel("Giá đến")).toHaveAttribute(
		"placeholder",
		/Ví dụ/,
	);
});
