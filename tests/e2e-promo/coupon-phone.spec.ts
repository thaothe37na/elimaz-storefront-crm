import { expect, type Request, test } from "@playwright/test";
import { variantId } from "../e2e/fixture-ids";
import { restoreFixtureStockOnCrm } from "../e2e/crm-staff";

restoreFixtureStockOnCrm();

// Task 213 (M5-30): the voucher box sends the buyer's phone once it is typed (a CRM birthday code is tied to a phone),
// and nothing about the phone before that. Fixture mode (promo config): the server ignores the phone, so prices and
// wording stay exactly as in promotions.spec.ts. WRITTEN, NOT RUN YET (owner 24/11: e2e at milestone close).
const cart = [{ variantId: variantId("test-shirt-pink-m"), quantity: 1 }];

for (const width of [390, 1512]) {
	test(`voucher preview carries the phone only once it is a phone (${width}px)`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		await page.evaluate(
			(lines) =>
				localStorage.setItem(
					"elimaz-cart-v1",
					JSON.stringify({ version: 1, lines }),
				),
			cart,
		);
		await page.goto("/dat-hang");
		const previews: Request[] = [];
		page.on("request", (r) => {
			if (r.url().includes("/api/engagement/promotions/preview"))
				previews.push(r);
		});
		await page.getByText("Nhập mã ưu đãi").click();
		await page.getByLabel("Mã ưu đãi").fill("elimazthu10");
		await page.getByRole("button", { name: "Áp dụng" }).click();
		await expect(page.locator(".coupon-applied")).toContainText("ELIMAZTHU10");
		expect(previews[0]?.postDataJSON()).toEqual({
			couponCode: "ELIMAZTHU10",
			lines: cart,
		});
		await page.getByRole("button", { name: "Bỏ mã", exact: true }).click();
		// A half-typed phone is not sent.
		await page.getByLabel("Số điện thoại", { exact: true }).fill("09000");
		// The box stays open after "Bỏ mã" (a click on its title would close it).
		await page.getByLabel("Mã ưu đãi").fill("elimazthu10");
		await page.getByRole("button", { name: "Áp dụng" }).click();
		await expect(page.locator(".coupon-applied")).toContainText("ELIMAZTHU10");
		expect(previews[1]?.postDataJSON().mobile).toBeUndefined();
		await page.getByRole("button", { name: "Bỏ mã", exact: true }).click();
		await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000000");
		// The box stays open after "Bỏ mã" (a click on its title would close it).
		await page.getByLabel("Mã ưu đãi").fill("elimazthu10");
		await page.getByRole("button", { name: "Áp dụng" }).click();
		await expect(page.locator(".coupon-applied")).toContainText("ELIMAZTHU10");
		expect(previews[2]?.postDataJSON()).toEqual({
			couponCode: "ELIMAZTHU10",
			lines: cart,
			mobile: "0900000000",
		});
	});
}
