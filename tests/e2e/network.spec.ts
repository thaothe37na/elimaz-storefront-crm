import { expect, test } from "@playwright/test";

test("offline and recovered connection states keep the page and explain what to do", async ({
	page,
	context,
}) => {
	await page.goto("/gio-hang");
	await context.setOffline(true);
	await page.evaluate(() => window.dispatchEvent(new Event("offline")));
	const status = page
		.getByRole("status")
		.filter({ hasText: "Kết nối đang gián đoạn" });
	await expect(status).toBeVisible();
	await context.setOffline(false);
	await page.evaluate(() => window.dispatchEvent(new Event("online")));
	await expect(
		page.getByRole("status").filter({ hasText: "Đã nối lại kết nối" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Đóng thông báo" }).click();
	await expect(page.getByText("Đã nối lại kết nối")).toHaveCount(0);
});
