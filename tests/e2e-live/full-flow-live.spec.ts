// Trọn luồng trên bản thử đã deploy (chủ shop OK 17/12/2026): web thử (web.elimaz.com.vn) ↔ CRM thử (crm.elimaz.com.vn),
// như người thật làm. Chạy trên máy chủ bản thử, không trên Mac: scripts/live-e2e-vps.sh (đọc đầu tệp đó).
//   A. Luồng đơn: xem hàng → giỏ → đặt hàng → đơn hiện trong CRM (mã DH + 8 số) → nhân viên xác nhận, giao (hãng giả của
//      bản thử) → khách tra cứu thấy Đang giao rồi Đã giao.
//   B. Luồng CTV (như bộ affiliate của CI): nhân viên tạo và duyệt CTV, mã sai không gắn ai, khách đặt qua link /r/MÃ,
//      CTV tự mua không tính, giao → chờ duyệt → được duyệt, hoàn hàng lấy lại hoa hồng, kỳ chi tháng chưa hết bị từ chối.
//      Web thử chưa có dịch vụ gửi email nên khách chưa tạo được tài khoản: phần CTV tự đăng ký và xem trang CTV trên web
//      chỉ chạy ở CI (tests/e2e-crm/affiliate-flow.spec.ts); kỳ chi thật cần tháng đã hết (CI đổi đồng hồ máy chạy test).
// Mọi dữ liệu thử mang chữ "TEST-E2E"; afterAll hoàn hoặc hủy mọi đơn thử và tạm dừng CTV thử, để không lẫn vào số liệu.
// Chương trình CTV do scripts/live-e2e-vps.sh bật trước và tắt sau (CRM: scripts/live-affiliate-switch.mjs; web: cờ).
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
	type CrmProduct,
	call,
	cleanupOrder,
	crm,
	orderById,
	returnOrder,
	shipOrder,
} from "./crm-api";

// Trình duyệt thường: CRM coi lượt bấm từ "HeadlessChrome" là máy và không tính.
test.use({
	userAgent:
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
});
const run = String(randomInt(1000, 9999));
const SHIRT = "EA27.007"; // Sơ mi dài tay sợi tre nữ (mẫu bán chạy, có trên CRM thử)
const SHIRT_NAME = "Sơ mi dài tay sợi tre nữ";
const SKIRT = "ECV26.001";
const SKIRT_NAME = "CHÂN VÁY CÔNG SỞ DÁNG DÀI";
// Số thử cùng đầu số các test trước (0900111…), đuôi theo lượt chạy để mỗi lượt có khách riêng.
const phone = (n: number) =>
	`0900${String((Number(run) * 10 + n) % 1_000_000).padStart(6, "0")}`;
const shopper = { name: `TEST-E2E Khách đặt hàng ${run}`, phone: phone(1) };
const ctv = {
	name: `TEST-E2E Cộng tác viên ${run}`,
	phone: phone(2),
	email: `test-e2e-ctv-${run}@example.invalid`,
	code: `E2E${run}`,
};
const buyer1 = { name: `TEST-E2E Khách qua link ${run}`, phone: phone(3) };
const buyer2 = { name: `TEST-E2E Khách hoàn hàng ${run}`, phone: phone(4) };
const qrBuyer = { name: `TEST-E2E Khách chuyển khoản ${run}`, phone: phone(5) };
const made: string[] = []; // mã đơn thử, dọn ở afterAll
let affiliateId = "";

const vnd = (n: number) => new Intl.NumberFormat("vi-VN").format(n);

async function productUrl(page: Page, name: string): Promise<string> {
	await page.goto("/san-pham");
	const link = page.locator(`a[href^="/san-pham/"]`, { hasText: name }).first();
	await expect(link).toBeVisible();
	const href = await link.getAttribute("href");
	if (!href) throw new Error(`web không có link mẫu ${name}`);
	return href.split("?")[0] ?? href;
}

async function sellable(p: CrmProduct) {
	for (const v of p.variants.filter((x) => x.status === "active"))
		if ((await crm.available(v.id, p.code)) >= 2) return v;
	throw new Error(`${p.code} không còn biến thể nào có ≥ 2 cái`);
}

/** Xem hàng và thêm vào giỏ bằng tay như khách: chọn màu, size, bấm Thêm vào giỏ hàng. */
async function addToCart(page: Page, code: string, name: string) {
	const p = await crm.findProduct(code);
	const v = await sellable(p);
	await page.goto(await productUrl(page, name));
	await expect(page.getByRole("heading", { level: 1 })).toContainText(
		new RegExp(name, "iu"),
	);
	const colorBtn = page.getByRole("button", {
		name: new RegExp(`^Chọn màu ${v.color}$`, "iu"),
	});
	if (await colorBtn.count()) await colorBtn.first().click();
	await page
		.getByRole("button", { name: `Chọn size ${v.size}`, exact: true })
		.click();
	await page
		.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
		.first()
		.click();
	await expect(
		page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	return v;
}

/** Điền người nhận (địa chỉ riêng mỗi đơn: CRM giữ lại đơn trùng địa chỉ CTV), chọn Hãng giao hàng A và cách trả, bấm đặt. */
async function submitOrder(
	page: Page,
	who: { name: string; phone: string },
	street: string,
	pay: "cod" | "bank_qr",
): Promise<void> {
	await page.goto("/dat-hang");
	await page.getByLabel("Họ và tên", { exact: true }).fill(who.name);
	await page.getByLabel("Số điện thoại", { exact: true }).fill(who.phone);
	await page.getByLabel("Số nhà, tên đường", { exact: true }).fill(street);
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Thành phố Hà Nội", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường Cầu Giấy", exact: true })
		.click();
	const carrierA = page.getByRole("radio", { name: /Hãng giao hàng A/u });
	await ((await carrierA.count())
		? carrierA
		: page.locator("input[name=shipping]").first()
	).check();
	// Chuyển khoản QR đứng đầu và được chọn sẵn khi CRM bật; COD phải chọn.
	const method = page.locator(`input[name=payment][value=${pay}]`);
	await method.check({ force: true });
	await expect(method).toBeChecked();
	await page
		.getByRole("button", { name: "Đặt hàng", exact: true })
		.first()
		.click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/u, { timeout: 60_000 });
}

/** Đặt đơn trả khi nhận hàng; trả mã đơn khách thấy. */
async function placeOrder(
	page: Page,
	who: { name: string; phone: string },
	street: string,
): Promise<string> {
	await submitOrder(page, who, street, "cod");
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	// Trang cảm ơn hiện mã web (ELIMAZ-…) tới khi tải xong chi tiết đơn, rồi đổi sang mã CRM: chờ mã DH.
	const shown = page
		.locator("p", { hasText: "đã được tiếp nhận" })
		.locator("b")
		.first();
	try {
		await expect(shown, "mã đơn khách thấy: DH + 8 số").toHaveText(
			/^DH\d{8}$/u,
			{
				timeout: 15_000,
			},
		);
	} finally {
		made.push((await shown.innerText()).trim());
	}
	return (await shown.innerText()).trim();
}

/** Đơn CRM của một mã (đợi tới khi CRM có). */
async function crmOrder(code: string) {
	let id = "";
	await expect
		.poll(async () => (id = (await crm.findOrder(code))?.id ?? ""), {
			timeout: 30_000,
			message: `CRM có đơn ${code}`,
		})
		.not.toBe("");
	return orderById(id);
}

/** Khách tra cứu đơn trên web; trả chữ của trang. */
async function lookup(page: Page, code: string, tel: string) {
	await page.goto("/tra-cuu");
	await page.getByLabel("Mã đơn hàng").fill(code);
	await page.getByLabel("Số điện thoại đặt hàng").fill(tel);
	await page.getByRole("button", { name: "Xem đơn hàng" }).click();
	await page.waitForTimeout(2000);
	return page.locator("body").innerText();
}

type Balances = {
	estimated: number;
	pending: number;
	approved: number;
	paid: number;
};
const balances = async () =>
	(
		await call<{ balances: Balances }>(
			"GET",
			`/api/v1/affiliates/${affiliateId}`,
		)
	).balances;
const attribution = (orderId: string) =>
	call<{
		affiliateCode: string;
		reviewStatus: string;
		reviewReason: string;
		commission: number;
	}>("GET", `/api/v1/affiliate-attributions/by-order/${orderId}`).catch(
		() => null,
	);

test.afterAll(async () => {
	// Mọi đơn của các SĐT thử của lượt này (kể cả đơn test hỏng trước khi đọc được mã), cộng các mã đã đọc.
	const codes = new Set(made.filter((c) => /^DH\d{8}$/u.test(c)));
	for (const who of [shopper, ctv, buyer1, buyer2, qrBuyer])
		for (const c of await crm.orderCodesOfPhone(who.phone).catch(() => []))
			codes.add(c);
	for (const code of codes) await cleanupOrder(code);
	if (affiliateId) {
		const a = (
			await call<{ affiliate: { version: number; status: string } }>(
				"GET",
				`/api/v1/affiliates/${affiliateId}`,
			).catch((e: Error) => {
				console.log("không đọc được CTV thử", ctv.code, e.message);
				return null;
			})
		)?.affiliate;
		console.log("CTV thử", ctv.code, "đang", a?.status);
		if (a && a.status === "active")
			await call("POST", `/api/v1/affiliates/${affiliateId}/status`, {
				version: a.version,
				status: "suspended",
				reason: "TEST-E2E: CTV thử, dừng sau lượt chạy",
			})
				.then(() => console.log("tạm dừng CTV thử", ctv.code))
				.catch((e) => console.log("không tạm dừng được CTV thử", ctv.code, e));
	}
});

test.describe("A. luồng đơn", () => {
	test("xem hàng → giỏ → đặt → CRM có đơn DH + 8 số → nhân viên xác nhận, giao → web hiện Đang giao rồi Đã giao", async ({
		page,
	}) => {
		test.setTimeout(600_000);
		const v = await addToCart(page, SHIRT, SHIRT_NAME);
		const code = await placeOrder(
			page,
			shopper,
			`Số ${run} đường TEST-E2E Đơn Hàng`,
		);
		const o = await crmOrder(code);
		expect(o.code).toBe(code);
		expect(o.status).toBe("new");
		expect(o.items.map((i) => i.sku)).toEqual([v.sku]);
		expect(o.grandTotal).toBe(o.subtotal + o.shippingFee);
		expect(await lookup(page, code, shopper.phone)).toContain(
			vnd(o.grandTotal),
		);

		// Nhân viên xác nhận và giao: hãng giả nhận kiện, đang giao.
		await shipOrder(o.id, "in_transit");
		await expect
			.poll(() => lookup(page, code, shopper.phone), {
				timeout: 180_000,
				intervals: [15_000],
			})
			.toMatch(/Đang giao/iu);
		await shipOrder(o.id, "delivered");
		expect((await orderById(o.id)).status).toBe("delivered");
		await expect
			.poll(() => lookup(page, code, shopper.phone), {
				timeout: 180_000,
				intervals: [15_000],
			})
			.toMatch(/Đã giao/iu);
	});

	// Tiền vào là giao dịch giả lập SePay Test mode, do người chạy gửi (test không giữ khóa SePay): test in mã và số tiền,
	// chờ trong hạn thanh toán của đơn. Tắt bằng LIVE_QR=0 khi không có ai gửi.
	test("đơn chuyển khoản QR: chờ tiền → đã nhận tiền → giao, hãng không thu hộ → khách trả hàng, CRM mở khoản phải hoàn", async ({
		page,
	}) => {
		test.skip(
			process.env.LIVE_QR === "0",
			"LIVE_QR=0: không có ai gửi giao dịch giả lập",
		);
		test.setTimeout(2_700_000);
		const v = await addToCart(page, SHIRT, SHIRT_NAME);
		await submitOrder(
			page,
			qrBuyer,
			`Số ${run} đường TEST-E2E Chuyển Khoản`,
			"bank_qr",
		);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Quét mã để thanh toán",
			{ timeout: 30_000 },
		);
		await expect(
			page.getByRole("img", { name: "Mã QR chuyển khoản" }),
		).toBeVisible();
		const rows = await page.locator(".pay-rows").innerText();
		const transferCode = /ELZ[0-9A-Z]{8}/u.exec(rows)?.[0] ?? "";
		expect(transferCode).not.toBe("");

		let codes: string[] = [];
		await expect
			.poll(
				async () => (codes = await crm.orderCodesOfPhone(qrBuyer.phone)).length,
				{ timeout: 30_000 },
			)
			.toBe(1);
		const code = codes[0] ?? "";
		made.push(code);
		const o = await crmOrder(code);
		expect(o).toMatchObject({
			status: "new",
			paymentStatus: "unpaid",
			prepaidTotal: 0,
		});
		expect(o.items.map((i) => i.sku)).toEqual([v.sku]);
		expect(rows).toContain(vnd(o.grandTotal));

		console.log(
			`CẦN CHUYỂN TIỀN: ${transferCode} ${o.grandTotal} (đơn ${code})`,
		);
		await expect(
			page.getByRole("heading", { level: 1 }),
			"màn QR tự đổi khi CRM báo có tiền",
		).toHaveText("Đã nhận tiền", { timeout: 1_740_000 });
		expect(await orderById(o.id)).toMatchObject({
			paymentStatus: "paid",
			prepaidTotal: o.grandTotal,
			codAmount: 0,
		});
		expect(await lookup(page, code, qrBuyer.phone)).toMatch(/Đã thanh toán/iu);

		await shipOrder(o.id, "in_transit");
		const parcels = await call<{
			items: { status: string; codAmount: number }[];
		}>("GET", `/api/v1/orders/${o.id}/shipments`);
		expect(
			parcels.items
				.filter((x) => x.status !== "cancelled")
				.map((x) => x.codAmount),
			"khách đã trả đủ: hãng không thu thêm",
		).toEqual([0]);
		await expect
			.poll(() => lookup(page, code, qrBuyer.phone), {
				timeout: 180_000,
				intervals: [15_000],
			})
			.toMatch(/Đang giao/iu);
		await shipOrder(o.id, "delivered");
		await expect
			.poll(() => lookup(page, code, qrBuyer.phone), {
				timeout: 180_000,
				intervals: [15_000],
			})
			.toMatch(/Đã giao/iu);
		expect(await lookup(page, code, qrBuyer.phone)).toMatch(/Đã thanh toán/iu);

		await returnOrder(o.id, "TEST-E2E khách trả hàng đã chuyển khoản");
		const owed = () =>
			call<{
				items: { id: string; source: string; amount: number; status: string }[];
			}>("GET", `/api/v1/refund-obligations?orderId=${o.id}`);
		await expect
			.poll(
				async () => (await owed()).items.map((x) => `${x.source} ${x.status}`),
				{
					timeout: 60_000,
					intervals: [3_000],
				},
			)
			.toEqual(["customer_return open"]);
		console.log(
			`khoản phải hoàn của đơn ${code}:`,
			(await owed()).items[0]?.amount,
		);
	});
});

test.describe("B. luồng CTV", () => {
	test.describe.configure({ mode: "serial" });
	let ctvContext: BrowserContext;
	const orders: Record<
		"buyer1" | "buyer2" | "self",
		{ code: string; id: string }
	> = {} as never;

	test.beforeAll(async ({ browser }) => {
		ctvContext = await browser.newContext();
	});
	test.afterAll(async () => ctvContext?.close());

	test("1. nhân viên tạo CTV, xác minh danh tính, duyệt với mã; web nhận mã", async ({
		request,
	}) => {
		expect(
			(await request.get("/api/affiliate/code?c=ZZZZ999")).status(),
			"cờ CTV của web thử đang bật",
		).toBe(200);
		const created = await call<{ id: string; version: number; status: string }>(
			"POST",
			"/api/v1/affiliates",
			{
				fullName: ctv.name,
				phone: ctv.phone,
				email: ctv.email,
				channels: "TEST-E2E (dữ liệu thử)",
			},
		);
		affiliateId = created.id;
		const verified = await call<{ version: number; identityVerified: boolean }>(
			"POST",
			`/api/v1/affiliates/${affiliateId}/verify-identity`,
			{
				version: created.version,
				method: "video_call",
				note: "TEST-E2E gọi video",
			},
		);
		expect(verified.identityVerified).toBe(true);
		const approved = await call<{ status: string; code?: string }>(
			"POST",
			`/api/v1/affiliates/${affiliateId}/approve`,
			{
				version: verified.version,
				code: ctv.code,
			},
		);
		expect(approved.status).toBe("active");
		await expect
			.poll(
				async () =>
					(await request.get(`/api/affiliate/code?c=${ctv.code}`)).json(),
				{ timeout: 60_000 },
			)
			.toMatchObject({ valid: true });
	});

	test("2. mã không có: không có cookie, trang đặt hàng không ghi 'được giới thiệu'", async ({
		page,
		context,
		request,
	}) => {
		const res = await request.get("/r/ZZZZ999?to=/san-pham", {
			maxRedirects: 0,
		});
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
		await page.goto("/r/ZZZZ999?to=/san-pham");
		await expect(page).toHaveURL(/\/san-pham$/u);
		expect(
			(await context.cookies()).find((c) => c.name === "elz_ref"),
		).toBeUndefined();
		await addToCart(page, SKIRT, SKIRT_NAME);
		await page.goto("/dat-hang");
		await expect(page.getByTestId("referral-by")).toHaveCount(0);
	});

	test("3. hai khách bấm /r/MÃ rồi đặt: CRM gắn cả hai đơn cho CTV, hoa hồng dự kiến", async ({
		browser,
	}) => {
		test.setTimeout(400_000);
		for (const [key, who, code, name] of [
			["buyer1", buyer1, SKIRT, SKIRT_NAME],
			["buyer2", buyer2, SHIRT, SHIRT_NAME],
		] as const) {
			const context = await browser.newContext();
			const page = await context.newPage();
			await page.goto(`/r/${ctv.code}?to=/san-pham`);
			await expect(page).toHaveURL(/\/san-pham$/u);
			expect(
				(await context.cookies()).find((c) => c.name === "elz_ref")?.httpOnly,
			).toBe(true);
			await addToCart(page, code, name);
			await page.goto("/dat-hang");
			await expect(page.getByTestId("referral-by")).toHaveText(
				`Được giới thiệu bởi: ${ctv.code}`,
			);
			const ref = await placeOrder(
				page,
				who,
				`Số ${run} đường TEST-E2E Link ${key}`,
			);
			orders[key] = { code: ref, id: (await crmOrder(ref)).id };
			await context.close();
		}
		for (const key of ["buyer1", "buyer2"] as const)
			await expect
				.poll(async () => (await attribution(orders[key].id))?.affiliateCode, {
					timeout: 90_000,
					intervals: [3_000],
				})
				.toBe(ctv.code);
		await expect
			.poll(async () => (await balances()).estimated, {
				timeout: 90_000,
				intervals: [3_000],
			})
			.toBeGreaterThan(0);
		const stats = await call<{ clicks?: number }>(
			"GET",
			`/api/v1/affiliates/${affiliateId}`,
		);
		console.log(
			"CTV sau 2 đơn:",
			JSON.stringify({ balances: await balances(), clicks: stats.clicks }),
		);
	});

	test("4. CTV tự mua qua link của mình: ghi nhận nhưng không tính (tự mua)", async () => {
		test.setTimeout(300_000);
		const page = await ctvContext.newPage();
		const before = await balances();
		await page.goto(`/r/${ctv.code}?to=/san-pham`);
		await addToCart(page, SHIRT, SHIRT_NAME);
		await page.goto("/dat-hang");
		await expect(page.getByTestId("referral-by")).toHaveText(
			`Được giới thiệu bởi: ${ctv.code}`,
		);
		const ref = await placeOrder(
			page,
			{ name: ctv.name, phone: ctv.phone },
			`Số ${run} đường TEST-E2E Tự Mua`,
		);
		orders.self = { code: ref, id: (await crmOrder(ref)).id };
		await expect
			.poll(async () => JSON.stringify(await attribution(orders.self.id)), {
				timeout: 90_000,
				intervals: [3_000],
			})
			.toMatch(/self_purchase/u);
		expect((await balances()).estimated).toBe(before.estimated);
		await page.close();
	});

	test("5. hai đơn giao xong → chờ duyệt → được duyệt", async () => {
		test.setTimeout(900_000);
		await shipOrder(orders.buyer1.id, "delivered");
		await shipOrder(orders.buyer2.id, "delivered");
		await expect
			.poll(async () => (await balances()).pending, {
				timeout: 120_000,
				intervals: [5_000],
			})
			.toBeGreaterThan(0);
		// CRM duyệt hoa hồng tới hạn mỗi giờ (lịch affiliate.approve_due): lệnh của máy chạy test đưa lịch đó về ngay bây giờ.
		const cmd = process.env.LIVE_APPROVE_NOW_CMD?.trim();
		if (!cmd)
			throw new Error(
				"LIVE_APPROVE_NOW_CMD chưa đặt (scripts/live-e2e-vps.sh đặt)",
			);
		execFileSync(cmd, [], { stdio: "inherit", timeout: 90_000 });
		await expect
			.poll(async () => (await balances()).approved, {
				timeout: 180_000,
				intervals: [5_000],
			})
			.toBeGreaterThan(0);
		expect((await balances()).pending).toBe(0);
	});

	test("6. đơn bị hoàn lấy lại hoa hồng", async () => {
		const before = await balances();
		await returnOrder(orders.buyer2.id, "TEST-E2E khách trả hàng");
		await expect
			.poll(async () => (await balances()).approved, {
				timeout: 120_000,
				intervals: [3_000],
			})
			.toBeLessThan(before.approved);
		expect((await balances()).approved).toBeGreaterThan(0);
	});

	test("7. kỳ chi tháng này: CRM không cho lập khi tháng chưa hết", async () => {
		const ict = new Date(Date.now() + 7 * 3_600_000);
		const period = `${ict.getUTCFullYear()}-${String(ict.getUTCMonth() + 1).padStart(2, "0")}`;
		const err = await call("POST", "/api/v1/affiliate-payout-runs", {
			period,
			kind: "trial",
		}).then(
			() => "",
			(e: Error) => e.message,
		);
		expect(err, "kỳ chi của tháng chưa hết bị từ chối").toMatch(
			/period_not_ended/u,
		);
	});
});
