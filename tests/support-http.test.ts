import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import { createHandler } from "../src/server/commerce/http";

const origin = "http://127.0.0.1:4175";
it("protects request intake and reencoded evidence over HTTP without changing source order", async () => {
	const handle = createHandler({
		mode: "fixture",
		deployment: "staging",
		origin,
		dataDir: await mkdtemp(join(tmpdir(), "elimaz-support-http-")),
	});
	const start = await handle(new Request(origin + "/commerce/v1/catalog"), [
			"catalog",
		]),
		cookie = start.headers.get("set-cookie")!.split(";")[0];
	const request = (
		path: string,
		body?: unknown,
		method = body === undefined ? "GET" : "POST",
		identity = cookie,
	) =>
		handle(
			new Request(origin + "/commerce/v1/" + path, {
				method,
				headers: {
					Origin: origin,
					Cookie: identity,
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
			path.split("/"),
		);
	const data = {
		lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
		recipient: {
			name: "Khách thử hỗ trợ",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const shipping = await (await request("shipping-options", data)).json(),
		quote = await (
			await request("quotes", {
				...data,
				shippingOptionRef: shipping.data.options[0].ref,
			})
		).json(),
		checkout = await (
			await request("checkouts", {
				quoteId: quote.data.id,
				quoteVersion: 1,
				idempotencyKey: "support-http-order-12345",
			})
		).json(),
		orderRef = checkout.data.orderRef;
	const png = await sharp({
		create: { width: 5, height: 5, channels: 3, background: "#ffffff" },
	})
		.png()
		.toBuffer();
	const uploaded = await handle(
		new Request(origin + `/commerce/v1/orders/${orderRef}/attachments`, {
			method: "POST",
			headers: { Origin: origin, Cookie: cookie, "Content-Type": "image/png" },
			body: png,
		}),
		["orders", orderRef, "attachments"],
	);
	expect(uploaded.status).toBe(200);
	const file = (await uploaded.json()).data;
	const input = {
		idempotencyKey: "support-http-case-12345",
		type: "CANCEL",
		reason: "CHANGED_MIND",
		message: "Muốn nhờ kiểm tra đơn hàng",
		attachmentRefs: [file.ref],
	};
	const received = await request(`orders/${orderRef}/service-requests`, input);
	expect(received.status).toBe(200);
	const result = (await received.json()).data;
	expect(result.state).toBe("RECEIVED");
	expect((await (await request(`orders/${orderRef}`)).json()).data.status).toBe(
		"AwaitingConfirmation",
	);
	expect(
		(await (await request(`service-requests/${result.ref}`)).json()).data.ref,
	).toBe(result.ref);
	const bytes = await request(`attachments/${file.ref}`);
	expect(bytes.status).toBe(200);
	expect(bytes.headers.get("Content-Type")).toBe("image/webp");
	expect(bytes.headers.get("Cache-Control")).toContain("no-store");
	expect(bytes.headers.get("X-Content-Type-Options")).toBe("nosniff");
	expect(
		(await request(`service-requests/${result.ref}`, undefined, "GET", ""))
			.status,
	).toBe(404);
	expect(
		(await request(`attachments/${file.ref}`, undefined, "GET", "")).status,
	).toBe(404);
	expect(
		(
			await request(
				`orders/${orderRef}/attachments/${file.ref}`,
				undefined,
				"DELETE",
			)
		).status,
	).toBe(409);
});
