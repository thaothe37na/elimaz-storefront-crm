import { expect, type Page, test } from "@playwright/test";
import { variantId } from "../e2e/fixture-ids";
import { restoreFixtureStockOnCrm } from "../e2e/crm-staff";

restoreFixtureStockOnCrm();

// 30/12/2026: an order refused at "Đặt hàng" says why and can be sent again. Before, the new quote wiped the message at
// once (a spent voucher: the shopper pressed the button for ever without a word).
const CODE = "ELIMAZTHU10";

async function ready(page: Page, coupon: boolean) {
	await page.goto("/");
	await page.evaluate(
		(id) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: id, quantity: 1 }],
				}),
			),
		variantId("test-shirt-pink-m"),
	);
	await page.goto("/dat-hang");
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử mã");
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
	if (coupon) {
		await page.getByText("Nhập mã ưu đãi").click();
		await page.getByLabel("Mã ưu đãi").fill(CODE);
		await page.getByRole("button", { name: "Áp dụng" }).click();
		await expect(page.locator(".coupon-applied")).toContainText(CODE);
	}
	await page.getByRole("radio", { name: /Hãng giao hàng B/ }).check();
	await expect(button(page)).toBeEnabled();
}
const button = (page: Page) =>
	page.getByRole("button", { name: "Đặt hàng", exact: true });

/** The first order is refused with `code`; the next ones go through. */
async function refuseFirst(page: Page, code: string) {
	let n = 0;
	await page.route("**/commerce/v1/checkouts", (route) =>
		n++
			? route.continue()
			: route.fulfill({ status: 409, json: { error: { code } } }),
	);
}

for (const width of [390, 1512])
	test.describe(`${width}px`, () => {
		test.use({ viewport: { width, height: 900 } });

		test("voucher refused when ordering: taken off, the reason stays on screen, the next click orders", async ({
			page,
		}) => {
			await ready(page, true);
			await refuseFirst(page, "COUPON_USED_UP");
			const quotes: { couponCode?: string }[] = [];
			page.on("request", (r) => {
				if (r.url().endsWith("/commerce/v1/quotes"))
					quotes.push(r.postDataJSON());
			});
			await button(page).click();
			const notice = page.locator(".checkout-source-notice");
			await expect(notice).toHaveText("Mã ưu đãi đã hết lượt sử dụng.");
			await expect(button(page)).toBeEnabled();
			await expect(notice).toBeInViewport();
			await expect(page.locator(".coupon-applied")).toHaveCount(0);
			await expect(page.getByTestId("coupon-line")).toHaveCount(0);
			expect(quotes.at(-1)?.couponCode).toBeUndefined();
			// The carrier the shopper chose is kept.
			await expect(
				page.getByRole("radio", { name: /Hãng giao hàng B/ }),
			).toBeChecked();
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
			await button(page).click();
			await expect(page).toHaveURL(/ket-qua-dat-hang/);
		});

		test("price or service changed: the message is still there after the new price, the next click orders", async ({
			page,
		}) => {
			await ready(page, false);
			await refuseFirst(page, "REQUOTE_REQUIRED");
			await button(page).click();
			const notice = page.locator(".checkout-source-notice");
			await expect(notice).toContainText("Giá hoặc dịch vụ đã thay đổi.");
			await expect(button(page)).toBeEnabled();
			await page.waitForTimeout(500);
			await expect(notice).toBeVisible();
			await expect(notice).toBeInViewport();
			await button(page).click();
			await expect(page).toHaveURL(/ket-qua-dat-hang/);
		});
	});
