import { expect, test } from "@playwright/test";
import { productPath } from "./fixture-ids";

test("product page shows the shop's size chart and the chosen size's measurement", async ({
	page,
}) => {
	await page.goto(productPath("chan-vay-chu-a-xoe"));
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

for (const width of [360, 390, 1512]) {
	test(`size chart hint sits on its own line under the heading at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		await page.locator("summary", { hasText: "Bảng size" }).click();
		const heading = page.locator(".size-chart thead th").nth(1);
		const hint = heading.locator("small");
		await expect(hint).toHaveText("đo trên rốn 5 cm");
		await expect(hint).toHaveCSS("display", "block");
		// The hint starts below the heading text, never on the same line.
		const box = await hint.boundingBox();
		const head = await heading.boundingBox();
		expect(box && head && box.y - head.y).toBeGreaterThan(8);
	});
}
