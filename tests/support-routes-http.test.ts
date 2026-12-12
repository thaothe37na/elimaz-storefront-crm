import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createHandler } from "../src/server/commerce/http";

const origin = "http://127.0.0.1:4175";
it("serves exchange eligibility and request withdrawal only to the order owner", async () => {
	const handle = createHandler({
		mode: "fixture",
		deployment: "staging",
		origin,
		dataDir: await mkdtemp(join(tmpdir(), "elimaz-support-routes-")),
	});
	const session = async () =>
		(
			await handle(new Request(origin + "/commerce/v1/categories"), [
				"categories",
			])
		).headers
			.get("set-cookie")!
			.split(";")[0];
	const owner = await session(),
		stranger = await session();
	const call = (
		path: string,
		body?: unknown,
		method = body === undefined ? "GET" : "POST",
		cookie = owner,
	) =>
		handle(
			new Request(origin + "/commerce/v1/" + path, {
				method,
				headers: {
					Origin: origin,
					Cookie: cookie,
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
			path.split("/"),
		);
	const data = {
		lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
		recipient: {
			name: "Khách thử",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const options = await (await call("shipping-options", data)).json();
	const quote = await (
		await call("quotes", {
			...data,
			shippingOptionRef: options.data.options[0].ref,
		})
	).json();
	const order = await (
		await call("checkouts", {
			quoteId: quote.data.id,
			quoteVersion: 1,
			idempotencyKey: "support-routes-order-1",
		})
	).json();
	const ref = order.data.orderRef;

	const eligibility = await call(`orders/${ref}/exchange-eligibility`);
	expect(eligibility.status).toBe(200);
	const e = (await eligibility.json()).data;
	expect(e.eligible).toBe(false); // fixture orders are never delivered
	expect(e.lines[0]).toMatchObject({
		variantId: "test-skirt-navy-xl",
		purchased: 1,
	});
	expect(
		(
			await call(
				`orders/${ref}/exchange-eligibility`,
				undefined,
				"GET",
				stranger,
			)
		).status,
	).toBe(404);
	expect((await call(`orders/${ref}/exchange-eligibility`, {})).status).toBe(
		405,
	);

	const created = await (
		await call(`orders/${ref}/service-requests`, {
			idempotencyKey: "support-routes-case-1",
			type: "CANCEL",
			reason: "CHANGED_MIND",
			message: "Tôi muốn hủy đơn thử",
		})
	).json();
	const caseRef = created.data.ref;
	expect(
		(await call(`service-requests/${caseRef}/cancel`, {}, "POST", stranger))
			.status,
	).toBe(404);
	expect(
		(await call(`service-requests/${caseRef}/cancel`, { reason: "x" })).status,
	).toBe(400);
	expect((await call(`service-requests/${caseRef}/cancel`)).status).toBe(405);
	const withdrawn = await call(`service-requests/${caseRef}/cancel`, {});
	expect(withdrawn.status).toBe(200);
	expect((await withdrawn.json()).data.state).toBe("CANCELLED");
});
