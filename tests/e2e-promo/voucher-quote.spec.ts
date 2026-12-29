import { expect, type Page, type Route, test } from "@playwright/test";
import { restoreFixtureStockOnCrm } from "../e2e/crm-staff";
import { variantId } from "../e2e/fixture-ids";

restoreFixtureStockOnCrm();

// 29/12/2026: the price is confirmed again shortly after the shopper stops typing. That request, and the one sent when a
// voucher check answers, must carry what is on the page at that moment: the voucher, the recipient and the carrier.
// Before, a voucher applied right after an edit read "Đã áp dụng" while the total had no discount.
const CODE = "ELIMAZTHU10";
type QuoteBody = {
	couponCode?: string;
	shippingOptionRef: string;
	recipient: { name: string; mobile: string };
};

async function ready(page: Page) {
	const sent: QuoteBody[] = [];
	page.on("request", (r) => {
		if (r.url().includes("/commerce/v1/quotes")) sent.push(r.postDataJSON());
	});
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
	await phone(page).fill("0900000000");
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
	await expect.poll(() => sent.length).toBeGreaterThan(0);
	await page.getByText("Nhập mã ưu đãi").click();
	await page.getByLabel("Mã ưu đãi").fill(CODE);
	await settled(page);
	return sent;
}
const phone = (page: Page) => page.getByLabel("Số điện thoại", { exact: true });
/** Past the pause after typing (0.3 s) and its answer. */
const settled = async (page: Page) => {
	await page.waitForTimeout(700);
	await page.waitForLoadState("networkidle");
};
/** 399.000 for the shirt, 30.000 to send it; the voucher takes 39.900 off. */
const total = (page: Page, amount: string) =>
	expect(
		page.getByText(`${amount} ₫`).filter({ visible: true }).first(),
	).toBeVisible();
const discountRow = (page: Page) => page.getByTestId("coupon-line");
/** Hold the voucher check until released. */
async function holdPreview(page: Page) {
	let release: () => void = () => undefined;
	const held = new Promise<void>((r) => {
		release = r;
	});
	let asked: () => void = () => undefined;
	const started = new Promise<void>((r) => {
		asked = r;
	});
	await page.route(
		"**/api/engagement/promotions/preview",
		async (route: Route) => {
			asked();
			await held;
			await route.continue();
		},
	);
	return { release: () => release(), started };
}

for (const width of [390, 1512])
	test.describe(`${width}px`, () => {
		test.use({ viewport: { width, height: 900 } });

		test("a voucher applied right after an edit stays in the price", async ({
			page,
		}) => {
			const sent = await ready(page);
			// An immediate check, so it answers inside the pause after typing.
			await page.route("**/api/engagement/promotions/preview", (r) =>
				r.fulfill({ json: { data: { coupon: { amount: 50000 } } } }),
			);
			await page.getByLabel("Họ và tên", { exact: true }).fill("Khách sửa tên");
			await page.getByRole("button", { name: "Áp dụng" }).click();
			await expect(page.locator(".coupon-applied")).toContainText(CODE);
			await settled(page);
			expect(sent.at(-1)).toMatchObject({
				couponCode: CODE,
				recipient: { name: "Khách sửa tên" },
			});
			await expect(discountRow(page)).toHaveCount(1);
			await total(page, "389.100");
		});

		test("a voucher removed right after an edit leaves the price", async ({
			page,
		}) => {
			const sent = await ready(page);
			await page.getByRole("button", { name: "Áp dụng" }).click();
			await expect(page.locator(".coupon-applied")).toContainText(CODE);
			await settled(page);
			await page.getByLabel("Họ và tên", { exact: true }).fill("Khách sửa tên");
			await page.getByRole("button", { name: "Bỏ mã", exact: true }).click();
			await settled(page);
			expect(sent.at(-1)!.couponCode).toBeUndefined();
			expect(sent.at(-1)!.recipient.name).toBe("Khách sửa tên");
			await expect(discountRow(page)).toHaveCount(0);
			await total(page, "429.000");
		});

		test("a phone corrected while the voucher is checked is the one quoted", async ({
			page,
		}) => {
			const sent = await ready(page);
			const preview = await holdPreview(page);
			await page.getByRole("button", { name: "Áp dụng" }).click();
			await preview.started;
			await phone(page).fill("0911111111");
			await expect.poll(() => sent.at(-1)!.recipient.mobile).toBe("0911111111");
			preview.release();
			await expect(page.locator(".coupon-applied")).toContainText(CODE);
			await settled(page);
			expect(sent.at(-1)).toMatchObject({
				couponCode: CODE,
				recipient: { mobile: "0911111111" },
			});
		});

		test("a carrier chosen while the voucher is checked stays chosen", async ({
			page,
		}) => {
			const sent = await ready(page);
			const first = sent.at(-1)!.shippingOptionRef;
			const preview = await holdPreview(page);
			await page.getByRole("button", { name: "Áp dụng" }).click();
			await preview.started;
			await page
				.locator('input[type="radio"][name="shipping"]:not(:checked)')
				.first()
				.check({ force: true });
			await expect.poll(() => sent.at(-1)!.shippingOptionRef).not.toBe(first);
			const chosen = sent.at(-1)!.shippingOptionRef;
			preview.release();
			await expect(page.locator(".coupon-applied")).toContainText(CODE);
			await settled(page);
			expect(sent.at(-1)).toMatchObject({
				couponCode: CODE,
				shippingOptionRef: chosen,
			});
		});
	});
