import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { movedToCrm, onCrm, productPath } from "./fixture-ids";

// Operator area: staff sign-in, checkout pause blocks new orders on the storefront. What is on sale comes from
// the shop source only (owner 28/10): there is no hide switch here, and the product stays on the website.
// Task 222: the source card is "Nguồn dữ liệu" (was "Kết nối Nhanh"); written, not run yet (E2E at the trial server).
test("staff pause checkout and restore it; products are not managed here", async ({
	page,
}) => {
	test.skip(
		onCrm,
		movedToCrm(
			"The web-order pause (and the source card reads the CRM, not the fixture)",
		),
	);
	await page.goto("/quan-tri");
	const main = page.getByRole("main");
	await main.getByLabel("Tài khoản").fill("e2e-admin@elimaz.test");
	await main.getByLabel("Mật khẩu").fill("sai-mat-khau");
	await main.getByRole("button", { name: "Đăng nhập" }).click();
	await expect(main.getByRole("alert")).toContainText("không đúng");
	await main.getByLabel("Mật khẩu").fill("e2e-admin-password-1");
	await main.getByRole("button", { name: "Đăng nhập" }).click();
	await expect(
		page.getByRole("heading", { name: "Nguồn dữ liệu" }),
	).toBeVisible();
	await expect(page.getByText("Dữ liệu thử; chưa nối CRM.")).toBeVisible();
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

	await expect(page.getByRole("button", { name: "Ẩn" })).toHaveCount(0);
	const shopper = await page.context().newPage();
	await shopper.goto(productPath("chan-vay-chu-a-xoe"));
	await expect(
		shopper.getByRole("heading", { level: 1, name: "Chân váy chữ A xòe" }),
	).toBeVisible();
	await expect(
		page.getByText(/checkout.pause · Kiểm kê kho/).first(),
	).toBeVisible();
});
