import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createHandler } from "../src/server/commerce/http";

const origin = "http://127.0.0.1:4175";
async function handler() {
	return createHandler({
		mode: "fixture",
		deployment: "staging",
		origin,
		dataDir: await mkdtemp(join(tmpdir(), "elimaz-http-")),
	});
}
it("serves public catalog with explicit fixture provenance and private no-store headers", async () => {
	const handle = await handler();
	const response = await handle(new Request(origin + "/commerce/v1/catalog"), [
		"catalog",
	]);
	const body = await response.json();
	expect(response.status).toBe(200);
	expect(body.meta.source).toBe("fixture");
	expect(body.data.total).toBe(9);
	expect(response.headers.get("Cache-Control")).toContain("no-store");
	expect(response.headers.get("set-cookie")).toContain("HttpOnly");
});
it("rejects cross-site writes, invalid JSON, huge body and unsupported method", async () => {
	const handle = await handler();
	expect(
		(
			await handle(
				new Request(origin + "/commerce/v1/quotes", {
					method: "POST",
					headers: { Origin: "https://attacker.test" },
					body: "{}",
				}),
				["quotes"],
			)
		).status,
	).toBe(403);
	expect(
		(
			await handle(
				new Request(origin + "/commerce/v1/quotes", {
					method: "POST",
					headers: { Origin: origin, "Content-Type": "application/json" },
					body: "{",
				}),
				["quotes"],
			)
		).status,
	).toBe(400);
	expect(
		(
			await handle(
				new Request(origin + "/commerce/v1/quotes", {
					method: "POST",
					headers: { Origin: origin, "Content-Type": "application/json" },
					body: "x".repeat(20000),
				}),
				["quotes"],
			)
		).status,
	).toBe(413);
	expect(
		(
			await handle(
				new Request(origin + "/commerce/v1/catalog", { method: "DELETE" }),
				["catalog"],
			)
		).status,
	).toBe(405);
});
it("runs quote to checkout to order with a private session and no CRM calls", async () => {
	const handle = await handler();
	const first = await handle(new Request(origin + "/commerce/v1/catalog"), [
		"catalog",
	]);
	const cookie = first.headers.get("set-cookie")!.split(";")[0];
	const post = (path: string, body: unknown) =>
		handle(
			new Request(origin + "/commerce/v1/" + path, {
				method: "POST",
				headers: {
					Origin: origin,
					"Content-Type": "application/json",
					Cookie: cookie,
				},
				body: JSON.stringify(body),
			}),
			[path],
		);
	const quoteBody = {
		lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
		recipient: {
			name: "Khách thử nghiệm",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const choices = await (await post("shipping-options", quoteBody)).json();
	const q = await (
		await post("quotes", {
			...quoteBody,
			shippingOptionRef: choices.data.options[0].ref,
		})
	).json();
	const a = await (
		await post("checkouts", {
			quoteId: q.data.id,
			quoteVersion: q.data.version,
			idempotencyKey: "http-checkout-test-12345",
		})
	).json();
	const result = await handle(
		new Request(origin + "/commerce/v1/orders/" + a.data.orderRef, {
			headers: { Cookie: cookie },
		}),
		["orders", a.data.orderRef],
	);
	expect(result.status).toBe(200);
	expect((await result.json()).data.status).toBe("AwaitingConfirmation");
	const denied = await handle(
		new Request(origin + "/commerce/v1/orders/" + a.data.orderRef),
		["orders", a.data.orderRef],
	);
	expect(denied.status).toBe(404);
});
it("looks up only requested cart SKUs and rejects malformed or write requests", async () => {
	const handle = await handler();
	const path = ["cart-products"];
	const response = await handle(
		new Request(
			origin +
				"/commerce/v1/cart-products?" +
				new URLSearchParams({
					variantIds: JSON.stringify(["test-skirt-black-m", "gone"]),
				}),
		),
		path,
	);
	const body = await response.json();
	expect(response.status).toBe(200);
	expect(body.data.items.map((p: { id: string }) => p.id)).toEqual([
		"test-skirt",
	]);
	expect(body.data.unavailableVariantIds).toEqual(["gone"]);
	expect(response.headers.get("cache-control")).toContain("no-store");
	expect(
		(
			await handle(
				new Request(origin + "/commerce/v1/cart-products?variantIds=not-json"),
				path,
			)
		).status,
	).toBe(400);
	expect(
		(
			await handle(
				new Request(origin + "/commerce/v1/cart-products", {
					method: "POST",
					headers: { origin, "content-type": "application/json" },
					body: "{}",
				}),
				path,
			)
		).status,
	).toBe(405);
});
it("lets the shopper's browser keep the province and ward lists for a day, nothing else (owner 05/11)", async () => {
	const handle = await handler();
	for (const [url, path] of [
		["/commerce/v1/addresses", ["addresses"]],
		["/commerce/v1/addresses?parentId=1", ["addresses"]],
	] as const) {
		const response = await handle(new Request(origin + url), [...path]);
		expect(response.status).toBe(200);
		// Private: a shared cache (Cloudflare) never stores it, only the visitor's own browser.
		expect(response.headers.get("Cache-Control")).toBe("private, max-age=86400");
	}
	// A bad parent id is refused and never cached.
	const bad = await handle(
		new Request(origin + "/commerce/v1/addresses?parentId=-3"),
		["addresses"],
	);
	expect(bad.status).toBe(400);
	expect(bad.headers.get("Cache-Control")).toContain("no-store");
	// Everything else stays private, no-store.
	const catalog = await handle(new Request(origin + "/commerce/v1/catalog"), [
		"catalog",
	]);
	expect(catalog.headers.get("Cache-Control")).toContain("no-store");
});
