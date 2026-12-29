import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import Database from "better-sqlite3";
import {
	crmDeliverOrders,
	crmStaff,
	restoreFixtureStockOnCrm,
	setCrmBirthdayGift,
} from "../e2e/crm-staff";
import { onCrm, variantId, variantIds } from "../e2e/fixture-ids";

restoreFixtureStockOnCrm();

// Birthday gift, end to end (owner 01/11/2026): order → leave the birthday on the result page → the gift run gives a
// code (fixture campaign) → the gift link applies it at checkout, only for the phone it was given to → staff see it
// used. Vouchers are on in this suite; the scheduler is off, so the test runs the gift itself as staff. The gift waits
// for a delivered order (owner 02/11/2026).
const PHONE = "0900000007";
// The suite's own server (4177 in playwright.promo.config.ts); read from the config so a copy on another port works.
const origin = () =>
	new URL(String(test.info().project.use.baseURL ?? "http://127.0.0.1:4177"))
		.origin;
// Tomorrow in Vietnam, so the gift is due today with "send 30 days before".
const tomorrow = new Date(Date.now() + 7 * 3600000 + 86400000);
const DAY = tomorrow.getUTCDate(),
	MONTH = tomorrow.getUTCMonth() + 1;

async function order(page: Page, mobile: string, expectGift?: string) {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-shirt-pink-m"], quantity: 1 }],
				}),
			),
		variantIds("test-shirt-pink-m"),
	);
	await page.goto("/dat-hang");
	if (expectGift)
		await expect(page.locator(".coupon-applied")).toContainText(
			`Quà sinh nhật ${expectGift}`,
		);
	await page.getByLabel("Họ và tên", { exact: true }).fill("Nguyễn Thị Lan");
	await page.getByLabel("Số điện thoại", { exact: true }).fill(mobile);
	await page.getByLabel("Email (không bắt buộc)").fill("lan@example.com");
	await page
		.getByLabel("Số nhà, tên đường", { exact: true })
		.fill("Địa chỉ thử nghiệm");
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
}
async function staff(page: Page) {
	const login = await page.request.post("/api/admin/login", {
		headers: { Origin: origin() },
		data: { email: "e2e-admin@elimaz.test", password: "e2e-admin-password-1" },
	});
	expect(login.ok()).toBe(true);
	return {
		get: async (path: string) =>
			(await (await page.request.get(`/api/admin/${path}`)).json()).data,
		post: async (path: string, data: unknown) => {
			const r = await page.request.post(`/api/admin/${path}`, {
				headers: { Origin: origin() },
				data,
			});
			expect(r.ok()).toBe(true);
			return (await r.json()).data;
		},
	};
}

test("birthday saved after an order becomes a gift code that only works for that phone", async ({
	page,
}) => {
	// On the CRM source the gift settings, the gift run and the staff lists are the CRM's (website admin: 410
	// moved_to_crm): staff use the console, through crm-staff.ts.
	const gift = {
		enabled: true,
		amount: 50000,
		daysBefore: 30,
		validDays: 40,
		minLeadDays: 0,
		minOrder: 0,
	};
	const admin = onCrm ? null : await staff(page);
	if (admin) await admin.post("birthdays/settings", gift);
	else await setCrmBirthdayGift(gift);
	type CrmCustomer = { state: string; code?: string; usedOrderCode?: string };
	const crmCustomers = async (query: string) =>
		crmStaff<{
			items: CrmCustomer[];
			total: number;
			stateCounts: Record<string, number>;
		}>("GET", `/api/v1/birthday-customers?${query}`);
	const crmRun = () =>
		crmStaff<{ given: number; failed: number }>(
			"POST",
			"/api/v1/birthday-runs",
		);

	// 1. Order, then the card on the result page.
	await order(page, PHONE);
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	const resultUrl = page.url();
	const card = page.locator(".birthday-gift");
	await expect(
		card.getByRole("heading", { name: "Sinh nhật của bạn" }),
	).toBeVisible();
	await expect(card).toContainText(
		"Để lại ngày sinh, ELIMAZ có thể gửi quà tặng bạn.",
	);
	// Staff choose who gets a gift (owner 29/12/2026): no amount and no day is promised.
	await expect(card).not.toContainText(/₫|Trước sinh nhật|nhận mã/);
	await expect(card.getByText("Zalo số 0900 ••• 007")).toBeVisible();
	await expect(card.getByText("Email la•••@example.com")).toBeVisible();
	await card.getByRole("button", { name: "Lưu ngày sinh" }).click();
	await expect(card.getByRole("alert")).toHaveText("Chọn ngày và tháng sinh.");
	await card.getByLabel("Ngày sinh").selectOption("31");
	await card.getByLabel("Tháng sinh").selectOption("4");
	await card.getByRole("button", { name: "Lưu ngày sinh" }).click();
	await expect(card.getByRole("alert")).toHaveText("Tháng 4 không có ngày 31.");
	await card.getByLabel("Ngày sinh").selectOption(String(DAY));
	await card.getByLabel("Tháng sinh").selectOption(String(MONTH));
	await card.getByRole("button", { name: "Lưu ngày sinh" }).click();
	await expect(page.locator(".birthday-gift.is-saved")).toContainText(
		`Đã lưu sinh nhật ${DAY}/${MONTH}`,
	);
	await expect(page.locator(".birthday-gift.is-saved")).toContainText(
		"ELIMAZ có thể gửi quà tặng bạn qua Zalo và email.",
	);
	// Reopened: one line, never asked again.
	await page.goto(resultUrl);
	await expect(page.locator(".birthday-gift-known")).toHaveText(
		`ELIMAZ đã lưu ngày sinh ${DAY}/${MONTH} của bạn.`,
	);

	// 2. The gift run (normally 9:00–21:00 by itself). The order is not delivered yet: no gift, staff see why.
	let giftCode: string;
	if (!admin) {
		expect(await crmRun()).toMatchObject({ given: 0 });
		expect((await crmCustomers("q=0900000007&state=all")).items).toMatchObject([
			{ state: "unconfirmed" },
		]);
		// The order arrives: staff send it with the test carrier and the carrier delivers it.
		await crmDeliverOrders(PHONE);
		// No Zalo/email here, so the code waits for staff to message it.
		expect(await crmRun()).toMatchObject({ given: 1 });
		const todo = (
			await crmStaff<{
				items: { code: string; phone: string; zalo: boolean; mail: boolean }[];
			}>("GET", "/api/v1/birthday-gifts/todo")
		).items.filter((g) => g.phone.endsWith(PHONE.slice(1)));
		expect(todo).toHaveLength(1);
		expect(todo[0]).toMatchObject({ zalo: true, mail: true });
		giftCode = todo[0].code;
		const listed = await crmCustomers("state=manual");
		expect(listed).toMatchObject({ total: 1, stateCounts: { manual: 1 } });
		expect(listed.items[0]).toMatchObject({ code: giftCode, state: "manual" });
		expect((await crmRun()).given, "a second run gives nothing new").toBe(0);
	} else {
		expect(await admin.post("birthdays/run", {})).toMatchObject({
			due: 0,
			given: 0,
			waitingDelivery: 1,
		});
		expect(
			await admin.get("birthdays/customers?q=0900000007&page=1&pageSize=50"),
		).toMatchObject({ rows: [{ state: "unconfirmed" }] });
		// The order arrives (in Nhanh mode the delivered status comes from Nhanh; a fixture order carries it itself).
		const db = new Database(
			join(process.env.E2E_PROMO_DATA_DIR!, "commerce.sqlite"),
		);
		db.prepare(
			"UPDATE orders SET payload=json_set(payload,'$.order.status','Delivered') WHERE json_extract(payload,'$.order.recipient.mobile')=?",
		).run(PHONE);
		db.close();
		// No Zalo/email here, so the code waits for staff to message it.
		const run = await admin.post("birthdays/run", {});
		expect(run).toMatchObject({ due: 1, given: 1 });
		// The admin tabs: the gift waits in "Cần nhắn" with its message, and the customer list says so too.
		const todo = await admin.get(
			"birthdays/todo?q=0900000007&page=1&pageSize=20",
		);
		expect(todo.total).toBe(1);
		const gift = todo.rows[0];
		expect(gift).toMatchObject({ fullPhone: PHONE, zalo: true, mail: true });
		expect(gift.message).toContain(`/?qua=${gift.code}`);
		expect(await admin.get("birthdays")).toMatchObject({
			summary: { saved: 1, todo: 1 },
		});
		const listed = await admin.get(
			"birthdays/customers?state=manual&page=1&pageSize=50",
		);
		expect(listed).toMatchObject({ total: 1, states: { manual: 1 } });
		expect(listed.rows[0]).toMatchObject({ code: gift.code, state: "manual" });
		expect(
			(await admin.post("birthdays/run", {})).given,
			"a second run gives nothing new",
		).toBe(0);
		giftCode = gift.code;
	}

	// 3. The gift link: the code is applied at checkout by itself; another phone cannot use it.
	await page.goto(`/?qua=${giftCode}`);
	await expect(page).toHaveURL(/\/$/);
	await order(page, "0900000008", giftCode);
	await expect(page.locator(".checkout-coupon [role=alert]")).toHaveText(
		"Mã quà sinh nhật chỉ dùng cho đơn giao tới số điện thoại được tặng mã.",
	);
	// The right phone first, then the code again (the box is still open).
	await page.getByLabel("Số điện thoại", { exact: true }).fill(PHONE);
	await page.getByLabel("Mã ưu đãi").fill(giftCode);
	await page.getByRole("button", { name: "Áp dụng" }).click();
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	const summary = page.locator(".checkout-summary");
	await expect(summary.getByTestId("coupon-line")).toContainText("50.000");
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();

	// 4. Staff see the code used on that order; it cannot be used again.
	if (!admin) {
		// The CRM marks the code used once it has the order (the website's order queue): staff see it in the list.
		let used: CrmCustomer | undefined;
		await expect
			.poll(
				async () => {
					used = (await crmCustomers("q=0900000007&state=all")).items[0];
					return used?.state;
				},
				{ timeout: 60_000 },
			)
			.toBe("used");
		expect(used).toMatchObject({ code: giftCode });
		expect(used?.usedOrderCode).toBeTruthy();
		expect(
			(
				await crmStaff<{ items: { phone: string }[] }>(
					"GET",
					"/api/v1/birthday-gifts/todo",
				)
			).items.filter((g) => g.phone.endsWith(PHONE.slice(1))),
			"a used code is not waiting to be messaged",
		).toHaveLength(0);
	} else {
		const after = await admin.get(
			"birthdays/customers?q=0900000007&page=1&pageSize=50",
		);
		const used = after.rows[0];
		expect(used).toMatchObject({ code: giftCode, state: "used" });
		expect(used.usedOrder).toBeTruthy();
		await expect(page.locator(".order-result")).toContainText(
			`Đơn ${used.usedOrder} đã được tiếp nhận`,
		);
		expect(
			(await admin.get("birthdays/todo?page=1&pageSize=20")).total,
			"a used code is not waiting to be messaged",
		).toBe(0);
	}
	// The gift link is still kept in this browser: the next checkout tries it and says it is used.
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-shirt-pink-m"], quantity: 1 }],
				}),
			),
		variantIds("test-shirt-pink-m"),
	);
	await page.goto("/dat-hang");
	await expect(page.locator(".checkout-coupon [role=alert]")).toHaveText(
		"Mã ưu đãi đã hết lượt sử dụng.",
	);
	expect(
		await page.evaluate(() => localStorage.getItem("elimaz-gift-v1")),
	).toBeNull();
});

for (const viewport of [
	{ width: 375, height: 812 },
	{ width: 1512, height: 767 },
])
	test(`birthday card fits ${viewport.width}px and "Không, cảm ơn" is remembered`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		const gift = {
			enabled: true,
			amount: 50000,
			daysBefore: 7,
			validDays: 14,
			minLeadDays: 30,
			minOrder: 0,
		};
		if (onCrm) {
			// On the CRM the gift settings are the CRM's (website admin: 410 moved_to_crm); staff set them there.
			await setCrmBirthdayGift(gift);
		} else await (await staff(page)).post("birthdays/settings", gift);
		const phone = viewport.width < 500 ? "0900000011" : "0900000012";
		await order(page, phone);
		await page.getByLabel("Email (không bắt buộc)").fill("");
		await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		const card = page.locator(".birthday-gift");
		await expect(card).toBeVisible();
		// No email on the order: an optional box instead of the email tick.
		await expect(card.getByLabel("Thêm email (không bắt buộc)")).toBeVisible();
		const box = await card.boundingBox();
		expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
		// The arrow sits inside each select, clear of its right border, and the text never runs under it.
		for (const name of ["Ngày sinh", "Tháng sinh"]) {
			const select = card.getByLabel(name);
			const arrow = select.locator("xpath=following-sibling::*[name()='svg']");
			const [s, a] = [await select.boundingBox(), await arrow.boundingBox()];
			expect(a!.x + a!.width).toBeLessThanOrEqual(s!.x + s!.width - 10);
			expect(a!.y).toBeGreaterThan(s!.y);
			expect(a!.y + a!.height).toBeLessThan(s!.y + s!.height);
			expect(
				await select.evaluate((el) => {
					const c = getComputedStyle(el);
					return [c.appearance, Number.parseFloat(c.paddingRight)];
				}),
				// Lab select: the text stops 44px from the right edge, clear of the inset arrow.
			).toEqual(["none", 44]);
		}
		await card.screenshot({
			path: test.info().outputPath(`birthday-card-${viewport.width}.png`),
		});
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		const url = page.url();
		await card.getByRole("button", { name: "Không, cảm ơn" }).click();
		await expect(card).toHaveCount(0);
		await page.goto(url);
		await expect(
			page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
		).toBeVisible();
		await expect(page.locator(".birthday-gift")).toHaveCount(0);
		await expect(page.locator(".birthday-gift-known")).toHaveCount(0);
	});
