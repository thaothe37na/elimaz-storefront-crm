import { expect, test } from "@playwright/test";

// Owner 28/10: specifications come from Nhanh attributes (Chất liệu, Kiểu cổ…), shown in "Thông tin sản phẩm" and
// offered as filters; a product without any shows Kiểu dáng read from its name. Fixture: EA26.147 has five
// specifications, "Sơ mi cổ đức màu nâu" one very long value, "Chân váy dáng dài" SKUs with two materials.
for (const width of [390, 1440]) {
	test(`specifications and filters at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const fits = () =>
			page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
		const info = page.locator(".product-information dl");
		const row = (name: string) =>
			info.locator("div", { has: page.locator("dt", { hasText: name }) });

		// Several specifications, in Nhanh's order, after Danh mục.
		await page.goto("/san-pham/so-mi-co-duc-ea26-147");
		await expect(info.locator("dt")).toContainText([
			"Thương hiệu",
			"Mã sản phẩm",
			"Danh mục",
			"Chất liệu",
			"Form dáng",
			"Kiểu cổ",
			"Kiểu tay",
			"Họa tiết",
		]);
		await expect(row("Kiểu tay").locator("dd")).toHaveText(
			"Tay dài măng-sét cài cúc",
		);
		await expect(row("Thương hiệu").locator("dd")).toHaveText("ELIMAZ");
		await expect(row("Kiểu dáng")).toHaveCount(0);
		expect(await fits()).toBe(true);

		// A long value wraps inside the table.
		await page.goto("/san-pham/so-mi-co-duc-mau-nau");
		await expect(row("Chất liệu").locator("dd")).toContainText(
			"ít nhăn khi mặc cả ngày ở văn phòng",
		);
		expect(await fits()).toBe(true);

		// SKUs that differ: both values.
		await page.goto("/san-pham/chan-vay-dang-dai-cap-cao");
		await expect(row("Chất liệu").locator("dd")).toHaveText(
			"Chéo Hàn nhập, Tơ Hàn",
		);

		// No Nhanh specification: Kiểu dáng from the name; nothing at all: no row.
		await page.goto("/san-pham/chan-vay-chu-a-xoe");
		await expect(row("Kiểu dáng").locator("dd")).toHaveText("Chữ A, Xòe");
		await page.goto("/san-pham/bo-do-ngu-cao-cap");
		await expect(row("Thương hiệu")).toHaveCount(1);
		await expect(row("Kiểu dáng")).toHaveCount(0);

		// Filters: an attribute is offered once it has two values; one value narrows nothing.
		await page.goto("/san-pham");
		await page
			.getByRole("button", { name: "Lọc sản phẩm", exact: true })
			.click();
		const sheet = page.getByRole("dialog", { name: "Bộ lọc" });
		for (const name of ["Chất liệu", "Form dáng", "Họa tiết", "Kiểu dáng"])
			await expect(sheet.getByRole("group", { name })).toBeVisible();
		for (const name of ["Kiểu cổ", "Độ dài", "Kiểu tay"])
			await expect(sheet.getByRole("group", { name })).toHaveCount(0);
		const styles = sheet.getByRole("group", { name: "Kiểu dáng" });
		for (const s of ["Cổ đức", "Cổ sen", "Dài tay", "Chữ A", "Dáng suông"])
			await expect(styles.getByText(s, { exact: true })).toBeVisible();
		await sheet
			.getByRole("group", { name: "Chất liệu" })
			.getByText("Tơ Hàn", { exact: true })
			.click();
		await sheet.getByRole("button", { name: "Xem kết quả" }).click();
		await expect(page).toHaveURL(/tt\.chat-lieu=to-han/);
		await expect(page.locator(".catalog-toolbar > span")).toHaveText(
			"2 sản phẩm",
		);
		await expect(
			page.getByRole("button", { name: "Bỏ lọc Tơ Hàn" }),
		).toBeVisible();
		expect(await fits()).toBe(true);
		await page.getByRole("button", { name: "Bỏ lọc Tơ Hàn" }).click();
		await expect(page).not.toHaveURL(/tt\./);

		// A link shared before attributes came from Nhanh still works.
		await page.goto("/san-pham?form=C%E1%BB%95%20sen");
		await expect(page).toHaveURL(/tt\.kieu-dang=co-sen/);
		await expect(page.locator(".catalog-toolbar > span")).toHaveText(
			"1 sản phẩm",
		);
		await expect(page.getByText("Sơ mi cổ sen màu be").first()).toBeVisible();

		// Inside one category only that category's values are offered.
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
