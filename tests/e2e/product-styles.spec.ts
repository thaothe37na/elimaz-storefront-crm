import { expect, test } from "@playwright/test";

// Owner 28/10: Kiểu dáng is read from the Nhanh product name; a row in Thông tin sản phẩm and a filter on the list.
for (const width of [390, 1440]) {
	test(`Kiểu dáng row and filter at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const fits = () =>
			page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

		await page.goto("/san-pham/chan-vay-chu-a-xoe");
		const row = page.locator(".product-information dl div", {
			has: page.locator("dt", { hasText: "Kiểu dáng" }),
		});
		await expect(row.locator("dd")).toHaveText("Chữ A, Xòe");
		expect(await fits()).toBe(true);
		// No style in the name: no row, rather than an empty or "đang cập nhật" one.
		await page.goto("/san-pham/bo-do-ngu-cao-cap");
		await expect(
			page.locator(".product-information dt", { hasText: "Thương hiệu" }),
		).toHaveCount(1);
		await expect(
			page.locator(".product-information dt", { hasText: "Kiểu dáng" }),
		).toHaveCount(0);

		await page.goto("/san-pham");
		await page
			.getByRole("button", { name: "Lọc sản phẩm", exact: true })
			.click();
		const sheet = page.getByRole("dialog", { name: "Bộ lọc" });
		const styles = sheet.getByRole("group", { name: "Kiểu dáng" });
		await expect(styles.getByText("Tất cả", { exact: true })).toBeVisible();
		for (const s of ["Cổ đức", "Cổ sen", "Dài tay", "Chữ A", "Dáng suông"])
			await expect(styles.getByText(s, { exact: true })).toBeVisible();
		await styles.getByText("Cổ sen", { exact: true }).click();
		await sheet.getByRole("button", { name: "Xem kết quả" }).click();
		await expect(page).toHaveURL(/form=C%E1%BB%95\+sen|form=C%E1%BB%95%20sen/);
		await expect(page.locator(".catalog-toolbar > span")).toHaveText(
			"1 sản phẩm",
		);
		await expect(page.getByText("Sơ mi cổ sen màu be").first()).toBeVisible();
		expect(await fits()).toBe(true);

		// Inside one category only that category's styles are offered.
		await page.goto("/san-pham?categoryId=test-skirts");
		await page
			.getByRole("button", { name: "Lọc sản phẩm", exact: true })
			.click();
		const skirtStyles = page
			.getByRole("dialog", { name: "Bộ lọc" })
			.getByRole("group", { name: "Kiểu dáng" });
		await expect(skirtStyles.getByText("Chữ A", { exact: true })).toBeVisible();
		await expect(skirtStyles.getByText("Cổ đức", { exact: true })).toHaveCount(
			0,
		);
	});
}
