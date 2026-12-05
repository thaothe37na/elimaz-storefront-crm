import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { crmStaff } from "./crm-staff";
import { onCrm, productPath } from "./fixture-ids";

// Operator area: staff sign-in, checkout pause blocks new orders on the storefront. What is on sale comes from
// the shop source only (owner 28/10): there is no hide switch here, and the product stays on the website.
// Task 222: the source card is "Nguồn dữ liệu" (was "Kết nối Nhanh"); written, not run yet (E2E at the trial server).
test("staff pause checkout and restore it; products are not managed here", async ({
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
		page.getByRole("heading", { name: "Nguồn dữ liệu" }),
	).toBeVisible();
	// The source card says where products, stock and orders come from: the fixture's test data, or the CRM.
	await expect(
		page.getByText(
			onCrm
				? "Sản phẩm, giá, tồn kho và đơn hàng do CRM quản lý."
				: "Dữ liệu thử; chưa nối CRM.",
		),
	).toBeVisible();
	expect(
		(await new AxeBuilder({ page }).analyze()).violations.filter((v) =>
			["critical", "serious"].includes(v.impact ?? ""),
		),
	).toEqual([]);

	// On the CRM source the pause is the CRM's (website admin: 410 moved_to_crm): staff set it in the console.
	const crmIntake = async (paused: boolean) => {
		const { version } = await crmStaff<{ version: number }>(
			"GET",
			"/api/v1/web-intake",
		);
		return crmStaff<{ paused: boolean; reason?: string }>(
			"PUT",
			"/api/v1/web-intake",
			paused ? { paused, reason: "Kiểm kê kho", version } : { paused, version },
		);
	};
	if (onCrm)
		expect(await crmIntake(true)).toMatchObject({
			paused: true,
			reason: "Kiểm kê kho",
		});
	else {
		await main.getByLabel("Lý do tạm dừng").fill("Kiểm kê kho");
		await page.getByRole("button", { name: "Tạm dừng nhận đơn" }).click();
		await expect(page.getByText("Đang tạm dừng: Kiểm kê kho")).toBeVisible();
	}
	const paused = await page.request.post("/commerce/v1/checkouts", {
		headers: { Origin: appOrigin() },
		data: {
			quoteId: "00000000-0000-4000-8000-000000000000",
			quoteVersion: 1,
			idempotencyKey: "admin-e2e-paused-1",
		},
	});
	expect([404, 503]).toContain(paused.status());
	if (onCrm) expect(await crmIntake(false)).toMatchObject({ paused: false });
	else {
		await page.getByRole("button", { name: "Mở lại nhận đơn" }).click();
		await expect(page.getByText("Đã mở lại nhận đơn.")).toBeVisible();
	}

	await expect(page.getByRole("button", { name: "Ẩn" })).toHaveCount(0);
	const shopper = await page.context().newPage();
	await shopper.goto(productPath("chan-vay-chu-a-xoe"));
	await expect(
		shopper.getByRole("heading", { level: 1, name: "Chân váy chữ A xòe" }),
	).toBeVisible();
	// The website's own audit log has the pause only when the website made it (fixture source); on the CRM the CRM
	// records who paused (web-intake changedBy, checked above through the console API).
	if (!onCrm)
		await expect(
			page.getByText(/checkout.pause · Kiểm kê kho/).first(),
		).toBeVisible();
});
