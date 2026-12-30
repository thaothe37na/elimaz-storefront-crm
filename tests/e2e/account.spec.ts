import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { appOrigin } from "./app-origin";
import { variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

function testMail(email: string, kind: string) {
	const db = new Database(
		resolve(process.env.E2E_DATA_DIR!, "customers.sqlite"),
		{
			readonly: true,
		},
	);
	try {
		return db
			.prepare(
				"SELECT url FROM email_outbox WHERE email=? AND kind=? ORDER BY createdAt DESC LIMIT 1",
			)
			.get(email, kind) as { url: string };
	} finally {
		db.close();
	}
}
test("register, verify, login, edit profile and logout without losing guest cart", async ({
	page,
}) => {
	await page.goto("/");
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
	const email = "browser-" + randomUUID() + "@example.invalid",
		password = "TestBrowserOnly!2026";
	await page.goto("/tai-khoan/dang-ky");
	await expect(
		page.getByRole("heading", { name: "Tạo tài khoản ELIMAZ" }),
	).toBeVisible();
	await page
		.getByLabel("Họ và tên", { exact: true })
		.fill("Khách thử trình duyệt");
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000000");
	await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
	await page.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(password);
	await page.locator("main").getByRole("checkbox").check();
	await page
		.locator("main")
		.getByRole("button", { name: "Đăng ký", exact: true })
		.click();
	await expect(page).toHaveURL(/xac-minh/);
	await page.goto(testMail(email, "verify").url);
	await expect(
		page.getByRole("heading", { name: "Email đã được xác minh" }),
	).toBeVisible();
	await page.goto("/tai-khoan/dang-nhap");
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
	await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
	await expect(page).toHaveURL(/\/tai-khoan$/);
	await page
		.getByRole("navigation", { name: "Tài khoản" })
		.getByRole("link", { name: "Thông tin cá nhân", exact: true })
		.click();
	await page.getByLabel("Họ và tên", { exact: true }).fill("Tên mới");
	await page.getByRole("button", { name: "Lưu", exact: true }).click();
	await expect(page.getByRole("status")).toContainText("Đã lưu");
	// Saving refreshes the page data (router.refresh, as on the live site); reload once that has finished, or Firefox
	// aborts the reload (NS_BINDING_ABORTED).
	await page.waitForLoadState("networkidle");
	await page.reload();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveValue(
		"Tên mới",
	);
	await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
	await page
		.getByRole("button", { name: "Ở lại tài khoản", exact: true })
		.click();
	await expect(
		page.getByRole("button", { name: "Đăng xuất", exact: true }),
	).toBeFocused();
	await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
	await page
		.getByRole("dialog", { name: "Đăng xuất khỏi ELIMAZ?" })
		.getByRole("button", { name: "Đăng xuất", exact: true })
		.click();
	await expect(page).toHaveURL(/dang-nhap/);
	expect(
		await page.evaluate(
			() => JSON.parse(localStorage.getItem("elimaz-cart-v1") ?? "{}").lines,
		),
	).toEqual([{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 }]);
});
test("account pages require a verified session and hide unconfigured social providers", async ({
	page,
}) => {
	await page.goto("/tai-khoan/ho-so");
	await expect(page).toHaveURL(/dang-nhap/);
	await expect(
		page.getByRole("button", { name: /Google|Facebook/ }),
	).toHaveCount(0);
});

test("password recovery uses the email link and a consumed link cannot reset again", async ({
	page,
}) => {
	const email = "reset-" + randomUUID() + "@example.invalid",
		password = "TestResetOnly!2026";
	await page.request.post("/api/auth/sign-up/email", {
		headers: { origin: appOrigin() },
		data: {
			name: "Khách thử reset",
			email,
			password,
			contactPhone: "0900000000",
			acceptedTerms: true,
			callbackURL: `${appOrigin()}/tai-khoan/xac-minh?state=verified`,
		},
	});
	await page.goto(testMail(email, "verify").url);
	await page.goto("/tai-khoan/quen-mat-khau");
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByRole("button", { name: "Gửi hướng dẫn" }).click();
	await expect(page.getByRole("status")).toContainText("Nếu email khớp");
	const link = testMail(email, "reset").url;
	await page.goto(link);
	await page.getByLabel("Mật khẩu mới", { exact: true }).fill(password + "new");
	await page
		.getByLabel("Xác nhận mật khẩu mới", { exact: true })
		.fill(password + "new");
	await page.getByRole("button", { name: "Lưu mật khẩu mới" }).click();
	await expect(page.getByRole("status")).toContainText("Đã đặt mật khẩu mới");
	await page.goto(link);
	await expect(
		page.getByRole("alert").filter({ hasText: "Liên kết" }),
	).toBeVisible();
});
