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

	// Links: copy and open; opening the page is not the CTV's own link, so it is not counted as a click.
	await page.goto("/tai-khoan/ctv/lien-ket");
	await page.getByLabel("Dán link trang ELIMAZ").fill("/san-pham");
	await page.getByLabel("Tên gợi nhớ (không bắt buộc)").fill("Link thử");
	await page.getByRole("button", { name: "Tạo link" }).click();
	const link = page.getByTestId("ctv-link-row");
	await expect(link).toContainText("Link thử");
	await expect(link).toContainText("/r/THU2912?to=");
	await expect(
		link.getByRole("button", { name: "Sao chép link Link thử" }),
	).toBeVisible();
	await expect(
		link.getByRole("link", { name: "Mở trang Link thử" }),
	).toHaveAttribute("href", "/san-pham");

	// Large balances stay inside their tiles at every width.
	const size = page.viewportSize()!;
	Object.assign(me.balances, {
		estimated: 112_450_000,
		pending: 112_450_000,
		approved: 112_450_000,
		paid: 112_450_000,
	});
	await page.goto("/tai-khoan/ctv");
	await expect(page.locator(".ctv-stats")).toContainText("112.450.000");
	for (const width of [320, 360, 390, 768, 1000, 1200, 1512]) {
		await page.setViewportSize({ width, height: 800 });
		expect(
			await page.evaluate(() => ({
				page: document.documentElement.scrollWidth > innerWidth,
				tiles: [...document.querySelectorAll(".ctv-stats dd")].filter(
					(x) => x.scrollWidth > x.clientWidth,
				).length,
			})),
			`${width}px`,
		).toEqual({ page: false, tiles: 0 });
	}
	await page.setViewportSize(size);

	// Money taken back after a payout: the balance is negative and the bar is empty, not full.
	const bar = page.getByRole("progressbar");
	me.balances.approved = -50_000;
	await page.goto("/tai-khoan/ctv");
	await expect(bar).toHaveAttribute("aria-valuenow", "0");
	expect(
		await bar
			.locator("i")
			.evaluate((x) => (x as HTMLElement).getBoundingClientRect().width),
	).toBe(0);
	// The last tab is in view when it is the open one, also on the smallest phone.
	await page.setViewportSize({ width: 320, height: 800 });
	await page.goto("/tai-khoan/ctv/thong-ke");
	await expect(
		page.locator('.ctv-shell .accnav [aria-current="page"]'),
	).toBeInViewport({ ratio: 1 });
	await page.setViewportSize(size);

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
	await expect(page.getByTestId("ctv-order").last()).toHaveText(
		/Không tính29\/12\/2026$/,
	);
	await expect(page.locator("main")).not.toContainText(/[a-z]+_[a-z]+/);
	await expect(page.getByTestId("ctv-order").first()).toContainText(
		"Đơn đã hủy",
	);
	// One state only: nothing to filter. Two states: the filter offers exactly those.
	await expect(
		page.getByRole("group", { name: "Lọc theo trạng thái" }),
	).toHaveCount(0);
	crm.state.affiliate.orders.push({
		...order,
		id: randomUUID(),
		state: "estimated",
		reason: "",
	});
	await page.reload();
	await expect(page.getByTestId("ctv-order")).toHaveCount(6);
	await page.getByRole("button", { name: "Dự kiến", exact: true }).click();
	await expect(page.getByTestId("ctv-order")).toHaveCount(1);
	await page.getByRole("button", { name: "Tất cả", exact: true }).click();
	await expect(page.getByTestId("ctv-order")).toHaveCount(6);
	await page.goto("/tai-khoan/ctv/thanh-toan");
	const payouts = page.getByTestId("ctv-payout");
	await expect(payouts).toHaveCount(3);
	await expect(payouts.nth(0)).toContainText(/Kỳ 12\/2026\s*Chờ chuyển khoản/);
	await expect(payouts.nth(1)).toContainText(/Kỳ 11\/2026\s*Đã trả/);
	await expect(payouts.nth(2)).toContainText(
		/Kỳ 10\/2026\s*Dồn kỳ sau.*Chuyển khoản lỗi, dồn sang kỳ sau/,
	);
	await expect(page.locator("main")).not.toContainText(/approved|paid|failed/);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.screenshot({ path: info.outputPath("thanh-toan.png") });

	// The payout profile: typed once, then a card; the form comes back only when asked for.
	await page.getByLabel("Số định danh (12 số)").fill("012345678901");
	await page.getByLabel("Mã BIN ngân hàng (6 số)").fill("970436");
	await page.getByLabel("Tên ngân hàng").fill("Vietcombank");
	await page.getByLabel("Số tài khoản").fill("0123456789");
	await page.getByLabel("Tên chủ tài khoản").fill("KHACH THU");
	await page.getByRole("button", { name: "Lưu hồ sơ nhận tiền" }).click();
	await expect(page.getByRole("status")).toContainText("Đã lưu hồ sơ");
	await expect(page.getByTestId("ctv-profile")).toContainText("••••6789");
	await expect(page.getByTestId("ctv-profile")).toContainText(
		"Đang chờ xác minh",
	);
	await expect(page.locator("main")).not.toContainText("012345678901");
	await expect(page.getByLabel("Số tài khoản")).toHaveCount(0);
	await page.getByRole("button", { name: "Sửa hồ sơ nhận tiền" }).click();
	await expect(page.getByLabel("Số tài khoản")).toHaveValue("");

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
