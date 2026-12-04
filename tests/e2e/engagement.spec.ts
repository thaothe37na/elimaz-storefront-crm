import { expect, test } from "@playwright/test";
import {
	NO_EXACT_STOCK,
	onCrm,
	productPath,
	variantId,
	variantIds,
} from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Task 14 (spec 22): engagement flows that are always on, and flagged programmes that stay hidden by default.
test("guest wishlist: save from product, list on /yeu-thich, remove", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	const name = (await page.locator("h1").first().textContent())?.trim() ?? "";
	await page
		.locator(".product-quantity")
		.getByRole("button", { name: "Yêu thích " + name })
		.click();
	await expect(
		page
			.locator(".product-quantity")
			.getByRole("button", { name: "Bỏ yêu thích " + name }),
	).toBeVisible();
	await page.goto("/yeu-thich");
	await expect(
		page.getByRole("heading", { level: 1, name: "Sản phẩm yêu thích" }),
	).toBeVisible();
	await expect(page.locator(".product-grid .product-card")).toHaveCount(1);
	await page.getByRole("button", { name: "Bỏ yêu thích " + name }).click();
	await expect(page.locator(".product-grid .product-card")).toHaveCount(0);
});
test("reviews: empty state and sign-in prompt for guests", async ({ page }) => {
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	await expect(
		page.getByText("Chưa có đánh giá cho sản phẩm này."),
	).toBeVisible();
	await expect(
		page.getByRole("link", { name: "Đăng nhập để đánh giá" }),
	).toBeVisible();
});
test("newsletter needs explicit consent before it records an email", async ({
	page,
}) => {
	await page.goto("/");
	const form = page.locator("footer form.newsletter");
	await form.getByLabel("Email nhận tin").fill("khach.thu@example.com");
	await form.getByRole("button", { name: "Đăng ký" }).click();
	await expect(form.locator("input[name=consent]")).toHaveJSProperty(
		"validity.valid",
		false,
	);
	await form.locator("input[name=consent]").check();
	await form.getByRole("button", { name: "Đăng ký" }).click();
	await expect(page.locator("footer").getByRole("status")).toContainText(
		"Đã ghi nhận đăng ký",
	);
});
test("cẩm nang lists guides and opens one", async ({ page }) => {
	await page.goto("/cam-nang");
	await expect(
		page.getByRole("heading", { level: 1, name: "Cẩm nang mặc đẹp mỗi ngày" }),
	).toBeVisible();
	const first = page.locator("main h2").first();
	const title = (await first.textContent())?.trim() ?? "";
	await first.click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
});
test("flagged programmes are hidden while switched off", async ({ page }) => {
	// Streamed pages answer 200 with the not-found screen once notFound() runs.
	for (const path of [
		"/uu-dai",
		"/uu-dai/flash-sale-ffa3155f",
		"/thanh-vien",
	]) {
		await page.goto(path);
		await expect(
			page.getByRole("heading", {
				level: 1,
				name: "Trang này không còn ở đây",
			}),
			path,
		).toBeVisible();
	}
	await page.goto("/");
	await expect(
		page.locator("footer").getByRole("link", { name: "Ưu đãi", exact: true }),
	).toHaveCount(0);
	await expect(
		page
			.locator("footer")
			.getByRole("link", { name: "Thành viên", exact: true }),
	).toHaveCount(0);
	const flags = await page.evaluate(() =>
		fetch("/api/engagement/promotions").then((r) => r.json()),
	);
	expect(flags.data.flags).toEqual({
		voucher: false,
		flash: false,
		loyalty: false,
	});
	expect(flags.data.programs).toEqual([]);
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	await page.goto("/dat-hang");
	await expect(page.getByText("Thêm ghi chú cho đơn hàng")).toBeVisible();
	await expect(page.getByText("Nhập mã ưu đãi")).toHaveCount(0);
});
test("PDP hints low stock for the chosen size without showing exact stock otherwise", async ({
	page,
}) => {
	test.skip(onCrm, NO_EXACT_STOCK);
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	await page.getByRole("button", { name: "Chọn màu Xanh than" }).click();
	await page.getByRole("button", { name: "Chọn size XL", exact: true }).click();
	await expect(page.locator(".low-stock")).toHaveText("Chỉ còn 3 sản phẩm");
	await page.getByRole("button", { name: "Chọn size L", exact: true }).click();
	await expect(page.locator(".low-stock")).toHaveCount(0);
});
