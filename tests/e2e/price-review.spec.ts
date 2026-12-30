import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { onCrm, variantId, variantIds } from "./fixture-ids";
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
for (const width of [390, 1440])
	test(`updated quote price requires explicit review at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		// This response models a previously displayed catalog price. Quote/order stay real fixture server responses.
		await page.route("**/commerce/v1/cart-products?*", async (route) => {
			const response = await route.fetch(),
				body = await response.json();
			for (const p of body.data.items)
				for (const v of p.variants)
					if (v.id === variantId("test-skirt-navy-xl")) v.unitPrice = 479000;
			await route.fulfill({ response, json: body });
		});
		await cart(page);
		await recipient(page);
		let creates = 0;
		page.on("request", (r) => {
			if (
				r.method() === "POST" &&
				new URL(r.url()).pathname === "/commerce/v1/checkouts"
			)
				creates++;
		});
		await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
		const review = page.getByRole("region", { name: "Kiểm tra giá cập nhật" });
		await expect(review).toBeVisible();
		await expect(review).toContainText("479.000");
		await expect(review).toContainText("499.000");
		await expect(
			page.getByRole("button", { name: "Đặt hàng", exact: true }),
		).toBeDisabled();
		await page
			.locator("#checkout-form")
			.evaluate((form: HTMLFormElement) => form.requestSubmit());
		expect(creates).toBe(0);
		// Switching carriers cannot silently turn the new price into the accepted baseline.
		await page.getByRole("radio", { name: /Hãng giao hàng B/ }).check();
		await expect(review).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Đặt hàng", exact: true }),
		).toBeDisabled();
		await expect(
			review.getByRole("button", { name: "Đồng ý giá cập nhật", exact: true }),
		).toBeEnabled();
		await review.screenshot({
			path: `docs/release/screenshots/price-review-${width}.png`,
		});
		const report = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
			.analyze();
		expect(
			report.violations.filter(
				(v) => v.impact === "critical" || v.impact === "serious",
			),
		).toEqual([]);
		await review
			.getByRole("button", { name: "Đồng ý giá cập nhật", exact: true })
			.click();
		await expect(
			page.getByRole("button", { name: "Đặt hàng", exact: true }),
		).toBeEnabled();
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		await expect(
			page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
		).toBeVisible();
		expect(creates).toBe(1);
		const href = await page
			.getByRole("link", { name: "Theo dõi đơn hàng", exact: true })
			.getAttribute("href");
		const order = await (
			await page.request.get(
				href!.replace("/don-hang/", "/commerce/v1/orders/"),
			)
		).json();
		expect(order.data.lines[0].unitPrice).toBe(499000);
		// The skirt 499.000 + carrier B: 45.000 in the fixture; on the CRM the test carrier quotes one fee (30.000) for
		// both accounts (fakecarrier FAKECARRIER_QUOTE_FEE).
		expect(order.data.payableTotal).toBe(499000 + (onCrm ? 30000 : 45000));
	});
test("a definitive re-quote rejection preserves recipient and says so until a service is picked", async ({
	page,
}) => {
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
	await page.route("**/commerce/v1/checkouts", (route) =>
		route.fulfill({
			status: 409,
			contentType: "application/json",
			body: JSON.stringify({ error: { code: "REQUOTE_REQUIRED" } }),
		}),
	);
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page.locator(".checkout-source-notice")).toContainText(
		"đã thay đổi",
	);
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeDisabled();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveValue(
		"Khách thử checkout",
	);
	await page.unroute("**/commerce/v1/checkouts");
	// The page picks a service and confirms the new price by itself: the message stays (30/12/2026: it was wiped here,
	// before anyone could read it) until the shopper picks a service.
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
	await expect(page.locator(".checkout-source-notice")).toBeVisible();
	await page.getByRole("radio", { name: /Hãng giao hàng B/ }).check();
	await expect(page.locator(".checkout-source-notice")).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
});
test("an inaccessible pending request keeps the same key instead of opening a fresh order", async ({
	page,
}) => {
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.getByRole("button", { name: "Đặt hàng", exact: true }),
	).toBeEnabled();
	const calls: unknown[] = [];
	await page.route("**/commerce/v1/checkouts", (route) => {
		calls.push(route.request().postDataJSON());
		return route.fulfill({
			status: 404,
			contentType: "application/json",
			body: JSON.stringify({ error: { code: "NOT_FOUND" } }),
		});
	});
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Kiểm tra đơn đang gửi" }),
	).toBeVisible();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveCount(0);
	await page
		.getByRole("button", { name: "Kiểm tra lại đơn", exact: true })
		.click();
	await expect.poll(() => calls.length).toBe(2);
	expect(calls[1]).toEqual(calls[0]);
	expect(
		await page.evaluate(() =>
			sessionStorage.getItem("elimaz-checkout-pending-v1"),
		),
	).not.toBeNull();
});
test("a cart line without a price yet (0 ₫ in Nhanh) waits under Chưa mở bán and cannot be ordered", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.route("**/commerce/v1/cart-products?*", async (route) => {
		const response = await route.fetch(),
			body = await response.json();
		for (const p of body.data.items)
			for (const v of p.variants)
				if (v.id === variantId("test-skirt-navy-xl")) v.unitPrice = 0;
		await route.fulfill({ response, json: body });
	});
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
	await page.goto("/gio-hang");
	await expect(page.getByText("Chưa mở bán (1)")).toBeVisible();
	await expect(page.locator(".cart-alert")).toContainText("Chưa mở bán.");
	await expect(page.getByRole("link", { name: /^Đặt hàng/ })).toHaveCount(0);
});
