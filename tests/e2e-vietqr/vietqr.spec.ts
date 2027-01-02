import { expect, type Page, test } from "@playwright/test";
import {
	crmProduct,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../support/crm-catalog";
import {
	type FakeCrm,
	fakeClosedLink,
	fakeExpireOrder,
	fakeKeepOrder,
	fakePayment,
	fakePayOrder,
	startFakeCrm,
} from "../support/fake-crm";

const LINE = `crm-${variantId(1, 0)}`;
let crm: FakeCrm;
test.beforeAll(async ({}, info) => {
	crm = await startFakeCrm({
		port: Number(process.env.E2E_VIETQR_PORT) + 1,
	});
	crm.state.products = [crmProduct(1)];
	crm.state.taxonomy = sampleTaxonomy;
	crm.state.locations = sampleLocations;
	crm.state.priceOrders = true;
	// Each screen size (and a worker restarted after a failure) has a new fake CRM, the website keeps its orders.
	crm.state.orderCodeOffset = info.workerIndex * 1000;
	crm.state.shipping.fallbackFee = 30_000;
	switchQr(true);
});
test.afterAll(() => crm.close());

function switchQr(on: boolean) {
	crm.state.webSite = {
		household: false,
		payment: { bankQrEnabled: on, expiresMinutes: 30 },
	};
}
const lastOrder = () => [...crm.state.orders.keys()].at(-1) as string;
const qr = (page: Page) => page.getByRole("img", { name: "Mã QR chuyển khoản" });

/** A real picture that can be held and saved, with the QR's dark squares on it, and nothing over what is copied. */
async function drawn(page: Page) {
	await expect(qr(page)).toBeVisible();
	expect(
		await qr(page).evaluate(async (el) => {
			const img = el as HTMLImageElement,
				c = document.createElement("canvas");
			await img.decode();
			c.width = c.height = img.naturalWidth;
			const g = c.getContext("2d")!;
			g.drawImage(img, 0, 0);
			const d = g.getImageData(0, 0, c.width, c.height).data;
			let dark = 0;
			for (let i = 0; i < d.length; i += 4)
				if (d[i] < 50 && d[i + 3] > 200) dark++;
			return dark / (d.length / 4);
		}),
	).toBeGreaterThan(0.15);
	if ((page.viewportSize()?.width ?? 0) < 768)
		await expect(page.locator(".contact-actions:visible")).toHaveCount(0);
}

async function openCheckout(page: Page) {
	await page.goto("/");
	await page.evaluate(
		(id) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({ version: 1, lines: [{ variantId: id, quantity: 1 }] }),
			),
		LINE,
	);
	// The website's copy of the CRM (catalogue, the shop's switch) arrives a moment after the server starts.
	await expect(async () => {
		await page.goto("/dat-hang");
		await expect(page.getByRole("radio", { name: /Chuyển khoản QR/ })).toBeAttached(
			{ timeout: 3000 },
		);
	}).toPass({ timeout: 60_000 });
}
async function fill(page: Page) {
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử QR");
	await page
		.getByLabel("Số điện thoại", { exact: true })
		.fill(`09${String(Date.now()).slice(-8)}`);
	await page
		.getByLabel("Số nhà, tên đường", { exact: true })
		.fill("12 Đường Thử");
	await page.getByRole("button", { name: "Tỉnh / thành phố", exact: true }).click();
	await page.getByRole("option").first().click();
	await page.getByRole("option").first().click();
	await page.locator("input[name=shipping]").first().check({ force: true });
	await expect(page.getByRole("button", { name: "Đặt hàng", exact: true })).toBeEnabled();
}
async function order(page: Page) {
	await openCheckout(page);
	await fill(page);
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/);
	await drawn(page);
	return lastOrder();
}

test("QR is first and chosen; the screen shows what the CRM made and turns to 'Đã nhận tiền' by itself", async ({
	page,
}, info) => {
	await openCheckout(page);
	const methods = page.locator("input[name=payment]");
	await expect(methods).toHaveCount(2);
	await expect(methods.nth(0)).toHaveValue("bank_qr");
	await expect(methods.nth(0)).toBeChecked();
	await expect(methods.nth(1)).toHaveValue("cod");
	await fill(page);
	await page.screenshot({
		path: info.outputPath("dat-hang.png"),
		fullPage: true,
	});
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	const pay = crm.state.payments;
	await expect(qr(page)).toBeVisible();
	const ref = lastOrder();
	const p = pay.get(ref)!;
	await expect(qr(page)).toHaveAttribute("data-payload", p.qrPayload);
	await drawn(page);
	const main = page.locator("main");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Quét mã để thanh toán",
	);
	await expect(main).toContainText(p.transferCode);
	await expect(main).toContainText(p.accountNumber);
	await expect(main.locator(".pay-rows")).toContainText("480.000");
	await expect(page.getByTestId("pay-countdown")).toHaveText(/^(30:00|29:\d\d)$/);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.screenshot({ path: info.outputPath("qr.png"), fullPage: true });

	fakePayOrder(crm, ref, p.amount);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Đã nhận tiền",
		{ timeout: 15_000 },
	);
	await expect(qr(page)).toHaveCount(0);
	await page.screenshot({ path: info.outputPath("da-nhan.png"), fullPage: true });
	await page.getByRole("link", { name: "Theo dõi đơn hàng" }).click();
	await expect(page.getByTestId("order-payment")).toHaveText("Đã thanh toán");
	expect(crm.state.orders.size).toBeGreaterThan(0);
});

test("too little: no QR for the full sum any more, the rest with the same code; then the rest arrives", async ({
	page,
}, info) => {
	const ref = await order(page);
	const p = crm.state.payments.get(ref)!;
	await page.goto(`/don-hang/${ref}`);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Đơn đang chờ chuyển khoản",
	);
	await expect(page.getByTestId("order-payment")).toHaveText("Chờ chuyển khoản");
	fakePayOrder(crm, ref, 100_000);
	// The money received comes with the order, which the server remembers 30 s.
	await expect(page.locator(".pay")).toContainText("còn thiếu", {
		timeout: 45_000,
	});
	await expect(page.locator(".pay-rows")).toContainText("380.000");
	await expect(page.locator(".pay-rows")).toContainText(p.transferCode);
	await expect(qr(page)).toHaveCount(0);
	await expect(page.getByTestId("order-payment")).toContainText("còn 380.000");
	await page.screenshot({ path: info.outputPath("thieu.png"), fullPage: true });
	fakePayOrder(crm, ref, p.amount - 100_000);
	await expect(page.getByRole("heading", { name: "Đã nhận tiền" })).toBeVisible({
		timeout: 15_000,
	});
	await expect(page.getByTestId("order-payment")).toHaveText("Đã thanh toán");
});

test("looked up from another browser while waiting: the QR and 'Chờ chuyển khoản' are there too", async ({
	page,
	browser,
}) => {
	const ref = await order(page);
	const order$ = crm.state.orders.get(ref)!;
	const other = await (
		await browser.newContext({ baseURL: new URL(page.url()).origin })
	).newPage();
	await other.goto("/tra-cuu");
	await other.getByLabel("Mã đơn hàng").fill(order$.code);
	await other
		.getByLabel("Số điện thoại đặt hàng")
		.fill(
			(order$.request as { customer: { phone: string } }).customer.phone,
		);
	await other.getByRole("button", { name: "Xem đơn hàng" }).click();
	await expect(other.getByRole("heading", { level: 1 })).toHaveText(
		"Đơn đang chờ chuyển khoản",
	);
	await expect(other.getByTestId("order-payment")).toHaveText(
		"Chờ chuyển khoản",
	);
	await expect(qr(other)).toBeVisible();
	await other.context().close();
});

test("too much: received, and the shop will give the rest back", async ({
	page,
}) => {
	const ref = await order(page);
	fakePayOrder(crm, ref, crm.state.payments.get(ref)!.amount + 50_000);
	await expect(page.locator("main")).toContainText("chuyển dư 50.000", {
		timeout: 15_000,
	});
});

test("time over: being checked until the CRM decides, then cancelled, and 'Đặt lại' fills the checkout", async ({
	page,
}, info) => {
	const ref = await order(page);
	crm.state.payments.set(ref, {
		...crm.state.payments.get(ref)!,
		expiresAt: new Date(Date.now() + 1000).toISOString(),
	});
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Đã hết giờ chuyển khoản",
		{ timeout: 15_000 },
	);
	await expect(qr(page)).toHaveCount(0);
	fakeExpireOrder(crm, ref);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Đơn đã hủy vì quá hạn thanh toán",
		{ timeout: 15_000 },
	);
	await page.screenshot({ path: info.outputPath("qua-han.png"), fullPage: true });
	await page.goto(`/don-hang/${ref}`);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Đơn đã hủy vì quá hạn thanh toán",
	);
	await expect(page.getByTestId("order-payment")).toHaveText("Chưa thanh toán");
	await page.getByRole("button", { name: "Đặt lại" }).click();
	await expect(page).toHaveURL(/dat-hang/);
	await expect(page.getByTestId("checkout-total")).toContainText("450.000");
});

test("money without the code, attached by staff: 'Đã nhận tiền', never 'the QR no longer works'", async ({
	page,
}, info) => {
	const ref = await order(page);
	const due = crm.state.orderViews.get(ref)!.grandTotal;
	fakeKeepOrder(crm, ref, { received: due, attempt: "cancelled" });
	const title = page.getByRole("heading", { level: 1 });
	await expect(title).toHaveText("Đã nhận tiền", { timeout: 15_000 });
	await expect(page.locator("main")).not.toContainText("không còn hiệu lực");
	await expect(page.locator("main")).not.toContainText("chuyển dư");
	await page.reload();
	await expect(title).toHaveText("Đã nhận tiền");
	await page.screenshot({ path: info.outputPath("gan-tay.png"), fullPage: true });
});

test("late money on a restored order: 'Đã nhận tiền'; while still cancelled it says cancelled", async ({
	page,
}) => {
	const ref = await order(page);
	const title = page.getByRole("heading", { level: 1 });
	fakeExpireOrder(crm, ref);
	await expect(title).toHaveText("Đơn đã hủy vì quá hạn thanh toán", {
		timeout: 15_000,
	});
	const due = crm.state.orderViews.get(ref)!.grandTotal;
	crm.state.orderViews.set(ref, {
		...crm.state.orderViews.get(ref)!,
		prepaidTotal: due,
		paymentStatus: "paid",
	});
	await page.reload();
	await expect(title).toHaveText("Đơn đã hủy vì quá hạn thanh toán");
	fakeKeepOrder(crm, ref, { received: due, attempt: "expired" });
	await page.reload();
	await expect(title).toHaveText("Đã nhận tiền");
});

for (const received of [0, 100_000])
	test(`staff moved the order to cash, ${received} received: what is left to pay on delivery`, async ({
		page,
	}, info) => {
		const ref = await order(page);
		const total = crm.state.orderViews.get(ref)!.grandTotal;
		fakeKeepOrder(crm, ref, { received, attempt: "cancelled" });
		const title = page.getByRole("heading", { level: 1 });
		const main = page.locator("main");
		await expect(title).toHaveText(
			"Đơn đã chuyển sang thanh toán khi nhận hàng",
			{ timeout: 15_000 },
		);
		await expect(main).toContainText(
			`Bạn trả ${(total - received).toLocaleString("vi-VN")}`,
		);
		await expect(main).toContainText("không cần chuyển khoản nữa");
		await expect(main).not.toContainText("không còn hiệu lực");
		await expect(main).not.toContainText("Đã nhận tiền");
		await expect(qr(page)).toHaveCount(0);
		await page.reload();
		await expect(title).toHaveText(
			"Đơn đã chuyển sang thanh toán khi nhận hàng",
		);
		await page.screenshot({
			path: info.outputPath("tra-khi-nhan.png"),
			fullPage: true,
		});
	});

test("staff changed the order: the QR on screen is drawn again", async ({
	page,
}) => {
	const ref = await order(page);
	const next = fakePayment({ amount: 610_000 });
	crm.state.payments.set(ref, next);
	await expect(qr(page)).toHaveAttribute("data-payload", next.qrPayload, {
		timeout: 15_000,
	});
	await drawn(page);
	await expect(page.locator(".pay-rows")).toContainText("610.000");
});

test("cash on delivery: as before, no QR", async ({ page }) => {
	await openCheckout(page);
	await fill(page);
	await page.locator("input[name=payment][value=cod]").check({ force: true });
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	await expect(page.locator(".pay")).toHaveCount(0);
	expect(crm.state.payments.has(lastOrder())).toBe(false);
});

test("the shop switches transfers off while the checkout is open: cash is chosen, nothing ordered until she agrees", async ({
	page,
}, info) => {
	await openCheckout(page);
	await fill(page);
	const before = crm.state.orders.size;
	switchQr(false);
	try {
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		await expect(page.locator(".checkout-source-notice")).toContainText(
			"tạm ngừng nhận chuyển khoản",
		);
		await expect(page.locator("input[name=payment]")).toHaveCount(0);
		expect(crm.state.orders.size).toBe(before);
		await page.screenshot({
			path: info.outputPath("tat-giua-chung.png"),
			fullPage: true,
		});
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		await expect(
			page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
		).toBeVisible();
		expect(crm.state.orders.size).toBe(before + 1);
	} finally {
		switchQr(true);
	}
});

test("policy, FAQ, home, product page and footer say both ways while transfers are on", async ({
	page,
}) => {
	await openCheckout(page);
	await page.goto("/thong-tin/thanh-toan");
	await expect(
		page.getByRole("heading", { name: "Chuyển khoản QR" }),
	).toBeVisible();
	await expect(page.locator("main")).not.toContainText("chỉ chấp nhận");
	await expect(page.locator(".footer-payments li")).toHaveCount(2);
	await page.goto("/thong-tin/cau-hoi");
	await expect(page.locator("main")).toContainText("Nếu chọn chuyển khoản QR");
	await page.goto("/");
	await expect(page.locator("main")).toContainText("Chuyển khoản QR hoặc COD");
	await page.goto("/gio-hang");
	await expect(page.locator("main")).toContainText(
		"Chuyển khoản QR hoặc trả tiền khi nhận hàng",
	);
});

test.describe("staff's link", () => {
	const token = "Thu_-123".repeat(4);
	const open = (page: Page) => page.goto(`/thanh-toan/${token}`);

	test("to pay, then paid; the token is in no request address but the page's own", async ({
		page,
	}, info) => {
		const leaks: string[] = [];
		page.on("request", (r) => {
			if (r.isNavigationRequest()) return;
			if (r.url().includes(token) || r.headers().referer?.includes(token))
				leaks.push(r.url());
		});
		const payment = fakePayment({ amount: 480_000, minutes: 24 * 60 });
		crm.state.paymentLinks.set(token, { orderCode: "DH000777", payment });
		const response = await open(page);
		expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
		expect(response?.headers()["x-robots-tag"]).toContain("noindex");
		await expect(qr(page)).toHaveAttribute("data-payload", payment.qrPayload);
		await drawn(page);
		await expect(page.locator("main")).toContainText("DH000777");
		await expect(page.getByTestId("pay-countdown")).toHaveText(/^23:5\d:\d\d$/);
		await page.screenshot({ path: info.outputPath("link.png"), fullPage: true });
		crm.state.paymentLinks.set(token, {
			orderCode: "DH000777",
			payment: { ...payment, status: "paid", paidAt: new Date().toISOString() },
		});
		await expect(page.getByRole("heading", { name: "Đã nhận tiền" })).toBeVisible({
			timeout: 15_000,
		});
		expect(leaks).toEqual([]);
	});

	test("leaving it loads a new page: measuring tools never share a page with the token", async ({
		page,
	}) => {
		crm.state.paymentLinks.set(token, {
			orderCode: "DH000777",
			payment: fakePayment(),
		});
		await open(page);
		await expect(qr(page)).toBeVisible();
		await page.evaluate(() => {
			(window as { samePage?: boolean }).samePage = true;
		});
		await page.getByRole("link", { name: "Chính sách bảo mật" }).click();
		await expect(page).toHaveURL(/thong-tin\/bao-mat/);
		expect(
			await page.evaluate(() => (window as { samePage?: boolean }).samePage),
		).toBeUndefined();
		expect(await page.evaluate(() => document.referrer)).toBe("");
	});

	test("shipped: pay on delivery, no QR", async ({ page }) => {
		crm.state.paymentLinks.set(token, fakeClosedLink("cancelled", "shipped"));
		await open(page);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Đơn đã gửi, thanh toán khi nhận hàng",
		);
		await expect(qr(page)).toHaveCount(0);
	});

	test("paid another way: 'Đã nhận tiền'", async ({ page }) => {
		crm.state.paymentLinks.set(token, fakeClosedLink("cancelled", "paid"));
		await open(page);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Đã nhận tiền",
		);
		await expect(page.locator("main")).not.toContainText("chuyển dư");
		await expect(qr(page)).toHaveCount(0);
	});

	test("over: the code no longer works, but never 'the order is cancelled'", async ({
		page,
	}) => {
		crm.state.paymentLinks.set(token, fakeClosedLink("expired"));
		await open(page);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Mã QR này không còn hiệu lực",
		);
		await expect(page.locator("main")).not.toContainText("đã hủy vì");
	});

	test("wrong or cancelled", async ({ page }) => {
		crm.state.paymentLinks.delete(token);
		await open(page);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Link thanh toán không còn dùng được",
		);
	});
});
