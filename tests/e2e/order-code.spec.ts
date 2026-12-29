import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { restoreFixtureStockOnCrm } from "./crm-staff";
import { variantId } from "./fixture-ids";

restoreFixtureStockOnCrm();

// Seen on the test site 29/12/2026: the request pages showed the website's own long reference (ELIMAZ-…) instead of the
// order code of the CRM (DH…). Every order page shows the code, and the reference only while the order has no code.
const CODE = "DH61189687";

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
			name: "Khách thử mã đơn",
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
	const result = await post("checkouts", {
		quoteId: quote.id,
		quoteVersion: 1,
		idempotencyKey: crypto.randomUUID(),
	});
	return result as { orderRef: string; intentRef: string };
}
/** The order as the page reads it, with or without the CRM's code. */
const withCode = (page: Page, ref: string, code: string | null) =>
	page.route(`**/commerce/v1/orders/${ref}`, async (route) => {
		const body = await (await route.fetch()).json();
		const { code: _, ...order } = body.data;
		await route.fulfill({
			json: { ...body, data: code ? { ...order, code } : order },
		});
	});

for (const width of [390, 1512])
	for (const code of [CODE, null])
		test(`order pages show ${code ?? "the website reference while there is no code"} (${width}px)`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			const { orderRef, intentRef } = await placeOrder(page);
			const shown = code ?? orderRef;
			await withCode(page, orderRef, code);

			// The result page, and the feedback form it links to.
			await page.goto("/ket-qua-dat-hang?intent=" + intentRef);
			const feedback = page.locator(".res-fbk a");
			await expect(feedback).toHaveAttribute(
				"href",
				`/gop-y?chu-de=website&don=${shown}`,
			);

			// The request form, then the request it opens.
			await page.goto(`/don-hang/${orderRef}/ho-tro`);
			const main = page.locator("main");
			await expect(main.locator(".support-ref")).toHaveText(shown);
			const sent = await page.request.post(
				`/commerce/v1/orders/${orderRef}/service-requests`,
				{
					headers: { origin: appOrigin() },
					data: {
						idempotencyKey: crypto.randomUUID(),
						type: "QUESTION",
						reason: "OTHER",
						message: "Hỏi thử về đơn hàng",
					},
				},
			);
			const request = (await sent.json()).data as { ref: string };
			await page.goto("/yeu-cau/" + request.ref);
			await expect(main.locator(".support-order-ref")).toHaveText(
				`Mã yêu cầu ${request.ref} · Đơn ${shown}`,
			);
			await expect(
				main.getByRole("link", { name: `Đơn ${shown}` }),
			).toHaveAttribute("href", "/don-hang/" + orderRef);
			if (code) await expect(main).not.toContainText(orderRef);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
			await main.screenshot({
				path: test.info().outputPath(`yeu-cau-${width}.png`),
			});
		});

test("the request still opens when the order cannot be read", async ({
	page,
}) => {
	const { orderRef } = await placeOrder(page);
	const sent = await page.request.post(
		`/commerce/v1/orders/${orderRef}/service-requests`,
		{
			headers: { origin: appOrigin() },
			data: {
				idempotencyKey: crypto.randomUUID(),
				type: "QUESTION",
				reason: "OTHER",
				message: "Hỏi thử về đơn hàng",
			},
		},
	);
	const request = (await sent.json()).data as { ref: string };
	await page.route(`**/commerce/v1/orders/${orderRef}`, (r) => r.abort());
	await page.goto("/yeu-cau/" + request.ref);
	await expect(page.locator(".support-order-ref")).toContainText(orderRef);
});
