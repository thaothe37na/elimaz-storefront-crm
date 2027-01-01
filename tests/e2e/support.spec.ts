import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { appOrigin } from "./app-origin";
import { onCrm, variantId } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

async function order(page: import("@playwright/test").Page) {
	const origin = appOrigin();
	await page.request.get("/commerce/v1/catalog");
	const data = {
		lines: [{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 }],
		recipient: {
			name: "Khách thử hồ sơ",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const post = async (path: string, body: unknown) =>
		(
			await page.request.post("/commerce/v1/" + path, {
				headers: { origin },
				data: body,
			})
		).json();
	const shipping = await post("shipping-options", data),
		q = await post("quotes", {
			...data,
			shippingOptionRef: shipping.data.options[0].ref,
		}),
		result = await post("checkouts", {
			quoteId: q.data.id,
			quoteVersion: 1,
			idempotencyKey: crypto.randomUUID(),
		});
	return result.data.orderRef as string;
}
test("order lookup needs the order code plus the phone it was placed with, on any device", async ({
	page,
	browser,
}) => {
	const ref = await order(page);
	await page.goto("/tra-cuu");
	await page.waitForFunction(
		() => (window as { __elimazReady?: boolean }).__elimazReady,
	);
	await page.getByLabel("Mã đơn hàng", { exact: true }).fill(ref);
	await page.getByLabel("Số điện thoại đặt hàng").fill("0900000000");
	await page.getByRole("button", { name: "Xem đơn hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", {
			name: "Đơn đang chờ ELIMAZ xác nhận",
			exact: true,
		}),
	).toBeVisible();
	const other = await browser.newContext({ baseURL: appOrigin() });
	try {
		const tab = await other.newPage();
		await tab.goto("/tra-cuu");
		await tab.waitForFunction(
			() => (window as { __elimazReady?: boolean }).__elimazReady,
		);
		await tab.getByLabel("Mã đơn hàng", { exact: true }).fill(ref);
		await tab.getByLabel("Số điện thoại đặt hàng").fill("0911111111");
		await tab
			.getByRole("button", { name: "Xem đơn hàng", exact: true })
			.click();
		await expect(
			// The [role=alert] attribute, not the computed role: WebKit reports this <p> differently.
			tab.locator('[role="alert"]', { hasText: "Không tìm thấy đơn" }),
		).toBeVisible();
		await expect(tab.getByText("0900000000")).toHaveCount(0);
		// The phone the order was placed with opens it on this other device.
		await tab.getByLabel("Số điện thoại đặt hàng").fill("090 000 0000");
		await tab
			.getByRole("button", { name: "Xem đơn hàng", exact: true })
			.click();
		await expect(
			tab.getByRole("heading", {
				name: "Đơn đang chờ ELIMAZ xác nhận",
				exact: true,
			}),
		).toBeVisible();
	} finally {
		await other.close();
	}
});
test("a refused human check says so instead of 'order not found'", async ({
	page,
}) => {
	await page.route("**/commerce/v1/order-lookups", (route) =>
		route.fulfill({
			status: 403,
			contentType: "application/json",
			body: JSON.stringify({ error: { code: "HUMAN_CHECK_FAILED" } }),
		}),
	);
	await page.goto("/tra-cuu");
	await page.waitForFunction(
		() => (window as { __elimazReady?: boolean }).__elimazReady,
	);
	await page.getByLabel("Mã đơn hàng", { exact: true }).fill("ELIMAZ-test");
	await page.getByLabel("Số điện thoại đặt hàng").fill("0900000000");
	await page.getByRole("button", { name: "Xem đơn hàng", exact: true }).click();
	await expect(
		page.locator('[role="alert"]', {
			hasText: "Chưa xác minh được bạn là người thật",
		}),
	).toBeVisible();
	await expect(page.getByText("Không tìm thấy đơn")).toHaveCount(0);
});
test("the cancel form says and keeps its 400 characters; a question keeps 1000", async ({
	page,
}) => {
	const ref = await order(page);
	const box = page.getByLabel("Mô tả thêm", { exact: true });
	for (const width of [375, 1512]) {
		await page.setViewportSize({ width, height: 812 });
		await page.goto("/don-hang/" + ref + "/ho-tro?loai=huy");
		await expect(box).toHaveAttribute("maxlength", "400");
		await expect(box).toHaveAccessibleDescription("Tối đa 400 ký tự.");
		await expect(page.getByText("Tối đa 400 ký tự.")).toBeVisible();
	}
	await page.goto("/don-hang/" + ref + "/ho-tro");
	await expect(box).toHaveAttribute("maxlength", "1000");
	await expect(page.getByText("Tối đa 400 ký tự.")).toHaveCount(0);
});
test("customer sends cancel request with a private image; receipt is not cancellation", async ({
	page,
}) => {
	const ref = await order(page);
	await page.goto("/don-hang/" + ref);
	await page
		.getByRole("link", { name: "Gửi yêu cầu hủy", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Yêu cầu hủy đơn", exact: true }),
	).toBeVisible();
	await page
		.getByLabel("Lý do", { exact: true })
		.selectOption("Thay đổi nhu cầu");
	await page
		.getByLabel("Mô tả thêm", { exact: true })
		.fill("Tôi muốn nhờ kiểm tra trước khi hủy đơn.");
	const png = await sharp({
		create: { width: 12, height: 12, channels: 3, background: "#d9c7c1" },
	})
		.png()
		.toBuffer();
	await page.getByLabel("Ảnh đính kèm", { exact: true }).setInputFiles({
		name: "test-only.png",
		mimeType: "image/png",
		buffer: png,
	});
	await expect(page.getByRole("img", { name: "Ảnh đính kèm 1" })).toBeVisible();
	await page.getByRole("button", { name: "Gửi yêu cầu", exact: true }).click();
	await expect(page).toHaveURL(/yeu-cau/);
	if (onCrm) {
		// The CRM (contract webCancelOrder, QĐ18): an order not yet handed to a carrier is cancelled at once, so the case
		// is done and the order is cancelled; a staff request is opened only once a shipment exists.
		await expect(
			page.getByText("ELIMAZ đã hoàn tất xử lý hồ sơ này."),
		).toBeVisible();
		await expect
			.poll(
				async () =>
					(await (await page.request.get("/commerce/v1/orders/" + ref)).json())
						.data.status,
			)
			.toBe("Cancelled");
		return;
	}
	await expect(
		page.getByRole("heading", { name: "Đã tiếp nhận yêu cầu" }),
	).toBeVisible();
	await expect(
		page.getByText("chưa đồng nghĩa đơn đã được hủy", { exact: false }),
	).toBeVisible();
	expect(
		(await (await page.request.get("/commerce/v1/orders/" + ref)).json()).data
			.status,
	).toBe("AwaitingConfirmation");
	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Đã tiếp nhận yêu cầu" }),
	).toBeVisible();
});
test("unknown support response recovers the received case with the original key", async ({
	page,
}) => {
	const ref = await order(page);
	await page.goto("/don-hang/" + ref + "/ho-tro");
	await page.getByLabel("Lý do", { exact: true }).selectOption("Lý do khác");
	await page
		.getByLabel("Mô tả thêm", { exact: true })
		.fill("Cần kiểm tra thêm thông tin đơn hàng.");
	await page.route("**/orders/*/service-requests", async (route) => {
		if (route.request().method() === "POST") {
			await route.fetch();
			await route.abort("failed");
		} else await route.continue();
	});
	await page.getByRole("button", { name: "Gửi yêu cầu", exact: true }).click();
	await page
		.getByRole("button", { name: "Kiểm tra yêu cầu đã gửi", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: "Đã tiếp nhận yêu cầu" }),
	).toBeVisible();
	const result = await (
		await page.request.get("/commerce/v1/orders/" + ref + "/service-requests")
	).json();
	expect(result.data).toHaveLength(1);
});
test("support form remains inside mobile/desktop columns and has no serious accessibility violations", async ({
	page,
}) => {
	const ref = await order(page);
	for (const width of [320, 390, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/don-hang/" + ref + "/ho-tro");
		await expect(page.getByLabel("Mô tả thêm", { exact: true })).toBeVisible();
		if (width === 390)
			await page.screenshot({
				path: "docs/release/screenshots/support-form-390.png",
				fullPage: true,
			});
		expect(
			await page
				.locator(
					".support-form-shell input,.support-form-shell textarea,.support-types",
				)
				.evaluateAll((elements) =>
					elements.every((element) => {
						const r = element.getBoundingClientRect();
						return !r.width || (r.left >= 0 && r.right <= innerWidth);
					}),
				),
		).toBe(true);
	}
	await page.screenshot({
		path: "docs/release/screenshots/support-form-1440.png",
	});
	const { default: AxeBuilder } = await import("@axe-core/playwright");
	const result = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
		.analyze();
	expect(
		result.violations.filter(
			(v) => v.impact === "critical" || v.impact === "serious",
		),
	).toEqual([]);
});
test("floating support controls do not cover the mobile support form submit", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const ref = await order(page);
	await page.goto("/don-hang/" + ref + "/ho-tro");
	await expect(
		page.getByRole("button", { name: "Gửi yêu cầu", exact: true }),
	).toBeVisible();
	await expect(
		page.getByRole("complementary", { name: "Liên hệ ELIMAZ", exact: true }),
	).toHaveCount(0);
});
