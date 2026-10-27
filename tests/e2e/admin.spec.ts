import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";

// Operator area: staff sign-in, checkout pause blocks new orders on the storefront, product hide/show.
test("staff pause checkout and hide a product from the website, then restore both", async ({
	page,
}) => {
	await page.goto("/quan-tri");
	const main = page.getByRole("main");
	await main.getByLabel("Tài khoản").fill("e2e-admin@elimaz.test");
	await main.getByLabel("Mật khẩu").fill("sai-mat-khau");
	await main.getByRole("button", { name: "Đăng nhập" }).click();
	await expect(main.getByRole("alert")).toContainText("không đúng");
	await main.getByLabel("Mật khẩu").fill("e2e-admin-password-1");
	await main.getByRole("button", { name: "Đăng nhập" }).click();
	await expect(
		page.getByRole("heading", { name: "Kết nối Nhanh" }),
	).toBeVisible();
	await expect(page.getByText("Dữ liệu thử; chưa nối Nhanh.")).toBeVisible();
	expect(
		(await new AxeBuilder({ page }).analyze()).violations.filter((v) =>
			["critical", "serious"].includes(v.impact ?? ""),
		),
	).toEqual([]);

	await main.getByLabel("Lý do tạm dừng").fill("Kiểm kê kho");
	await page.getByRole("button", { name: "Tạm dừng nhận đơn" }).click();
	await expect(page.getByText("Đang tạm dừng: Kiểm kê kho")).toBeVisible();
	const paused = await page.request.post("/commerce/v1/checkouts", {
		headers: { Origin: appOrigin() },
		data: {
			quoteId: "00000000-0000-4000-8000-000000000000",
			quoteVersion: 1,
			idempotencyKey: "admin-e2e-paused-1",
		},
	});
	expect([404, 503]).toContain(paused.status());
	await page.getByRole("button", { name: "Mở lại nhận đơn" }).click();
	await expect(page.getByText("Đã mở lại nhận đơn.")).toBeVisible();

	page.once("dialog", (d) => d.accept("Ảnh chưa đúng màu"));
	const row = page.getByRole("row", { name: /Chân váy chữ A xòe/ });
	await row.getByRole("button", { name: "Ẩn" }).click();
	await expect(
		page.getByRole("row", { name: /Đang ẩn: Ảnh chưa đúng màu/ }),
	).toBeVisible();
	const shopper = await page.context().newPage();
	await shopper.goto("/san-pham/chan-vay-chu-a-xoe");
	await expect(
		shopper.getByRole("heading", { name: "Trang này không còn ở đây" }),
	).toBeVisible();
	await page
		.getByRole("row", { name: /Đang ẩn/ })
		.getByRole("button", { name: "Hiển thị lại" })
		.click();
	await expect(page.getByText("Đã hiển thị lại sản phẩm.")).toBeVisible();
	await shopper.goto("/san-pham/chan-vay-chu-a-xoe");
	await expect(
		shopper.getByRole("heading", { level: 1, name: "Chân váy chữ A xòe" }),
	).toBeVisible();
	await expect(
		page.getByText(/checkout.pause · Kiểm kê kho/).first(),
	).toBeVisible();
});
