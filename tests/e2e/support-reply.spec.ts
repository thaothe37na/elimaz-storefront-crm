import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { movedToCrm, onCrm, variantId } from "./fixture-ids";

test("customer answers a staff request for more information on the case page", async ({
	page,
}) => {
	test.skip(onCrm, movedToCrm("The staff reply to an order request"));
	const api = page.request;
	const post = (path: string, data: unknown) =>
		api.post(path, { headers: { Origin: appOrigin() }, data });
	await api.get("/commerce/v1/categories");
	const data = {
		lines: [{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 }],
		recipient: {
			name: "Khách thử",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const options = await (
		await post("/commerce/v1/shipping-options", data)
	).json();
	const quote = await (
		await post("/commerce/v1/quotes", {
			...data,
			shippingOptionRef: options.data.options[0].ref,
		})
	).json();
	const order = await (
		await post("/commerce/v1/checkouts", {
			quoteId: quote.data.id,
			quoteVersion: 1,
			idempotencyKey: "e2e-reply-order-1",
		})
	).json();
	const created = await (
		await post(`/commerce/v1/orders/${order.data.orderRef}/service-requests`, {
			idempotencyKey: "e2e-reply-case-1",
			type: "QUESTION",
			reason: "OTHER",
			message: "Cho tôi hỏi về thời gian giao",
		})
	).json();
	expect(
		(
			await post("/api/admin/login", {
				email: "e2e-admin@elimaz.test",
				password: "e2e-admin-password-1",
			})
		).status(),
	).toBe(200);
	expect(
		(
			await post("/api/admin/support-case", {
				ref: created.data.ref,
				state: "NEEDS_INFO",
				message: "Bạn cần nhận hàng trước ngày nào?",
			})
		).status(),
	).toBe(200);

	await page.goto(`/yeu-cau/${created.data.ref}`);
	const talk = page.getByRole("region", { name: "Trao đổi với ELIMAZ" });
	await expect(talk).toContainText("Bạn cần nhận hàng trước ngày nào?");
	await talk.getByLabel("Thông tin bổ sung").fill("Trước thứ Sáu tuần này");
	await talk.getByRole("button", { name: "Gửi bổ sung" }).click();
	await expect(talk.getByRole("status")).toContainText("Đã nhận bổ sung");
	await expect(talk).toContainText("Trước thứ Sáu tuần này");
	await expect(talk.getByRole("button", { name: "Gửi bổ sung" })).toHaveCount(
		0,
	);
});
