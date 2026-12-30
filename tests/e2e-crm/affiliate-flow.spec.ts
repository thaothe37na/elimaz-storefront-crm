// The CTV (affiliate) programme end to end against a real CRM, as people use it: a shopper applies on the website,
// staff approve, other shoppers buy through the CTV's link, the orders are delivered, commissions are approved, one
// order is returned, staff pay the month, and the CTV sees it on the website. Plus the wrong cases: a code that does not
// exist, a CTV buying through their own link, a return taking the commission back.
//
// Only in the CRM suite "affiliate" (CRM_E2E_SUITE=affiliate npx playwright test -c playwright.crm.config.ts), whose
// setup step switched the programme on in the test CRM (scripts/crm-e2e-affiliate-setup.mjs: pilot, no wait after
// delivery, payout threshold 0). Two things the CRM only does on its own clock, made to happen now on the test runner:
//   - CRM_APPROVE_NOW_CMD: the CRM approves due commissions once an hour (schedule affiliate.approve_due); the command
//     makes that schedule due now in the test database (no CRM code changed).
//   - CRM_CLOCK_CMD: a month's payout run can only be made once the month is over (CRM: period_not_ended); the command
//     moves the test runner's clock to just after the month ends ("jump <epoch s>") and back ("restore").
// Tests run in order and share the CTV (describe.serial): each case builds on the one before.
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { resolve } from "node:path";
import { type BrowserContext, type Page, expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { money } from "../../src/features/format/money";
import {
	crmDeliverOrders,
	crmStaff,
	forgetCrmStaffToken,
} from "../e2e/crm-staff";
import { variantIds } from "../e2e/fixture-ids";

// A normal browser's name: the CRM files clicks from "HeadlessChrome" as a robot's and never credits them.
test.use({
	userAgent:
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
});
test.describe.configure({ mode: "serial" });

const run = String(randomInt(1000, 9999));
const phone = () => `09${String(randomInt(0, 99_999_999)).padStart(8, "0")}`;
const ctv = {
	name: "Cộng Tác Viên Thử",
	email: `ctv-${run}@example.invalid`,
	password: "TestBrowserOnly!2026",
	phone: phone(),
	code: `E2E${run}`,
};
const buyer1 = { name: "Khách mua qua link", phone: phone() };
const buyer2 = { name: "Khách hoàn hàng", phone: phone() };
let affiliateId = "";
let ctvContext: BrowserContext;
let ctvPage: Page;

type Balances = {
	estimated: number;
	pending: number;
	approved: number;
	paid: number;
	taxWithheld: number;
};
const staffBalances = async () =>
	(
		await crmStaff<{ balances: Balances }>(
			"GET",
			`/api/v1/affiliates/${affiliateId}`,
		)
	).balances;

function testMail(email: string, kind: string) {
	const db = new Database(
		resolve(process.env.E2E_DATA_DIR!, "customers.sqlite"),
		{ readonly: true },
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

async function cart(page: Page, key: string) {
	await page.goto("/");
	await page.evaluate(
		([v, k]) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v[k], quantity: 1 }],
				}),
			),
		[variantIds(key), key] as const,
	);
	await page.goto("/dat-hang");
}

/** Fills the recipient (a street of its own: the CRM holds orders to the same address as the CTV's) and orders. */
async function placeOrder(
	page: Page,
	who: { name: string; phone: string },
	street: string,
) {
	await page.getByLabel("Họ và tên", { exact: true }).fill(who.name);
	await page.getByLabel("Số điện thoại", { exact: true }).fill(who.phone);
	await page.getByLabel("Số nhà, tên đường", { exact: true }).fill(street);
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/, { timeout: 60_000 });
}

/** The CTV's "Đơn đã ghi nhận" rows, as the CTV reads them. */
async function ctvOrders() {
	await ctvPage.goto("/tai-khoan/ctv/don");
	return ctvPage.getByTestId("ctv-order").allInnerTexts();
}
const count = (rows: string[], text: string) =>
	rows.filter((r) => r.includes(text)).length;

function runCmd(name: string, args: string[] = []) {
	const cmd = process.env[name]?.trim();
	if (!cmd)
		throw new Error(`${name} is not set (crm-integration-e2e.yml writes it)`);
	execFileSync(cmd, args, { stdio: "inherit", timeout: 60_000 });
}

async function refCookie(context: BrowserContext) {
	return (await context.cookies()).find((c) => c.name === "elz_ref");
}

test.beforeAll(async ({ browser }) => {
	ctvContext = await browser.newContext();
	ctvPage = await ctvContext.newPage();
});
test.afterAll(async () => {
	if (process.env.CRM_CLOCK_CMD) runCmd("CRM_CLOCK_CMD", ["restore"]);
	await ctvContext?.close();
});

test("1. a shopper applies as CTV on the website, staff verify and approve", async ({
	request,
}) => {
	const config = await request.get("/api/affiliate/code?c=ZZZZ999");
	expect(config.status(), "the website's CTV flag is on").toBe(200);

	const page = ctvPage;
	await page.goto("/tai-khoan/dang-ky");
	await page.getByLabel("Họ và tên", { exact: true }).fill(ctv.name);
	await page.getByLabel("Email", { exact: true }).fill(ctv.email);
	await page.getByLabel("Số điện thoại", { exact: true }).fill(ctv.phone);
	await page.getByLabel("Mật khẩu", { exact: true }).fill(ctv.password);
	await page
		.getByLabel("Xác nhận mật khẩu", { exact: true })
		.fill(ctv.password);
	await page.locator("main").getByRole("checkbox").check();
	await page
		.locator("main")
		.getByRole("button", { name: "Đăng ký", exact: true })
		.click();
	await expect(page).toHaveURL(/xac-minh/);
	await page.goto(testMail(ctv.email, "verify").url);
	await expect(
		page.getByRole("heading", { name: "Email đã được xác minh" }),
	).toBeVisible();
	await page.goto("/tai-khoan/dang-nhap");
	await page.getByLabel("Email", { exact: true }).fill(ctv.email);
	await page.getByLabel("Mật khẩu", { exact: true }).fill(ctv.password);
	await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
	await expect(page).toHaveURL(/\/tai-khoan$/);

	await page.goto("/tai-khoan/ctv");
	await expect(
		page.getByRole("heading", { name: "Trở thành cộng tác viên ELIMAZ" }),
	).toBeVisible();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveValue(
		ctv.name,
	);
	await page.getByLabel("Số điện thoại", { exact: true }).fill(ctv.phone);
	await page
		.getByRole("checkbox", { name: /chấp nhận điều khoản cộng tác viên/ })
		.check();
	await page.getByRole("button", { name: "Đăng ký cộng tác viên" }).click();
	await expect(page.getByTestId("ctv-status")).toContainText("Đang chờ duyệt");

	// Staff, in the console: identity checked on a video call, then approved with a code.
	const list = await crmStaff<{
		items: { id: string; fullName: string; version: number }[];
	}>(
		"GET",
		`/api/v1/affiliates?status=pending&q=${encodeURIComponent(ctv.name)}`,
	);
	const applied = list.items.find((a) => a.fullName === ctv.name);
	expect(applied, "the application reached the CRM").toBeTruthy();
	affiliateId = applied!.id;
	const verified = await crmStaff<{
		version: number;
		identityVerified: boolean;
	}>("POST", `/api/v1/affiliates/${affiliateId}/verify-identity`, {
		version: applied!.version,
		method: "video_call",
		note: "gọi video",
	});
	expect(verified.identityVerified).toBe(true);
	const approved = await crmStaff<{ status: string; code?: string }>(
		"POST",
		`/api/v1/affiliates/${affiliateId}/approve`,
		{ version: verified.version, code: ctv.code },
	);
	expect(approved.status).toBe("active");

	await page.reload();
	await expect(page.getByTestId("ctv-status")).toContainText("Đang hoạt động");
	await expect(page.getByTestId("ctv-code")).toHaveText(ctv.code);
	await page.goto("/tai-khoan/ctv/lien-ket");
	await expect(
		page.getByRole("heading", { name: "Link giới thiệu" }),
	).toBeVisible();
});

test("2. a code that does not exist: no cookie, no 'referred by' at checkout", async ({
	page,
	context,
	request,
}) => {
	const res = await request.get("/r/ZZZZ999?to=/san-pham", { maxRedirects: 0 });
	expect(res.status()).toBe(302);
	expect(res.headers().location).toBe("/san-pham");
	expect(
		res
			.headersArray()
			.some(
				(h) =>
					h.name.toLowerCase() === "set-cookie" &&
					h.value.startsWith("elz_ref="),
			),
	).toBe(false);
	expect(
		await (await request.get("/api/affiliate/code?c=ZZZZ999")).json(),
	).toEqual({ valid: false });

	await page.goto("/r/ZZZZ999?to=/san-pham");
	await expect(page).toHaveURL(/\/san-pham$/);
	expect(await refCookie(context)).toBeUndefined();
	await cart(page, "test-skirt-black-m");
	await expect(page.getByTestId("referral-by")).toHaveCount(0);
});

test("3. other shoppers click /r/CODE and order: the CTV sees both orders as expected", async ({
	browser,
}) => {
	for (const [who, key, street] of [
		[buyer1, "test-skirt-black-m", `Số ${run} đường Link Một`],
		[buyer2, "test-shirt-pink-m", `Số ${run} đường Link Hai`],
	] as const) {
		const context = await browser.newContext();
		const page = await context.newPage();
		await page.goto(`/r/${ctv.code}?to=/san-pham`);
		await expect(page).toHaveURL(/\/san-pham$/);
		expect((await refCookie(context))?.httpOnly).toBe(true);
		await cart(page, key);
		await expect(page.getByTestId("referral-by")).toHaveText(
			`Được giới thiệu bởi: ${ctv.code}`,
		);
		await placeOrder(page, who, street);
		await context.close();
	}
	await expect
		.poll(async () => count(await ctvOrders(), "Dự kiến"), {
			timeout: 90_000,
			intervals: [3_000],
		})
		.toBe(2);
	await ctvPage.goto("/tai-khoan/ctv/thong-ke");
	await expect(ctvPage.getByTestId("ctv-clicks")).not.toHaveText("0");
});

test("4. the CTV buys through their own link: recorded, not counted (self purchase)", async () => {
	await ctvPage.goto(`/r/${ctv.code}?to=/san-pham`);
	await cart(ctvPage, "test-pants-brown-m");
	await expect(ctvPage.getByTestId("referral-by")).toHaveText(
		`Được giới thiệu bởi: ${ctv.code}`,
	);
	await placeOrder(
		ctvPage,
		{ name: ctv.name, phone: ctv.phone },
		`Số ${run} đường Tự Mua`,
	);
	await expect
		.poll(async () => count(await ctvOrders(), "Không tính"), {
			timeout: 90_000,
			intervals: [3_000],
		})
		.toBe(1);
	const rows = await ctvOrders();
	// The CTV is not told why: the CRM's code stays off the page (features/affiliate/portal.ts NOT_COUNTED).
	expect(rows.find((r) => r.includes("Không tính"))).not.toContain(
		"self_purchase",
	);
	expect(count(rows, "Dự kiến")).toBe(2);
});

test("5. delivered orders wait for approval, then are approved", async () => {
	test.setTimeout(600_000);
	await crmDeliverOrders(buyer1.phone);
	await crmDeliverOrders(buyer2.phone);
	await expect
		.poll(async () => count(await ctvOrders(), "Chờ duyệt"), {
			timeout: 90_000,
			intervals: [3_000],
		})
		.toBe(2);
	runCmd("CRM_APPROVE_NOW_CMD");
	await expect
		.poll(async () => count(await ctvOrders(), "Được duyệt"), {
			timeout: 120_000,
			intervals: [5_000],
		})
		.toBe(2);
	const b = await staffBalances();
	expect(b.approved).toBeGreaterThan(0);
	await ctvPage.goto("/tai-khoan/ctv");
	await expect(ctvPage.getByText(money(b.approved)).first()).toBeVisible();
});

test("6. a returned order takes its commission back", async () => {
	const before = await staffBalances();
	const orders = await crmStaff<{ items: { id: string }[] }>(
		"GET",
		`/api/v1/orders?q=${encodeURIComponent(buyer2.phone)}`,
	);
	expect(orders.items).toHaveLength(1);
	const order = await crmStaff<{ items: { id: string; qty: number }[] }>(
		"GET",
		`/api/v1/orders/${orders.items[0].id}`,
	);
	const ret = await crmStaff<{ id: string; version: number }>(
		"POST",
		`/api/v1/orders/${orders.items[0].id}/returns`,
		{
			kind: "customer_return",
			lines: order.items.map((i) => ({ orderItemId: i.id, qty: i.qty })),
			reason: "Khách trả hàng (e2e)",
		},
	);
	await crmStaff("POST", `/api/v1/returns/${ret.id}/receive`, {
		version: ret.version,
		lines: order.items.map((i) => ({
			orderItemId: i.id,
			condition: "sellable",
		})),
	});
	await expect
		.poll(async () => (await staffBalances()).approved, {
			timeout: 90_000,
			intervals: [3_000],
		})
		.toBeLessThan(before.approved);
	const after = await staffBalances();
	expect(after.approved).toBeGreaterThan(0);
	const rows = await ctvOrders();
	expect(count(rows, "Được duyệt")).toBe(1);
	expect(count(rows, "Không tính")).toBe(2);
});

test("7. staff pay the month; the CTV sees the payout and the paid balance", async () => {
	test.skip(
		!process.env.CRM_CLOCK_CMD,
		"a month's payout run needs the month to be over: CRM_CLOCK_CMD moves the test runner's clock (CI only)",
	);
	test.setTimeout(300_000);
	// The CTV's payout profile, typed on the website; staff verify it.
	await ctvPage.goto("/tai-khoan/ctv/thanh-toan");
	await ctvPage.getByLabel("Số định danh (12 số)").fill("012345678901");
	await ctvPage.getByLabel("Mã BIN ngân hàng (6 số)").fill("970436");
	await ctvPage.getByLabel("Tên ngân hàng").fill("Vietcombank");
	await ctvPage.getByLabel("Số tài khoản").fill("0123456789");
	await ctvPage.getByLabel("Tên chủ tài khoản").fill(ctv.name);
	await ctvPage
		.getByRole("checkbox", { name: "Tôi có bản cam kết thu nhập" })
		.check();
	await ctvPage.getByRole("button", { name: "Lưu hồ sơ nhận tiền" }).click();
	await ctvPage.reload();
	await expect(ctvPage.getByTestId("ctv-profile")).toContainText("••••6789");
	await expect(ctvPage.getByTestId("ctv-profile")).toContainText(
		"Đang chờ ELIMAZ xác minh",
	);
	const detail = await crmStaff<{ profile: { version: number } }>(
		"GET",
		`/api/v1/affiliates/${affiliateId}`,
	);
	await crmStaff(
		"POST",
		`/api/v1/affiliates/${affiliateId}/payout-profile/verify`,
		{
			version: detail.profile.version,
		},
	);
	const owed = (await staffBalances()).approved;

	// The month (Vietnam time) the commissions were approved in; the run can be made from 00:00 on the 1st after it.
	const ict = new Date(Date.now() + 7 * 3_600_000);
	const period = `${ict.getUTCFullYear()}-${String(ict.getUTCMonth() + 1).padStart(2, "0")}`;
	const nextMonth =
		Date.UTC(ict.getUTCFullYear(), ict.getUTCMonth() + 1, 1, 0, 5) -
		7 * 3_600_000;
	runCmd("CRM_CLOCK_CMD", ["jump", String(Math.floor(nextMonth / 1000))]);
	forgetCrmStaffToken();

	type Detail = {
		run: { id: string; version: number; status: string };
		payouts: {
			id: string;
			affiliateCode: string;
			status: string;
			net: number;
			gross: number;
			version: number;
			blockedReasons: string[];
		}[];
	};
	const trial = await crmStaff<Detail>(
		"POST",
		"/api/v1/affiliate-payout-runs",
		{
			period,
			kind: "trial",
		},
	);
	await crmStaff(
		"POST",
		`/api/v1/affiliate-payout-runs/${trial.run.id}/complete-trial`,
		{
			version: trial.run.version,
			note: "Kế toán đã đối soát kỳ thử (e2e)",
		},
	);
	const real = await crmStaff<Detail>("POST", "/api/v1/affiliate-payout-runs", {
		period,
		kind: "real",
	});
	const mine = real.payouts.find((p) => p.affiliateCode === ctv.code);
	expect(mine, "the CTV is in the run").toBeTruthy();
	expect(mine!.blockedReasons).toEqual([]);
	expect(mine!.gross).toBe(owed);
	await crmStaff(
		"POST",
		`/api/v1/affiliate-payout-runs/${real.run.id}/approve`,
		{
			version: real.run.version,
		},
	);
	const approved = await crmStaff<Detail>(
		"GET",
		`/api/v1/affiliate-payout-runs/${real.run.id}`,
	);
	const payout = approved.payouts.find((p) => p.affiliateCode === ctv.code)!;
	expect(payout.status).toBe("approved");
	await crmStaff("POST", `/api/v1/affiliate-payouts/${payout.id}/paid`, {
		version: payout.version,
		bankReference: `FT26E2E${run}`,
		paidAt: new Date().toISOString(),
	});
	const b = await staffBalances();
	expect(b.paid).toBe(payout.net);
	expect(b.approved).toBe(0);

	// Back to the real time; the CTV reads the website with the session of before.
	runCmd("CRM_CLOCK_CMD", ["restore"]);
	forgetCrmStaffToken();
	await ctvPage.goto("/tai-khoan/ctv/thanh-toan");
	const row = ctvPage.getByTestId("ctv-payout");
	await expect(row).toHaveCount(1);
	await expect(row).toContainText(
		`Kỳ ${period.split("-").reverse().join("/")}`,
	);
	await expect(row).toContainText("Đã trả");
	await expect(row).toContainText(money(payout.net));
	await expect(row).toContainText(`••••${run}`);
	await expect(ctvPage.getByTestId("ctv-profile")).toContainText(
		"Đã được ELIMAZ xác minh",
	);
	await ctvPage.goto("/tai-khoan/ctv");
	await expect(ctvPage.getByText(money(payout.net)).first()).toBeVisible();
	const rows = await ctvOrders();
	expect(count(rows, "Đã trả")).toBe(1);
});
