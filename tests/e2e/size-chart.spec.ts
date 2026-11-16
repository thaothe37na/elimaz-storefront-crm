import { expect, test } from "@playwright/test";

test("product page shows the shop's size chart and the chosen size's measurement", async ({
	page,
}) => {
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await page.getByRole("button", { name: "Chọn màu Đen", exact: true }).click();
	await page.getByRole("button", { name: "Chọn size M", exact: true }).click();
	await expect(page.locator(".size-hint")).toHaveText("· Vòng eo 70–74 cm");
	await page.locator("summary", { hasText: "Bảng size" }).click();
	const table = page.locator(".size-chart table").first();
	await expect(table).toContainText("đo trên rốn 5 cm");
	await expect(table.locator('tr[aria-current="true"]')).toContainText(
		"70–74 cm",
	);
	// The size guide shows the same chart instead of an empty "đang cập nhật" table.
	await page.getByRole("button", { name: "Hướng dẫn chọn size" }).click();
	const dialog = page.getByRole("dialog", { name: "Hướng dẫn size" });
	await expect(dialog.locator(".size-chart")).toContainText("78–83 cm");
	await expect(
		dialog.getByText("Thông số của mẫu đang được cập nhật"),
	).toHaveCount(0);
});
