import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";

async function cart(page: import("@playwright/test").Page) {
	await page.goto("/");
	await page.evaluate(() =>
		localStorage.setItem(
			"elimaz-cart-v1",
			JSON.stringify({
				version: 1,
				lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
			}),
		),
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
	await expect(
		page.getByRole("link", { name: ref, exact: true }),
	).toBeVisible();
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
			otherPage.getByRole("link", { name: ref, exact: true }),
		).toHaveCount(0);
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
