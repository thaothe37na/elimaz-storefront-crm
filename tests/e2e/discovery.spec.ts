import { expect, test } from "@playwright/test";

test("filter and sort change source results and persist in URL", async ({
	page,
}) => {
	await page.goto("/san-pham");
	await page.getByRole("button", { name: "Lọc sản phẩm", exact: true }).click();
	const sheet = page.getByRole("dialog", { name: "Bộ lọc" });
	await sheet.getByLabel("Màu sắc").selectOption("Đen");
	await sheet.getByRole("radio", { name: "M", exact: true }).check();
	await sheet.getByRole("button", { name: "Xem kết quả" }).click();
	await expect(page).toHaveURL(/color=/);
	await expect(
		page.getByRole("button", { name: "Bỏ lọc Size M" }),
	).toBeVisible();
	await expect(page.locator(".product-card")).toHaveCount(3);
	// Default order is newest first (design "Mới nhất").
	await expect(page.locator(".product-card h3")).toHaveText([
		"Chân váy dáng dài cạp cao",
		"Quần suông trơn",
		"Chân váy chữ A xòe",
	]);
	await page.reload();
	await expect(page.locator(".product-card")).toHaveCount(3);
	await page.getByRole("button", { name: "Bỏ bộ lọc" }).click();
	await expect(page).not.toHaveURL(/color=/);
	await page.getByRole("button", { name: "Sắp xếp", exact: true }).click();
	await page.getByRole("option", { name: "Giá tăng dần" }).click();
	await expect(page).toHaveURL(/sort=price-asc/);
});
test("load more uses the same query-bound cursor, no duplicate cards", async ({
	page,
}) => {
	await page.goto("/san-pham?size=1&sort=price-asc");
	await expect(page.locator(".product-card")).toHaveCount(1);
	await page.getByRole("button", { name: "Xem thêm sản phẩm" }).click();
	await expect(page.locator(".product-card")).toHaveCount(2);
	await expect(page.locator(".product-card").first()).toContainText("Sơ mi");
});
test("Vietnamese search handles accents and empty results without inventing products", async ({
	page,
}) => {
	await page.goto("/tim-kiem?q=chan%20vay");
	await expect(page.locator(".product-card")).toHaveCount(2);
	await page.goto("/tim-kiem?q=does-not-exist");
	await expect(
		page.getByRole("heading", { name: "Chưa tìm thấy sản phẩm" }),
	).toBeVisible();
});
