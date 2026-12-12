import { expect, test } from "@playwright/test";
import { categoryId, onCrm, productPath } from "./fixture-ids";

// Owner 28/10: specifications come from Nhanh attributes (Chất liệu, Kiểu cổ…) only, shown in "Thông tin sản phẩm"
// and offered as filters; a product without any shows none (nothing is guessed from its name). Fixture: EA26.147 has five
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
		await page.goto(productPath("so-mi-co-duc-ea26-147"));
		// "In the source's order": the fixture keeps each model's own order; the CRM keeps one shop-wide order of
		// attributes (catalog attribute position: the seed numbers them as it first meets them, "Họa tiết" before
		// "Kiểu tay"), and the website shows the CRM's order (crm/mapping.ts attributesOf).
		await expect(info.locator("dt")).toContainText([
			"Thương hiệu",
			"Mã sản phẩm",
			"Danh mục",
			"Chất liệu",
			"Form dáng",
			"Kiểu cổ",
			...(onCrm ? ["Họa tiết", "Kiểu tay"] : ["Kiểu tay", "Họa tiết"]),
		]);
		await expect(row("Kiểu tay").locator("dd")).toHaveText(
			"Tay dài măng-sét cài cúc",
		);
		await expect(row("Thương hiệu").locator("dd")).toHaveText("ELIMAZ");
		await expect(row("Kiểu dáng")).toHaveCount(0);
		expect(await fits()).toBe(true);

		// A long value wraps inside the table.
		await page.goto(productPath("so-mi-co-duc-mau-nau"));
		await expect(row("Chất liệu").locator("dd")).toContainText(
			"ít nhăn khi mặc cả ngày ở văn phòng",
		);
		expect(await fits()).toBe(true);

		// SKUs that differ: both values.
		await page.goto(productPath("chan-vay-dang-dai-cap-cao"));
		// The CRM numbers attribute values shop-wide too (Tơ Hàn met first), and the page keeps that order.
		await expect(row("Chất liệu").locator("dd")).toHaveText(
			onCrm ? "Tơ Hàn, Chéo Hàn nhập" : "Chéo Hàn nhập, Tơ Hàn",
		);

		// No Nhanh specification: no rows, even when the name says "chữ A".
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		await expect(row("Kiểu dáng")).toHaveCount(0);
		await expect(row("Chất liệu")).toHaveCount(0);
		// The nightwear model has no variant: not on the CRM source (tests/e2e/fixture-ids.ts NO_VARIANT_MODEL).
		if (!onCrm) {
			await page.goto(productPath("bo-do-ngu-cao-cap"));
			await expect(row("Thương hiệu")).toHaveCount(1);
			await expect(row("Kiểu dáng")).toHaveCount(0);
		}

		// Filters: an attribute is offered once it has two values; one value narrows nothing.
		await page.goto("/san-pham");
		if (width >= 1000) {
			// Laptops (owner 04/11): every attribute is a section of the filter column; a tick applies at once.
			const side = page.getByRole("complementary", { name: "Bộ lọc sản phẩm" });
			for (const name of ["Chất liệu", "Form dáng", "Họa tiết"])
				await expect(side.getByRole("radiogroup", { name })).toBeVisible();
			for (const name of ["Kiểu cổ", "Độ dài", "Kiểu tay", "Kiểu dáng"])
				await expect(side.getByRole("radiogroup", { name })).toHaveCount(0);
			await side
				.getByRole("radiogroup", { name: "Chất liệu" })
				.locator("label", { hasText: /^Tơ Hàn \(\d+\)$/ })
				.click();
		} else {
			await page
				.getByRole("button", { name: "Bộ lọc sản phẩm", exact: true })
				.click();
			const sheet = page.getByRole("dialog", { name: "Bộ lọc" });
			for (const name of ["Chất liệu", "Form dáng", "Họa tiết"])
				await expect(sheet.getByRole("group", { name })).toBeVisible();
			for (const name of ["Kiểu cổ", "Độ dài", "Kiểu tay", "Kiểu dáng"])
				await expect(sheet.getByRole("group", { name })).toHaveCount(0);
			await sheet
				.getByRole("group", { name: "Chất liệu" })
				.getByText("Tơ Hàn", { exact: true })
				.click();
			await sheet.getByRole("button", { name: "Xem kết quả" }).click();
		}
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

		// A link with an old filter parameter opens the plain list.
		await page.goto("/san-pham?form=C%E1%BB%95%20sen");
		await expect(page).toHaveURL(/\/san-pham$/);

		// Inside one category only that category's values are offered.
		await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
		const skirtBox =
			width >= 1000
				? page.getByRole("complementary", { name: "Bộ lọc sản phẩm" })
				: page.getByRole("dialog", { name: "Bộ lọc" });
		if (width < 1000)
			await page
				.getByRole("button", { name: "Bộ lọc sản phẩm", exact: true })
				.click();
		const role = width >= 1000 ? "radiogroup" : "group";
		const skirtMaterials = skirtBox.getByRole(role, { name: "Chất liệu" });
		await expect(
			skirtMaterials.getByText("Chéo Hàn nhập", { exact: false }),
		).toBeVisible();
		await expect(skirtBox.getByRole(role, { name: "Họa tiết" })).toHaveCount(0);
	});
}
