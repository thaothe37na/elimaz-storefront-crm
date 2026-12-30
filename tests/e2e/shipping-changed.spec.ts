import { expect, type Page, test } from "@playwright/test";
import { variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Task 492: when the CRM no longer stands behind the carrier or fee the shopper picked (shipping_carrier_unavailable,
// shipping_fee_mismatch), the website answers the quote with 409 SHIPPING_CHANGED. Checkout then loads the services
// again once and says the price or service changed (same words and notice as an order refused for a changed price);
// a refusal that keeps coming never loops. Written for the milestone run; not run during the task (owner 24/11).
// The CRM side itself is covered by vitest against the fake CRM (src/server/crm/shipping.test.ts).
async function cart(page: Page) {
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
async function recipient(page: Page) {
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử hãng");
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
const changed = { status: 409, json: { error: { code: "SHIPPING_CHANGED" } } };

for (const width of [390, 1512]) {
	test(`SHIPPING_CHANGED on the quote reloads the services once and says so (${width}px)`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		let lists = 0;
		page.on("request", (r) => {
			if (r.url().includes("/commerce/v1/shipping-options")) lists++;
		});
		let quotes = 0;
		let release: () => void = () => undefined;
		const held = new Promise<void>((r) => {
			release = r;
		});
		await page.route("**/commerce/v1/quotes", async (route) => {
			quotes++;
			if (quotes === 1) return route.fulfill(changed);
			// Hold the second quote: the notice shows before it and stays after it (30/12/2026).
			await held;
			return route.continue();
		});
		await cart(page);
		await recipient(page);
		await expect(
			page.getByText(/Giá hoặc dịch vụ đã thay đổi/).first(),
		).toBeVisible();
		await expect.poll(() => lists).toBe(2);
		release();
		await expect(page.getByRole("radio", { checked: true })).toHaveCount(1);
		await expect(
			page.getByRole("button", { name: "Đặt hàng", exact: true }),
		).toBeEnabled();
		await expect(
			page.getByText(/Giá hoặc dịch vụ đã thay đổi/).first(),
		).toBeVisible();
		await expect(page.getByText(/Chưa thể xác nhận phí giao hàng/)).toHaveCount(
			0,
		);
	});
}

test("SHIPPING_CHANGED that keeps coming: one reload, then 'pick again', never a loop", async ({
	page,
}) => {
	let lists = 0;
	page.on("request", (r) => {
		if (r.url().includes("/commerce/v1/shipping-options")) lists++;
	});
	let quotes = 0;
	await page.route("**/commerce/v1/quotes", (route) => {
		quotes++;
		return route.fulfill(changed);
	});
	await cart(page);
	await recipient(page);
	await expect(
		page.getByText(
			/Chưa thể xác nhận phí giao hàng. Vui lòng chọn lại dịch vụ./,
		),
	).toBeVisible();
	await page.waitForTimeout(1500);
	expect(lists).toBe(2);
	expect(quotes).toBe(2);
	// No order can be sent without a confirmed price.
	let sent = 0;
	page.on("request", (r) => {
		if (r.url().includes("/commerce/v1/checkouts")) sent++;
	});
	// Forced: with one carrier (the CRM's seed) the button is already disabled here; a disabled button sends nothing too.
	await page
		.getByRole("button", { name: "Đặt hàng", exact: true })
		.click({ force: true });
	expect(sent).toBe(0);
});
