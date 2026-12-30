import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { restoreFixtureStockOnCrm } from "./crm-staff";
import { variantId } from "./fixture-ids";

restoreFixtureStockOnCrm();

// Owner 30/12/2026 (mockup "đơn bị từ chối"): the CRM may refuse an order after the shopper left the checkout. The
// result page then says there is no order and why; it used to say "Không cần đặt lại đơn" for ever.
const INTENT = "INTENT-0b1e0000-0000-4000-8000-000000000001";
const PENDING = "elimaz-checkout-pending-v1";
const REFUSED: [code: string, status: number, why: string][] = [
	["INSUFFICIENT_AVAILABLE", 409, "Một sản phẩm không còn đủ số lượng"],
	["VARIANT_UNAVAILABLE", 409, "Một sản phẩm đã ngừng bán"],
	["REQUOTE_REQUIRED", 409, "Giá, mã giảm giá hoặc phí giao hàng đã thay đổi"],
	["COUPON_USED_UP", 409, "Giá, mã giảm giá hoặc phí giao hàng đã thay đổi"],
	["ORDER_NOT_CREATED", 503, "Kho hàng ELIMAZ chưa nhận đơn này"],
];
const answer = (page: Page, code: string, status: number) =>
	page.route("**/commerce/v1/checkouts/**", (route) =>
		route.fulfill({ status, json: { error: { code } } }),
	);
const noSideScroll = async (page: Page) =>
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
/** A request this browser sent and still waits for. */
const keepPending = (page: Page) =>
	page.addInitScript((key) => {
		if (!sessionStorage.getItem("seeded"))
			sessionStorage.setItem(
				key,
				JSON.stringify({
					quoteId: "0b1e0000-0000-4000-8000-000000000002",
					quoteVersion: 1,
					idempotencyKey: "0b1e0000-0000-4000-8000-000000000003",
				}),
			);
		sessionStorage.setItem("seeded", "1");
	}, PENDING);
const pending = (page: Page) =>
	page.evaluate((key) => sessionStorage.getItem(key), PENDING);

for (const width of [360, 390, 1512])
	test(`an order the CRM refused reads «Đơn chưa được đặt» with the reason and the way back (${width}px)`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await keepPending(page);
		for (const [code, status, why] of REFUSED) {
			await page.unrouteAll();
			await answer(page, code, status);
			await page.goto("/ket-qua-dat-hang?intent=" + INTENT);
			const main = page.locator("main");
			await expect(
				main.getByRole("heading", { name: "Đơn chưa được đặt", level: 1 }),
			).toBeVisible();
			await expect(main.getByRole("alert")).toContainText(why);
			await expect(main).not.toContainText(/không cần đặt/i);
			await expect(
				main.getByRole("link", { name: "Xem giỏ hàng và đặt lại" }),
			).toHaveAttribute("href", "/gio-hang");
			await expect(
				main.getByRole("link", { name: "Liên hệ ELIMAZ" }),
			).toHaveAttribute("href", "/thong-tin/lien-he");
			// Nothing was ordered: the checkout is free for a new order.
			await expect.poll(() => pending(page)).toBeNull();
			await noSideScroll(page);
		}
	});

test("the refused order's items are still in the cart, as the page says", async ({
	page,
}) => {
	const id = variantId("test-skirt-navy-xl");
	await page.goto("/");
	await page.evaluate(
		(variantId) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({ version: 1, lines: [{ variantId, quantity: 1 }] }),
			),
		id,
	);
	await answer(page, "INSUFFICIENT_AVAILABLE", 409);
	await page.goto("/ket-qua-dat-hang?intent=" + INTENT);
	await expect(page.getByText("Sản phẩm vẫn ở trong giỏ hàng.")).toBeVisible();
	await page.getByRole("link", { name: "Xem giỏ hàng và đặt lại" }).click();
	await expect(page).toHaveURL(/gio-hang/);
	await expect(page.getByRole("link", { name: /^Đặt hàng/ })).toBeVisible();
	expect(
		await page.evaluate(
			() => JSON.parse(localStorage.getItem("elimaz-cart-v1") ?? "{}").lines,
		),
	).toEqual([{ variantId: id, quantity: 1 }]);
});

test("an answer that does not settle the order never reads as refused and keeps the request", async ({
	page,
}) => {
	await keepPending(page);
	// ORDER_UNCONFIRMED: the website stopped asking, the CRM may still have the order.
	for (const code of ["ORDER_UNCONFIRMED", "CRM_UNAVAILABLE"]) {
		await page.unrouteAll();
		await answer(page, code, 503);
		await page.goto("/ket-qua-dat-hang?intent=" + INTENT);
		await expect(
			page.getByRole("heading", {
				name: "Chưa xác định đơn đã được tiếp nhận",
			}),
		).toBeVisible();
		await expect(page.getByText("Đơn chưa được đặt")).toHaveCount(0);
		expect(await pending(page)).not.toBeNull();
	}
});

async function placeOrder(page: Page) {
	const headers = { origin: appOrigin() };
	const post = async (path: string, data: unknown) =>
		(
			await (
				await page.request.post("/commerce/v1/" + path, { headers, data })
			).json()
		).data;
	await page.request.get("/commerce/v1/catalog");
	const data = {
		lines: [{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 }],
		recipient: {
			name: "Khách thử tiền hàng",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const shipping = await post("shipping-options", data);
	const quote = await post("quotes", {
		...data,
		shippingOptionRef: shipping.options[0].ref,
	});
	return (await post("checkouts", {
		quoteId: quote.id,
		quoteVersion: 1,
		idempotencyKey: crypto.randomUUID(),
	})) as { orderRef: string; intentRef: string };
}
const vnd = (text: string) => Number(text.replace(/\D/g, ""));
/** The order as the page reads it: its status, and `off` taken off the goods by a voucher. */
async function orderWith(
	page: Page,
	ref: string,
	{ status, off }: { status?: string; off: number },
) {
	await page.route(`**/commerce/v1/orders/${ref}`, async (route) => {
		const body = await (await route.fetch()).json();
		const o = body.data;
		await route.fulfill({
			json: {
				...body,
				data: {
					...o,
					...(status ? { status } : {}),
					merchandiseTotal: o.merchandiseTotal - off,
					payableTotal: o.payableTotal - off,
				},
			},
		});
	});
}

for (const width of [360, 390, 1512])
	for (const off of [50_000, 0])
		test(`order money adds up, ${off ? "with a voucher" : "no discount row without one"} (${width}px)`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			const { orderRef, intentRef } = await placeOrder(page);
			await orderWith(page, orderRef, { status: "Delivered", off });
			const check = async (box: ReturnType<Page["locator"]>) => {
				const row = (label: string) =>
					box
						.locator(".lp")
						.filter({ has: page.getByText(label, { exact: true }) })
						.locator("span")
						.last();
				const amount = async (label: string) =>
					vnd(await row(label).innerText());
				await expect(row("Tiền hàng")).toBeVisible();
				const line = vnd(await box.locator(".oi .money").innerText());
				expect(await amount("Tiền hàng")).toBe(line);
				if (off) expect(await amount("Giảm giá")).toBe(off);
				else await expect(box.getByText("Giảm giá")).toHaveCount(0);
				const fee = await amount(
					(await box.getByText("Phí giao hàng", { exact: true }).count())
						? "Phí giao hàng"
						: "Phí giao",
				);
				expect(await amount("Tổng đơn hàng")).toBe(line - off + fee);
				await noSideScroll(page);
			};
			await page.goto("/don-hang/" + orderRef);
			await check(page.locator(".order-summary"));
			await page.goto("/ket-qua-dat-hang?intent=" + intentRef);
			await page.locator(".result-money summary").click();
			await check(page.locator(".result-money"));
			if (await page.locator(".res-sum").isVisible())
				await check(page.locator(".res-sum"));
		});

test("a delivered order is paid; any other order is still unpaid", async ({
	page,
}) => {
	const { orderRef } = await placeOrder(page);
	const payment = page
		.locator(".order-summary .lp")
		.filter({ hasText: "Thanh toán" });
	for (const [status, text] of [
		["Delivered", "Đã thanh toán khi nhận hàng"],
		["InTransit", "Chưa thu tiền"],
		["DeliveryIssue", "Chưa thu tiền"],
	]) {
		await page.unrouteAll();
		await orderWith(page, orderRef, { status, off: 0 });
		await page.goto("/don-hang/" + orderRef);
		await expect(payment).toContainText(text);
	}
});
