import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
	crmProduct,
	sampleLocations,
	sampleTaxonomy,
} from "../support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../support/fake-crm";

// Owner 29/12/2026: customer accounts by email through Resend, then the CTV pages. See playwright.email.config.ts.
const ORIGIN = "https://web.localhost:4644";
const TERMS = "11111111-1111-4111-8111-111111111111";
let crm: FakeCrm;
test.beforeAll(async () => {
	crm = await startFakeCrm({ port: 4698 });
	crm.state.products = [crmProduct(1)];
	crm.state.taxonomy = sampleTaxonomy;
	crm.state.locations = sampleLocations;
	crm.state.affiliate.terms = {
		id: TERMS,
		version: "2026-12-29.1",
		title: "Điều khoản cộng tác viên",
		body: "Hoa hồng tính trên đơn hợp lệ.",
		createdAt: "2026-12-29T00:00:00Z",
		published: true,
	};
});
test.afterAll(() => crm.close());
// Each test is its own visitor: the limits per address (3 reset mails a minute) are real here.
let visitor = 0;
test.beforeEach(async ({ context }, info) => {
	await context.setExtraHTTPHeaders({
		"x-thu-ip": `203.0.113.${(info.project.name === "phone" ? 10 : 20) + visitor++}`,
	});
});

type Mail = {
	url: string;
	auth: string;
	from: string;
	to: string[];
	subject: string;
	text: string;
};
const mails = (to: string): Mail[] =>
	(existsSync(process.env.MAIL_LOG!)
		? readFileSync(process.env.MAIL_LOG!, "utf8").trim().split("\n")
		: []
	)
		.filter(Boolean)
		.map((l) => JSON.parse(l) as Mail)
		.filter((m) => m.to[0] === to);
async function mail(to: string, subject: RegExp) {
	await expect
		.poll(() => mails(to).filter((m) => subject.test(m.subject)).length)
		.toBeGreaterThan(0);
	return mails(to)
		.filter((m) => subject.test(m.subject))
		.at(-1)!;
}
const linkIn = (m: Mail) => m.text.match(/https:\/\/\S+/)![0];
async function signIn(page: Page, email: string, password: string) {
	await page.goto("/tai-khoan/dang-nhap");
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
	await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("register, verify by mail, sign in, become a CTV, see commission, reset the password", async ({
	page,
}, info) => {
	const email = `thu-${randomUUID()}@example.invalid`,
		password = "TestBrowserOnly!2026",
		phone = info.project.name === "phone" ? "0900000011" : "0900000012";

	// 1. Register: nobody is let in before the mail link is opened.
	await page.goto("/tai-khoan/dang-ky");
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử CTV");
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByLabel("Số điện thoại", { exact: true }).fill(phone);
	await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
	await page.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(password);
	await page.locator("main").getByRole("checkbox").check();
	await page
		.locator("main")
		.getByRole("button", { name: "Đăng ký", exact: true })
		.click();
	await expect(page).toHaveURL(/xac-minh/);
	const verify = await mail(email, /Xác minh/);
	expect(verify).toMatchObject({
		url: "https://api.resend.com/emails",
		auth: "Bearer re_TestOnly_0123456789abcdef",
		from: "ELIMAZ <no-reply@mail.elimaz.com.vn>",
	});
	expect(new URL(linkIn(verify)).origin).toBe(ORIGIN);
	await signIn(page, email, password);
	await expect(page.locator("main").getByRole("alert")).toBeVisible();
	await page.goto("/tai-khoan/ctv");
	await expect(page).toHaveURL(/dang-nhap/);

	// 2. The mail link, then sign in.
	await page.goto(linkIn(verify));
	await expect(
		page.getByRole("heading", { name: "Email đã được xác minh" }),
	).toBeVisible();
	await page.goto(linkIn(verify));
	await expect(page).toHaveURL(/state=expired/);
	await signIn(page, email, password);
	await expect(page).toHaveURL(/\/tai-khoan$/);
	const session = (await page.context().cookies()).find((c) =>
		c.name.includes("session_token"),
	)!;
	expect(session).toMatchObject({ secure: true, httpOnly: true });

	await page.goto("/tai-khoan/don-hang");
	await expect(page.locator("main")).toContainText("đơn");

	// 3. Apply as a CTV: the CRM gets the account id the server knows, not one from the browser.
	await page.goto("/tai-khoan/ctv");
	await expect(
		page.getByRole("heading", { name: "Trở thành cộng tác viên ELIMAZ" }),
	).toBeVisible();
	await page.locator("main").getByRole("checkbox").check();
	await page.getByRole("button", { name: "Đăng ký cộng tác viên" }).click();
	await expect(page.getByTestId("ctv-status")).toContainText("Đang chờ duyệt");
	const applied = crm.requests
		.filter((r) => r.operation === "webAffiliateApply")
		.at(-1)!;
	expect(applied.body).toMatchObject({ phone, email, termsId: TERMS });
	const account = applied.headers["x-web-account-id"]!;

	// 4. Staff approve; the CTV sees the code, the orders and the commission.
	const me = crm.state.affiliate.accounts.get(account)!;
	Object.assign(me, { status: "active", code: "THU2912" });
	crm.state.affiliate.orders = [
		{
			id: randomUUID(),
			orderCodeMasked: "DH••••12",
			createdAt: "2026-12-29T03:00:00Z",
			state: "approved",
			reason: "",
			eligibleAmount: 500_000,
			commission: 50_000,
		},
	];
	await page.goto("/tai-khoan/ctv");
	await expect(page.getByTestId("ctv-status")).toContainText("Đang hoạt động");
	await expect(page.getByTestId("ctv-code")).toHaveText("THU2912");
	await page.goto("/tai-khoan/ctv/don");
	await expect(page.getByTestId("ctv-order")).toContainText("50.000");
	await expect(page.getByTestId("ctv-order")).toContainText("Được duyệt");
	for (const tab of ["", "/lien-ket", "/don", "/thanh-toan", "/thong-ke"]) {
		await page.goto(`/tai-khoan/ctv${tab}`);
		await expect(page.locator("main")).not.toContainText("Chưa tải được");
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	}

	// Every state the CRM can send reads as words, never as its code.
	const order = crm.state.affiliate.orders[0];
	crm.state.affiliate.orders = (
		[
			["cancelled", "order_cancelled"],
			["cancelled", "returned_before_delivery"],
			["cancelled", "fully_returned"],
			["cancelled", "line_removed"],
			["not_counted", "not_counted"],
		] as const
	).map(([state, reason]) => ({ ...order, id: randomUUID(), state, reason }));
	crm.state.affiliate.payouts = [
		["2026-12", "approved"],
		["2026-11", "paid"],
		["2026-10", "failed"],
	].map(([period, status]) => ({
		period,
		status,
		gross: 2_500_000,
		taxWithheld: 250_000,
		net: 2_250_000,
		referenceLast4: status === "paid" ? "1234" : "",
	}));
	await page.goto("/tai-khoan/ctv/don");
	await expect(page.getByTestId("ctv-order")).toHaveCount(5);
	await expect(page.getByTestId("ctv-order").last()).toHaveText(/Không tính$/);
	await expect(page.locator("main")).not.toContainText(/[a-z]+_[a-z]+/);
	await page.goto("/tai-khoan/ctv/thanh-toan");
	const payouts = page.getByTestId("ctv-payout");
	await expect(payouts).toHaveCount(3);
	await expect(payouts.nth(0)).toContainText("Kỳ 12/2026 · Chờ chuyển khoản");
	await expect(payouts.nth(1)).toContainText("Kỳ 11/2026 · Đã trả");
	await expect(payouts.nth(2)).toContainText(
		"Kỳ 10/2026 · Chuyển khoản lỗi, dồn sang kỳ sau",
	);
	await expect(page.locator("main")).not.toContainText(/approved|paid|failed/);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.screenshot({ path: info.outputPath("thanh-toan.png") });

	// 5. Forgotten password: the mail link sets a new one, once; the old session and password stop working.
	await page.goto("/tai-khoan/quen-mat-khau");
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByRole("button", { name: "Gửi hướng dẫn" }).click();
	await expect(page.getByRole("status")).toContainText("Nếu email khớp");
	const reset = linkIn(await mail(email, /Đặt lại mật khẩu/));
	await page.goto(reset);
	await page.getByLabel("Mật khẩu mới", { exact: true }).fill(`${password}new`);
	await page
		.getByLabel("Xác nhận mật khẩu mới", { exact: true })
		.fill(`${password}new`);
	await page.getByRole("button", { name: "Lưu mật khẩu mới" }).click();
	await expect(page.getByRole("status")).toContainText("Đã đặt mật khẩu mới");
	await page.goto("/tai-khoan");
	await expect(page).toHaveURL(/dang-nhap/);
	await signIn(page, email, password);
	await expect(page.locator("main").getByRole("alert")).toBeVisible();
	await signIn(page, email, `${password}new`);
	await expect(page).toHaveURL(/\/tai-khoan$/);
});

test("an unknown email gets the same answer and no mail", async ({ page }) => {
	const email = `la-${randomUUID()}@example.invalid`;
	await page.goto("/tai-khoan/quen-mat-khau");
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByRole("button", { name: "Gửi hướng dẫn" }).click();
	await expect(page.getByRole("status")).toContainText("Nếu email khớp");
	expect(mails(email)).toHaveLength(0);
	// The fourth ask within a minute from one address is refused.
	const ask = () =>
		page.request.post("/api/auth/request-password-reset", {
			headers: { origin: ORIGIN },
			data: { email },
		});
	expect([
		(await ask()).status(),
		(await ask()).status(),
		(await ask()).status(),
	]).toEqual([200, 200, 429]);
});
