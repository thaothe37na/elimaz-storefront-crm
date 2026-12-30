import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

async function cart(page: import("@playwright/test").Page) {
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
	await page.goto("/dat-hang");
}
async function recipient(page: import("@playwright/test").Page) {
	await page
		.getByLabel("Họ và tên", { exact: true })
		.fill("Khách thử checkout");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000000");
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
}
test("guest selects location and carrier, submits once and sees uncollected order", async ({
	page,
}) => {
	await cart(page);
	await expect(
		page.getByRole("heading", { name: "Thông tin đặt hàng" }),
	).toBeVisible();
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.locator(".checkout-summary").getByTestId("checkout-total"),
	).toContainText("529.000");
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/);
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	await page.getByText("Sản phẩm và chi tiết tiền", { exact: true }).click();
	await expect(page.getByText("Chưa thu tiền", { exact: true })).toBeVisible();
	const url = page.url();
	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	expect(page.url()).toBe(url);
	expect(
		await page.evaluate(
			() => JSON.parse(localStorage.getItem("elimaz-cart-v1") ?? "{}").lines,
		),
	).toEqual([]);
});
for (const width of [390, 1366])
	test(`someone else receives the parcel: two boxes, checked, shown on the result at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await cart(page);
		await expect(
			page.getByRole("heading", { name: /Người đặt hàng/ }),
		).toBeVisible();
		await recipient(page);
		// Lab: the box opens under the buyer's details and focuses the receiver's name.
		await page
			.getByRole("checkbox", { name: /Giao cho người khác nhận/ })
			.check();
		await expect(page.getByLabel("Họ tên người nhận")).toBeFocused();
		await expect(
			page.getByText("ELIMAZ xác nhận đơn với bạn, gọi người nhận khi giao."),
		).toBeVisible();
		await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
		// Empty receiver: the order is not sent and both receiver fields say why.
		const order = page
			.locator(".order-dock")
			.getByRole("button", { name: "Đặt hàng", exact: true });
		await expect(order).toBeEnabled();
		await page
			.locator("#checkout-form")
			.evaluate((form: HTMLFormElement) => form.requestSubmit());
		await expect(page.getByText("Nhập tên người nhận.")).toBeVisible();
		await expect(
			page.getByText("Số điện thoại người nhận chưa hợp lệ."),
		).toBeVisible();
		await expect(page).toHaveURL(/dat-hang/);
		await page.getByLabel("Họ tên người nhận").fill("Trần Thu Hà");
		await page.getByLabel("Số điện thoại người nhận").fill("0912 345 678");
		await expect(order).toBeEnabled();
		await order.scrollIntoViewIfNeeded();
		await order.click();
		await expect(page).toHaveURL(/ket-qua-dat-hang/);
		await page.getByText("Thông tin người nhận", { exact: true }).click();
		const who = page.locator("dl.who");
		await expect(who).toContainText("Người đặt");
		await expect(who).toContainText("Khách thử checkout · 0900000000");
		await expect(who).toContainText("Trần Thu Hà · 0912345678");
		await expect(who).toContainText("Địa chỉ thử nghiệm");
	});
for (const width of [390, 1512])
	test(`checkout and result read like the lab at ${width}px: "Màu · Size", "Đơn hàng (N món)", "Tổng đơn hàng"`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await cart(page);
		await recipient(page);
		await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
		const summary = page.locator(".checkout-summary");
		if (width < 760) {
			await expect(page.locator(".sumtog")).toContainText("Đơn hàng (1 món)");
			await page.locator(".sumtog").click();
		} else
			await expect(
				summary.getByRole("heading", { name: "Đơn hàng (1 món)" }),
			).toBeVisible();
		await expect(
			summary.getByText("Xanh than · Size XL", { exact: true }),
		).toBeVisible();
		await expect(summary.locator(".lp.tot")).toContainText("Tổng đơn hàng");
		const order = page
			.locator(".order-dock")
			.getByRole("button", { name: "Đặt hàng", exact: true });
		// Laptop summary: "Đặt hàng · 529.000 ₫"; phone bar: the total beside a plain "Đặt hàng".
		if (width < 760) await expect(order.locator(".in-sum")).toBeHidden();
		else {
			await order.scrollIntoViewIfNeeded();
			await expect(order).toHaveText(/^Đặt hàng · 529\.000/);
			await expect(order.locator(".in-sum")).toBeVisible();
		}
		await order.click();
		await expect(page).toHaveURL(/ket-qua-dat-hang/);
		const res = page.locator(".res-sum");
		if (width >= 760) {
			await expect(
				res.getByText("Xanh than · Size XL", { exact: true }),
			).toBeVisible();
			await expect(res.locator(".lp.tot")).toContainText("Tổng đơn hàng");
			await expect(res).toContainText("Tiền hàng");
		} else {
			await page
				.getByText("Sản phẩm và chi tiết tiền", { exact: true })
				.click();
			await expect(page.locator(".lp.total").first()).toContainText(
				"Tổng đơn hàng",
			);
		}
	});
test("a copied result link opened in another browser says so instead of a lost connection", async ({
	page,
	browser,
}) => {
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	const url = page.url();
	for (const viewport of [
		{ width: 375, height: 812 },
		{ width: 1512, height: 767 },
	]) {
		const other = await browser.newContext({ baseURL: appOrigin(), viewport });
		const copy = await other.newPage();
		for (const link of [url, "/ket-qua-dat-hang?intent=sai-ma"]) {
			await copy.goto(link);
			await expect(
				copy.getByRole("heading", {
					name: "Không xem được đơn trên trình duyệt này",
				}),
			).toBeVisible();
			await expect(copy.getByText("Kết nối bị gián đoạn")).toHaveCount(0);
			await expect(copy.getByText("Khách thử checkout")).toHaveCount(0);
			const lookup = copy.getByRole("link", {
				name: "Tra cứu đơn bằng số điện thoại",
			});
			await expect(lookup).toHaveAttribute("href", "/tra-cuu");
			const box = await lookup.boundingBox();
			expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
			expect(
				await copy.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
		}
		await other.close();
	}
});
test("desktop anchored selectors reset ward and shipping when province changes", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm B", exact: true })
		.click();
	await expect(page.getByRole("radio")).toHaveCount(0);
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(
		page.getByRole("option", { name: "Phường thử nghiệm B", exact: true }),
	).toBeVisible();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveValue(
		"Khách thử checkout",
	);
});
test("mobile uses a single dialog for province then ward and returns focus", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await cart(page);
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await expect(page.getByRole("dialog")).toBeVisible();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await expect(page.getByRole("dialog")).toBeVisible();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Tỉnh / thành phố", exact: true }),
	).toBeFocused();
});
test("selected mobile address controls stay inside their own columns", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await cart(page);
	await recipient(page);
	expect(
		await page.locator(".address-trigger").evaluateAll((buttons) =>
			buttons.every((button) => {
				const rect = button.getBoundingClientRect(),
					parent = button.parentElement!.getBoundingClientRect();
				return rect.left >= parent.left && rect.right <= parent.right + 1;
			}),
		),
	).toBe(true);
});
test("a lost checkout response recovers the same order without a new request key", async ({
	page,
}) => {
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
	let submitted = 0;
	const bodies: string[] = [];
	await page.route("**/commerce/v1/checkouts", async (route) => {
		submitted++;
		bodies.push(route.request().postData()!);
		const response = await route.fetch();
		if (submitted === 1) await route.abort("failed");
		else await route.fulfill({ response });
	});
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Kiểm tra lại đơn", exact: true }),
	).toBeEnabled();
	await page
		.getByRole("button", { name: "Kiểm tra lại đơn", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	expect(bodies.length).toBe(2);
	expect(bodies[1]).toBe(bodies[0]);
	await page
		.getByRole("link", { name: "Theo dõi đơn hàng", exact: true })
		.click();
	await expect(
		page.getByRole("heading", {
			name: "Đơn đang chờ ELIMAZ xác nhận",
			exact: true,
		}),
	).toBeVisible();
	await expect(page.getByText("Chưa thu tiền", { exact: true })).toBeVisible();
});
test("logged-in purchase appears in its account and another account with the same phone cannot open it", async ({
	page,
	browser,
}) => {
	const { randomUUID } = await import("node:crypto"),
		{ default: Database } = await import("better-sqlite3"),
		{ resolve } = await import("node:path");
	async function customer(target: import("@playwright/test").Page) {
		const email = "purchase-" + randomUUID() + "@example.invalid",
			password = "PurchaseTestOnly!2026";
		const signup = await target.request.post("/api/auth/sign-up/email", {
			headers: { origin: appOrigin() },
			data: {
				name: "Khách thử tài khoản",
				email,
				password,
				contactPhone: "0900000000",
				acceptedTerms: true,
				callbackURL: `${appOrigin()}/tai-khoan/xac-minh?state=verified`,
			},
		});
		expect(signup.status()).toBe(200);
		const db = new Database(
			resolve(process.env.E2E_DATA_DIR!, "customers.sqlite"),
			{ readonly: true },
		);
		let url: string;
		try {
			url = (
				db
					.prepare(
						"SELECT url FROM email_outbox WHERE email=? AND kind='verify' ORDER BY createdAt DESC LIMIT 1",
					)
					.get(email) as { url: string }
			).url;
		} finally {
			db.close();
		}
		await target.goto(url);
		const login = await target.request.post("/api/auth/sign-in/email", {
			headers: { origin: appOrigin() },
			data: { email, password },
		});
		expect(login.status()).toBe(200);
	}
	await customer(page);
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await page
		.getByRole("link", { name: "Theo dõi đơn hàng", exact: true })
		.click();
	await expect(
		page.getByRole("heading", {
			name: "Đơn đang chờ ELIMAZ xác nhận",
			exact: true,
		}),
	).toBeVisible();
	const url = page.url(),
		ref = url.split("/").pop()!;
	await page.goto("/tai-khoan/don-hang");
	// Found by its address: the list shows the CRM's order code (DH…) once there is one, not the website reference.
	const orderLink = `main a[href="/don-hang/${ref}"]`;
	await expect(page.locator(orderLink).first()).toBeVisible();
	if (process.env.E2E_COMMERCE_SOURCE === "crm")
		await expect(page.locator(orderLink).first()).toHaveText(/^DH\d+$/);
	await page.request.post("/api/auth/sign-out", {
		headers: { origin: appOrigin() },
		data: {},
	});
	await page.goto(url);
	await expect(
		page.getByRole("alert").filter({ hasText: "Chưa mở được đơn hàng" }),
	).toBeVisible();
	const other = await browser.newContext({ baseURL: appOrigin() });
	try {
		const otherPage = await other.newPage();
		await customer(otherPage);
		await otherPage.goto(url);
		await expect(
			otherPage.getByRole("alert").filter({ hasText: "Chưa mở được đơn hàng" }),
		).toContainText("Chưa mở được đơn hàng");
		await otherPage.goto("/tai-khoan/don-hang");
		await expect(
			otherPage.getByRole("heading", {
				name: "Chưa có đơn hàng trong tài khoản",
			}),
		).toBeVisible();
		await expect(otherPage.locator(orderLink)).toHaveCount(0);
	} finally {
		await other.close();
	}
});
test("desktop submit sits with the sticky order summary rather than below the long form", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
	const summary = await page.locator(".checkout-summary").boundingBox(),
		button = await page
			.getByRole("button", { name: "Đặt hàng", exact: true })
			.boundingBox();
	expect(button!.y).toBeLessThan(summary!.y + summary!.height + 80);
});
// 02/11/2026: Nhanh's stock API answered 500 for a few minutes. The refusal came before any order was started, so the
// shopper goes back to the form and "Đặt hàng" works again; nothing is left waiting to be re-sent.
test("a stock check that cannot reach the warehouse leaves the form ready to order again", async ({
	page,
}) => {
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	let submitted = 0;
	await page.route("**/commerce/v1/checkouts", async (route) => {
		submitted++;
		if (submitted === 1)
			await route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({ error: { code: "STOCK_CHECK_UNAVAILABLE" } }),
			});
		else await route.continue();
	});
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page.locator(".checkout-error")).toHaveText(
		"Chưa xác nhận được tồn kho với kho hàng ELIMAZ, đơn chưa được tạo. Vui lòng bấm Đặt hàng lại sau ít giây.",
	);
	await expect(
		page.getByRole("heading", { name: "Kiểm tra đơn đang gửi" }),
	).toHaveCount(0);
	expect(
		await page.evaluate(() =>
			sessionStorage.getItem("elimaz-checkout-pending-v1"),
		),
	).toBeNull();
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	expect(submitted).toBe(2);
});
// The owner's case on 02/11: sent 2, the answer was lost, then the cart went down to 1. "Kiểm tra lại đơn" may only
// look up the earlier request; it must never order the 2 the page no longer shows.
test("after the cart changes, checking a lost request never orders the old cart", async ({
	page,
}) => {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 2 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	await page.goto("/dat-hang");
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
	const bodies: Record<string, unknown>[] = [];
	await page.route("**/commerce/v1/checkouts", async (route) => {
		bodies.push(JSON.parse(route.request().postData()!));
		// The first request never reaches the server: its outcome is unknown to the page.
		if (bodies.length === 1) await route.abort("failed");
		else await route.continue();
	});
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Kiểm tra đơn đang gửi" }),
	).toBeVisible();
	await expect(
		page.getByText("Giỏ hàng đã thay đổi sau lần gửi này"),
	).toHaveCount(0);
	// Back in the cart the shopper keeps one.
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
	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Kiểm tra đơn đang gửi" }),
	).toBeVisible();
	await expect(
		page.getByText(
			"Giỏ hàng đã thay đổi sau lần gửi này. Kiểm tra lại chỉ xem lần gửi trước đã thành đơn chưa, không đặt theo giỏ cũ.",
		),
	).toBeVisible();
	await page
		.getByRole("button", { name: "Kiểm tra lại đơn", exact: true })
		.click();
	await expect(
		page.getByText(
			"Lần gửi trước chưa tạo đơn. Giỏ hàng đã thay đổi, vui lòng chọn lại dịch vụ giao hàng rồi bấm Đặt hàng.",
		),
	).toBeVisible();
	expect(bodies[1]).toMatchObject({
		idempotencyKey: bodies[0].idempotencyKey,
		resumeOnly: true,
	});
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	expect(bodies).toHaveLength(3);
	expect(bodies[2].idempotencyKey).not.toBe(bodies[0].idempotencyKey);
	await page.getByText("Sản phẩm và chi tiết tiền", { exact: true }).click();
	// One line per item with its quantity on the photo (owner 08/11).
	await expect(page.locator(".result-detail .res-items .oi")).toHaveCount(1);
	await expect(page.locator(".result-detail .oi .th i")).toHaveText("1");
});
