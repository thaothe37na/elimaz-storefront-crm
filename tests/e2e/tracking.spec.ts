import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { variantId } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Packet 07: public tracking states from the Nhanh projection (spec 08/K07), rendered from the order contract.
const base = {
	publicRef: "ELIMAZ-test-tracking",
	paymentMethod: "cod",
	paymentStatus: "unpaid",
	lines: [
		{
			variantId: variantId("test-skirt-navy-xl"),
			quantity: 1,
			unitPrice: 499000,
			lineTotal: 499000,
		},
	],
	shippingFee: { state: "QUOTED", amount: 30000 },
	merchandiseTotal: 499000,
	payableTotal: 529000,
	createdAt: "2026-10-19T02:15:00.000Z",
	source: "nhanh",
};
async function show(
	page: import("@playwright/test").Page,
	order: Record<string, unknown>,
	eligible = false,
) {
	await page.route("**/commerce/v1/orders/ELIMAZ-test-tracking", (r) =>
		r.fulfill({
			json: {
				data: { ...base, ...order },
				meta: { source: "nhanh", environment: "staging", requestId: "t" },
			},
		}),
	);
	await page.route(
		"**/commerce/v1/orders/ELIMAZ-test-tracking/exchange-eligibility",
		(r) =>
			r.fulfill({
				json: {
					data: {
						eligible,
						windowDays: 7,
						lines: [
							{
								variantId: variantId("test-skirt-navy-xl"),
								purchased: 1,
								requested: 0,
								remaining: 1,
							},
						],
						...(eligible ? {} : { reason: "NOT_DELIVERED" }),
					},
					meta: { source: "nhanh", environment: "staging", requestId: "t" },
				},
			}),
	);
	await page.goto("/don-hang/ELIMAZ-test-tracking");
}

test("in transit shows carrier code, tracking link and only verified steps", async ({
	page,
}) => {
	await show(page, {
		status: "InTransit",
		shipmentStatus: "WITH_CARRIER",
		carrier: { name: "Best Express", code: "BEST123" },
		trackingUrl: "https://nhanh.vn/t/9001",
		statusUpdatedAt: "2026-10-19T08:00:00.000Z",
	});
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "Đơn hàng đang trên đường đến bạn",
		}),
	).toBeVisible();
	await expect(page.getByTestId("order-carrier")).toContainText("BEST123");
	await expect(
		page.getByRole("link", { name: "Xem hành trình vận chuyển" }),
	).toHaveAttribute("href", "https://nhanh.vn/t/9001");
	const steps = page
		.getByRole("region", { name: "Tiến độ đơn hàng" })
		.getByRole("listitem");
	await expect(steps).toHaveCount(4);
	await expect(steps.nth(3)).toContainText("Chưa có cập nhật");
	await expect(steps.nth(3)).toHaveAttribute("data-done", "false");
	await expect(page.getByRole("link", { name: "Gửi yêu cầu hủy" })).toHaveCount(
		0,
	);
	expect(
		(await new AxeBuilder({ page }).analyze()).violations.filter((v) =>
			["critical", "serious"].includes(v.impact ?? ""),
		),
	).toEqual([]);
});

test("delivered offers the exchange entry; issue and cancelled use their own copy", async ({
	page,
}) => {
	await show(
		page,
		{
			status: "Delivered",
			shipmentStatus: "DELIVERED",
			deliveredAt: "2026-10-20T03:00:00.000Z",
		},
		true,
	);
	await expect(
		page.getByRole("heading", { level: 1, name: "Đơn hàng đã giao" }),
	).toBeVisible();
	await expect(page.getByTestId("exchange-entry")).toBeVisible();
	await page.unrouteAll();
	await show(page, { status: "DeliveryIssue", shipmentStatus: "WITH_CARRIER" });
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "Đơn hàng cần hỗ trợ giao lại",
		}),
	).toBeVisible();
	await page.unrouteAll();
	await show(page, { status: "Cancelled", shipmentStatus: "NOT_SENT" });
	await expect(
		page.getByRole("heading", { level: 1, name: "Đơn hàng đã hủy" }),
	).toBeVisible();
	await expect(
		page.getByRole("region", { name: "Tiến độ đơn hàng" }),
	).toHaveCount(0);
});

// 01/01/2027: the CRM says "returned" only when the carrier brought an undelivered parcel back; an order whose goods
// the shopper sent back stays "delivered" there. Orders of the old POS said it for both, so they keep neutral words.
for (const width of [375, 1512])
	test(`a parcel the carrier brought back is not called a handled request, at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		const title = (name: string) =>
			page.getByRole("heading", { level: 1, name, exact: true });
		await show(page, {
			status: "ReturnReview",
			shipmentStatus: "RETURNING",
			source: "crm",
		});
		const status = page.locator(".order-detail .status");
		await expect(
			title("Đơn giao không thành, hàng đã về shop"),
		).toBeVisible();
		await expect(status.locator(".order-status-badge")).toHaveText("Đã hoàn");
		await expect(status).toContainText(
			"Đơn vị vận chuyển đã hoàn hàng về ELIMAZ. Nếu vẫn muốn nhận hàng hoặc cần hỗ trợ, vui lòng chọn “Liên hệ về đơn”.",
		);
		await expect(status).not.toContainText(/yêu cầu/i);
		await expect(
			page.getByRole("link", { name: "Liên hệ về đơn" }),
		).toBeVisible();
		expect(
			await page.evaluate(
				() =>
					document.documentElement.scrollWidth -
					document.documentElement.clientWidth,
			),
		).toBeLessThanOrEqual(0);
		await page.unrouteAll();
		// Goods the shopper sent back: the CRM keeps the order delivered.
		await show(page, {
			status: "Delivered",
			shipmentStatus: "DELIVERED",
			deliveredAt: "2026-12-20T03:00:00.000Z",
			source: "crm",
		});
		await expect(title("Đơn hàng đã giao")).toBeVisible();
		await page.unrouteAll();
		await show(page, { status: "ReturnReview", shipmentStatus: "RETURNING" });
		await expect(title("Yêu cầu đã được xử lý")).toBeVisible();
	});

// Owner 24/12/2026 (mockup "đơn đã bị shop xóa", option A): short words, no items, no money, no recipient; help is on
// Zalo because the CRM takes no request for a deleted order.
for (const width of [360, 390, 1512])
	test(`an order the shop deleted: no longer valid, nothing of the order shown, at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await show(page, {
			status: "Deleted",
			shipmentStatus: "NOT_SENT",
			code: "DH48213077",
			recipient: {
				name: "Nguyễn Thị Minh Khai",
				mobile: "0912345678",
				address: "12 Trần Duy Hưng",
				cityId: 1,
				wardId: 1,
				locationVersion: "v2",
			},
		});
		const detail = page.locator(".order-detail");
		await expect(
			detail.getByRole("heading", {
				level: 1,
				name: "Đơn hàng không còn hiệu lực",
			}),
		).toBeVisible();
		await expect(detail).toContainText(
			"Đơn DH48213077 đã được ELIMAZ gỡ khỏi hệ thống và sẽ không được giao. Nếu cần hỗ trợ, vui lòng nhắn Zalo ELIMAZ.",
		);
		await expect(detail).not.toContainText("₫");
		for (const text of [
			"Tóm tắt đơn hàng",
			"Thông tin người nhận",
			"Minh Khai",
			"Tiến độ đơn hàng",
			"Gửi yêu cầu hủy",
			"Liên hệ về đơn",
		])
			await expect(detail.getByText(text)).toHaveCount(0);
		await expect(
			detail.getByRole("link", { name: "Nhắn Zalo ELIMAZ" }),
		).toHaveAttribute("href", /^https:\/\/zalo\.me\//);
		await expect(
			detail.getByRole("link", { name: "Tiếp tục mua sắm" }),
		).toHaveAttribute("href", "/san-pham");
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});

test("preparing still allows a cancel request; unknown source status is shown as under review", async ({
	page,
}) => {
	await show(page, { status: "Preparing", shipmentStatus: "NOT_SENT" });
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "ELIMAZ đang chuẩn bị đơn hàng",
		}),
	).toBeVisible();
	await expect(
		page.getByRole("link", { name: "Gửi yêu cầu hủy" }),
	).toBeVisible();
	await page.unrouteAll();
	await show(page, { status: "ProcessingReview", shipmentStatus: "NOT_SENT" });
	await expect(
		page.getByRole("heading", { level: 1, name: "Đơn đang được đối chiếu" }),
	).toBeVisible();
});
