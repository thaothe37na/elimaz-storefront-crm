import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { createCommerce, toNhanhOrder } from "../src/server/commerce/service";

const recipient = {
	name: "Khách thử",
	mobile: "0900000000",
	address: "Địa chỉ thử nghiệm",
	cityId: 101,
	wardId: 10101,
	locationVersion: "v2" as const,
};
const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
async function setup() {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-shipping-"));
	return {
		dataDir,
		api: createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir,
		}),
	};
}
it("binds eligible shipping to owner, exact cart and destination; never exposes connection IDs", async () => {
	const { api } = await setup();
	const choices = await api.shippingOptions("a", { lines, recipient });
	expect(choices.options.length).toBe(2);
	const choice = choices.options[0];
	expect(choice.customerFee).toBe(30000);
	expect(JSON.stringify(choices)).not.toMatch(
		/accountId|depotId|serviceCode|sendCarrierType|shopId/,
	);
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: choice.ref,
	});
	expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 30000 });
	expect(q.payableTotal).toBe(529000);
	expect(q.shipping?.ref).toBe(choice.ref);
	for (const [owner, body] of [
		["b", { lines, recipient }],
		["a", { lines: [{ ...lines[0], quantity: 2 }], recipient }],
		["a", { lines, recipient: { ...recipient, cityId: 202, wardId: 20201 } }],
	] as const)
		await expect(
			api.quote(owner, { ...body, shippingOptionRef: choice.ref }),
		).rejects.toThrow(/SHIPPING_OPTION_INVALID/);
	// The fee depends only on the destination: a corrected name, phone or street keeps the chosen service.
	await expect(
		api.quote("a", {
			lines,
			recipient: { ...recipient, name: "Khách sửa tên", address: "Số nhà mới" },
			shippingOptionRef: choice.ref,
		}),
	).resolves.toMatchObject({ shippingFee: { state: "QUOTED", amount: 30000 } });
	await expect(
		api.quote("a", {
			lines,
			recipient,
			shippingOptionRef: choice.ref,
			customerFee: 1,
		}),
	).rejects.toThrow(/INVALID_INPUT/);
});
it("blocks submit without shipping or with an expired choice; requoting cannot silently change accepted money", async () => {
	const { api } = await setup();
	const pending = await api.quote("a", { lines, recipient });
	await expect(
		api.checkout("a", {
			quoteId: pending.id,
			quoteVersion: 1,
			idempotencyKey: "pending-shipping-12345",
		}),
	).rejects.toThrow(/SHIPPING_REQUIRED/);
	const c = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: c.options[0].ref,
	});
	vi.useFakeTimers();
	vi.setSystemTime(Date.parse(q.expiresAt) + 1);
	try {
		await expect(
			api.checkout("a", {
				quoteId: q.id,
				quoteVersion: 1,
				idempotencyKey: "expired-shipping-12345",
			}),
		).rejects.toThrow(/REQUOTE_REQUIRED/);
	} finally {
		vi.useRealTimers();
	}
});
it("uses indexed single-record storage, preserves restart access and one order per quote across keys", async () => {
	const { api, dataDir } = await setup();
	const c = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: c.options[0].ref,
	});
	const body = {
		quoteId: q.id,
		quoteVersion: 1,
		idempotencyKey: "shipping-order-12345",
	};
	const one = await api.checkout("a", body);
	const two = await api.checkout("a", {
		...body,
		idempotencyKey: "shipping-order-67890",
	});
	expect(two).toEqual(one);
	const order = await api.order("a", one.orderRef!);
	expect(order.payableTotal).toBe(529000);
	expect(order.shipmentStatus).toBe("NOT_SENT");
	expect(order.paymentStatus).toBe("NOT_COLLECTED");
	const db = new Database(join(dataDir, "commerce.sqlite"));
	try {
		expect(
			(db.prepare("SELECT count(*) n FROM orders").get() as { n: number }).n,
		).toBe(1);
		expect(
			db
				.prepare(
					"SELECT name FROM sqlite_master WHERE type='index' AND name='intents_owner_fingerprint'",
				)
				.get(),
		).toBeTruthy();
	} finally {
		db.close();
	}
	const restarted = createCommerce({
		mode: "fixture",
		deployment: "staging",
		origin: "http://127.0.0.1:4175",
		dataDir,
	});
	expect(await restarted.checkout("a", body)).toEqual(one);
	await expect(restarted.order("b", one.orderRef!)).rejects.toThrow(
		/NOT_FOUND/,
	);
});
it("maps both server-only shipping profiles without auto-send, collected payment or credentials", () => {
	const order = {
		externalRef: "TEST-map",
		recipient,
		lines: [{ sourceVariantId: 123, quantity: 1, unitPrice: 499000 }],
	};
	const common = {
		customerShipFee: 30000,
		orderPackage: { weight: 500, length: 30, width: 20, height: 5, merge: 0 },
	};
	const nhanh = toNhanhOrder(
		{
			...order,
			carrier: { ...common, sendCarrierType: 1, id: 9, serviceId: 10 },
		},
		{ depotId: 7, sourceName: "Website" },
	);
	expect(nhanh.carrier).toMatchObject({
		sendCarrierType: 1,
		id: 9,
		serviceId: 10,
		customerShipFee: 30000,
	});
	expect(nhanh.carrier).not.toHaveProperty("autoSend");
	expect(nhanh.info.description).not.toContain("cần ELIMAZ");
	const shop = toNhanhOrder(
		{
			...order,
			carrier: {
				...common,
				sendCarrierType: 2,
				id: 9,
				serviceCode: "TEST-SERVICE",
				accountId: 11,
				shopId: "12",
			},
		},
		{ depotId: 7, sourceName: "Website" },
	);
	expect(shop.carrier).toMatchObject({
		accountId: 11,
		shopId: 12,
		serviceCode: "TEST-SERVICE",
	});
	expect(shop).not.toHaveProperty("payment");
});
it("requires a new quote if the server price, available stock or eligible service changes before submit", async () => {
	for (const changes of [
		{ fixturePrices: { "test-skirt-navy-xl": 599000 } },
		{ fixtureStock: { "test-skirt-navy-xl": 0 } },
		{ fixtureShippingUnavailable: true },
	]) {
		const { api, dataDir } = await setup();
		const c = await api.shippingOptions("a", { lines, recipient });
		const q = await api.quote("a", {
			lines,
			recipient,
			shippingOptionRef: c.options[0].ref,
		});
		const updated = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir,
			...changes,
		});
		await expect(
			updated.checkout("a", {
				quoteId: q.id,
				quoteVersion: 1,
				idempotencyKey: "drift-checkout-12345",
			}),
		).rejects.toThrow(/REQUOTE_REQUIRED|INSUFFICIENT_AVAILABLE/);
		const db = new Database(join(dataDir, "commerce.sqlite"));
		try {
			expect(
				(db.prepare("SELECT count(*) n FROM orders").get() as { n: number }).n,
			).toBe(0);
		} finally {
			db.close();
		}
	}
});
it("links orders only to the authenticated customer at creation, never to a matching phone or later login", async () => {
	const { api } = await setup();
	const c = await api.shippingOptions("guest-a", { lines, recipient });
	const q = await api.quote("guest-a", {
		lines,
		recipient,
		shippingOptionRef: c.options[0].ref,
	});
	const body = {
		quoteId: q.id,
		quoteVersion: 1,
		idempotencyKey: "customer-order-12345",
	};
	const first = await api.checkout("guest-a", body, "customer-a");
	expect(api.customerOrders("customer-a").map((x) => x.publicRef)).toContain(
		first.orderRef,
	);
	expect(api.customerOrders("customer-b")).toEqual([]);
	expect(
		await api.order("different-browser", first.orderRef!, "customer-a"),
	).toBeTruthy();
	await expect(
		api.order("different-browser", first.orderRef!, "customer-b"),
	).rejects.toThrow(/NOT_FOUND/);
	await expect(api.checkout("guest-a", body, "customer-b")).rejects.toThrow(
		/NOT_FOUND/,
	);
	expect(api.customerOrders("customer-b")).toEqual([]);
});
it("an account-owned order and intent remain private after logout even on the original guest browser", async () => {
	const { api } = await setup();
	const c = await api.shippingOptions("device-a", { lines, recipient }),
		q = await api.quote("device-a", {
			lines,
			recipient,
			shippingOptionRef: c.options[0].ref,
		}),
		body = {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "logout-order-123456",
		};
	const result = await api.checkout("device-a", body, "customer-a");
	await expect(api.order("device-a", result.orderRef!)).rejects.toThrow(
		/NOT_FOUND/,
	);
	await expect(api.intent("device-a", result.intentRef)).rejects.toThrow(
		/NOT_FOUND/,
	);
	await expect(api.checkout("device-a", body)).rejects.toThrow(/NOT_FOUND/);
	expect(await api.intent("device-a", result.intentRef, "customer-a")).toEqual(
		result,
	);
});
it("applies the published freeship threshold to fixture quotes, and only at or above it", async () => {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-freeship-"));
	const make = (freeShipThreshold: number | null) =>
		createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir,
			freeShipThreshold,
		});
	const fee = async (
		api: ReturnType<typeof createCommerce>,
		quantity: number,
	) => {
		const c = await api.shippingOptions("a", {
			lines: [{ variantId: "test-skirt-navy-xl", quantity }],
			recipient,
		});
		const q = await api.quote("a", {
			lines: [{ variantId: "test-skirt-navy-xl", quantity }],
			recipient,
			shippingOptionRef: c.options[0].ref,
		});
		return {
			option: c.options[0].customerFee,
			quoted: q.shippingFee,
			payable: q.payableTotal,
		};
	};
	expect(await fee(make(500000), 1)).toEqual({
		option: 30000,
		quoted: { state: "QUOTED", amount: 30000 },
		payable: 529000,
	});
	expect(await fee(make(500000), 2)).toEqual({
		option: 0,
		quoted: { state: "QUOTED", amount: 0 },
		payable: 998000,
	});
	expect((await fee(make(null), 2)).option).toBe(30000);
	// Exactly at the threshold ships free; one đồng under does not (the skirt is 499,000).
	expect((await fee(make(499000), 1)).option).toBe(0);
	expect((await fee(make(499001), 1)).option).toBe(30000);
});
