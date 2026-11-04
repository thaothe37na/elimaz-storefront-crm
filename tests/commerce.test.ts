import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
	createCommerce,
	toNhanhOrder,
	validateConfig,
} from "../src/server/commerce/service";
import { mapProduct } from "../src/server/nhanh/mapping";

const config = {
	mode: "fixture" as const,
	deployment: "staging" as const,
	origin: "http://127.0.0.1:4175",
};
const owner = "session-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const recipient = {
	name: "Khách thử nghiệm",
	mobile: "0900000000",
	address: "Địa chỉ thử nghiệm",
	cityId: 101,
	wardId: 10101,
	locationVersion: "v2" as const,
};
async function setup() {
	return createCommerce({
		...config,
		dataDir: await mkdtemp(join(tmpdir(), "elimaz-api-test-")),
	});
}
async function quote(api: ReturnType<typeof createCommerce>, quantity = 1) {
	const body = {
		lines: [{ variantId: "test-skirt-navy-xl", quantity }],
		recipient,
	};
	const choices = await api.shippingOptions(owner, body);
	return api.quote(owner, {
		...body,
		shippingOptionRef: choices.options[0].ref,
	});
}

describe("fixture API contract", () => {
	it("quotes shipping from city and ward alone, and the option still prices the full order", async () => {
		const api = await setup();
		const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
		const { cityId, wardId, locationVersion } = recipient;
		const choices = await api.shippingOptions(owner, {
			lines,
			recipient: { cityId, wardId, locationVersion },
		});
		expect(choices.options.length).toBeGreaterThan(0);
		// Typing name, phone and street afterwards keeps the chosen option valid.
		const q = await api.quote(owner, {
			lines,
			recipient,
			shippingOptionRef: choices.options[0].ref,
		});
		expect(q.shippingFee).toMatchObject({ state: "QUOTED" });
		// The full order still needs a real recipient.
		await expect(
			api.quote(owner, {
				lines,
				recipient: { cityId, wardId, locationVersion },
				shippingOptionRef: choices.options[0].ref,
			}),
		).rejects.toThrow(/INVALID_INPUT/);
	});
	it("lists sold-out models after everything that can be bought", async () => {
		const api = await setup();
		const items = api.catalog({ size: 100 }).items;
		const firstSoldOut = items.findIndex(
			(p) => !p.variants.some((v) => v.available > 0),
		);
		expect(firstSoldOut).toBeGreaterThan(0);
		expect(
			items
				.slice(firstSoldOut)
				.every((p) => !p.variants.some((v) => v.available > 0)),
		).toBe(true);
	});
	it("fails closed for production and unavailable live mode", () => {
		expect(() => validateConfig({ ...config, deployment: "live" })).toThrow();
		expect(() =>
			createCommerce({ ...config, mode: "nhanh", dataDir: "/tmp/not-used" }),
		).toThrow(/CRM_UNAVAILABLE/);
	});
	it("returns four categories and model/child variants without internal costs", async () => {
		const api = await setup();
		expect(api.categories()).toHaveLength(4);
		const product = api.product("chan-vay-chu-a-xoe");
		expect(product.variants.length).toBeGreaterThan(1);
		expect(product.variants.some((v) => v.id === "test-skirt-navy-xl")).toBe(
			true,
		);
		expect(product.galleryByColor["Xanh than"][0].url).toBe(
			"/media/fixture/product-4.jpg",
		);
		expect(JSON.stringify(product)).not.toMatch(
			/avgCost|importPrice|businessId|accessToken/,
		);
		expect(api.catalog({ q: "chan vay" }).items).toHaveLength(2);
		expect(api.catalog({ q: "ĐỨC" }).items).toHaveLength(3);
	});
	it("uses server prices and selected shipping never means free shipping", async () => {
		const api = await setup(),
			q = await quote(api, 2);
		expect(q.merchandiseTotal).toBe(998000);
		expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 30000 });
		expect(q.payableTotal).toBe(1028000);
		await expect(
			api.quote(owner, {
				lines: [{ variantId: "test-skirt-navy-xl", quantity: 1, price: 1 }],
				recipient,
			}),
		).rejects.toThrow(/INVALID_INPUT/);
	});
	it("rejects unknown SKU, unavailable size, and invalid ward", async () => {
		const api = await setup();
		await expect(
			api.quote(owner, {
				lines: [{ variantId: "fake", quantity: 1 }],
				recipient,
			}),
		).rejects.toThrow(/VARIANT_UNAVAILABLE/);
		await expect(quote(api, 4)).rejects.toThrow(/INSUFFICIENT_AVAILABLE/);
		await expect(quote(api, 99)).rejects.toThrow(/INVALID_INPUT/);
		await expect(
			api.quote(owner, {
				lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
				recipient: { ...recipient, wardId: 20201 },
			}),
		).rejects.toThrow(/INVALID_INPUT/);
	});
	it("keeps the receiver on the quote and the order, and checks its phone", async () => {
		const api = await setup();
		const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
		const choices = await api.shippingOptions(owner, { lines, recipient });
		const receiver = { name: "Trần Thu Hà", mobile: "0912345678" };
		const q = await api.quote(owner, {
			lines,
			recipient,
			receiver,
			shippingOptionRef: choices.options[0].ref,
		});
		expect(q.receiver).toEqual(receiver);
		const done = await api.checkout(owner, {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: "checkout-receiver-1234",
		});
		expect((await api.order(owner, done.orderRef!)).receiver).toEqual(receiver);
		await expect(
			api.quote(owner, {
				lines,
				recipient,
				receiver: { name: "Hà", mobile: "0912" },
				shippingOptionRef: choices.options[0].ref,
			}),
		).rejects.toThrow(/INVALID_INPUT/);
	});
	it("never prices a model without a price yet (0 ₫ in Nhanh)", async () => {
		const api = createCommerce({
			...config,
			dataDir: await mkdtemp(join(tmpdir(), "elimaz-zero-")),
			fixturePrices: { "test-skirt-navy-xl": 0 },
		});
		await expect(quote(api)).rejects.toThrow(/VARIANT_UNAVAILABLE/);
	});
	it("creates one TEST order for concurrent retries and keeps it after restart", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-restart-"));
		const api = createCommerce({ ...config, dataDir });
		const q = await quote(api);
		const body = {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: "checkout-key-12345678",
		};
		const [a, b] = await Promise.all([
			api.checkout(owner, body),
			api.checkout(owner, body),
		]);
		expect(a).toEqual(b);
		expect(a.status).toBe("ACCEPTED");
		expect(a.orderRef).toMatch(/^TEST-/);
		const restarted = createCommerce({ ...config, dataDir });
		expect(await restarted.checkout(owner, body)).toEqual(a);
		const order = await restarted.order(owner, a.orderRef!);
		expect(order.paymentStatus).toBe("NOT_COLLECTED");
		expect(order.shippingFee.state).toBe("QUOTED");
		await expect(
			restarted.order("session-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", a.orderRef!),
		).rejects.toThrow(/NOT_FOUND/);
	});
	it("opens an order on another device with the order code and the phone it was placed with", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-lookup-"));
		const api = createCommerce({ ...config, dataDir });
		const q = await quote(api);
		const placed = await api.checkout(owner, {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: "checkout-key-lookup-1",
		});
		const ref = placed.orderRef as string;
		const other = "session-cccccccccccccccccccccccccccccccc";
		await expect(api.order(other, ref)).rejects.toThrow(/NOT_FOUND/);
		// Wrong phone: nothing granted.
		expect(() =>
			api.lookupOrder(other, { orderRef: ref, mobile: "0911111111" }),
		).toThrow(/NOT_FOUND/);
		await expect(api.order(other, ref)).rejects.toThrow(/NOT_FOUND/);
		// Same phone written another way grants this device.
		expect(
			api.lookupOrder(other, { orderRef: ref, mobile: "+84 900 000 000" }),
		).toEqual({ publicRef: ref });
		expect((await api.order(other, ref)).publicRef).toBe(ref);
		// A leaked code cannot be brute-forced: five wrong phones lock lookups for that order.
		const third = "session-dddddddddddddddddddddddddddddddd";
		for (let i = 0; i < 4; i++)
			expect(() =>
				api.lookupOrder(third, { orderRef: ref, mobile: `090000000${i + 1}` }),
			).toThrow(/NOT_FOUND/);
		expect(() =>
			api.lookupOrder(third, { orderRef: ref, mobile: "0900000000" }),
		).toThrow(/RATE_LIMITED/);
	});
	it("an account's order opens by code + phone on another device (owner rule 2026-10-24), but not by another account's list", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-lookup-acct-"));
		const api = createCommerce({ ...config, dataDir });
		const q = await quote(api);
		const placed = await api.checkout(
			owner,
			{
				quoteId: q.id,
				quoteVersion: q.version,
				idempotencyKey: "checkout-key-lookup-acct",
			},
			"customer-a",
		);
		const ref = placed.orderRef as string;
		const other = "session-eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
		// Another signed-in account on another browser cannot open it just by knowing the code.
		await expect(api.order(other, ref, "customer-b")).rejects.toThrow(
			/NOT_FOUND/,
		);
		expect(
			api.lookupOrder(other, { orderRef: ref, mobile: "0900000000" }),
		).toEqual({ publicRef: ref });
		expect((await api.order(other, ref)).publicRef).toBe(ref);
	});
	it("rejects same key with changed payload and another owner cannot read intent", async () => {
		const api = await setup(),
			q = await quote(api),
			q2 = await quote(api, 2);
		const a = await api.checkout(owner, {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "checkout-key-12345678",
		});
		await expect(
			api.checkout(owner, {
				quoteId: q2.id,
				quoteVersion: 1,
				idempotencyKey: "checkout-key-12345678",
			}),
		).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
		await expect(api.intent("someone-else", a.intentRef)).rejects.toThrow(
			/NOT_FOUND/,
		);
	});
	it("normalizes upstream product to a whitelist and ignores totals from other depots", () => {
		const p = mapProduct(
			{
				id: 2175,
				parentId: 2100,
				code: "ECV26.002-XANH THAN-XL",
				name: "Mẫu thử",
				prices: { retail: 499000, import: 150000, avgCost: 150000 },
				priceVatMode: 1,
				images: { avatar: "https://example.com/image.jpg", others: [] },
				inventory: {
					available: 999,
					depots: [
						{ id: 7, available: 3 },
						{ id: 8, available: 999 },
					],
				},
			},
			7,
		);
		expect(p.available).toBe(3);
		expect(p.unitPrice).toBe(499000);
		expect(JSON.stringify(p)).not.toMatch(/avgCost|import/);
		expect(() =>
			mapProduct(
				{ id: 2175, prices: { retail: 1.5 }, inventory: { depots: [] } },
				7,
			),
		).toThrow();
	});
	it("maps a verified snapshot to Nhanh without auto-send or payments", () => {
		const mapped = toNhanhOrder(
			{
				externalRef: "TEST-example",
				recipient,
				lines: [{ sourceVariantId: 2175, quantity: 2, unitPrice: 499000 }],
				note: "Ghi chú thử",
			},
			{ depotId: 7, sourceName: "Website" },
		);
		expect(mapped.channel.appOrderId).toBe("TEST-example");
		expect(mapped.info.status).toBe(54);
		expect(mapped.products).toEqual([
			{ id: 2175, quantity: 2, price: 499000, priceVatMode: 1 },
		]);
		expect(mapped).not.toHaveProperty("payment");
		expect(mapped).not.toHaveProperty("carrier");
		expect(mapped.shippingAddress.locationVersion).toBe("v2");
		expect(mapped.shippingAddress).not.toHaveProperty("email");
	});
	it("puts the receiver first in the Nhanh note when someone else receives the parcel (owner 04/11)", () => {
		const mapped = toNhanhOrder(
			{
				externalRef: "TEST-example",
				recipient,
				receiver: { name: "Trần Thu Hà", mobile: "0912345678" },
				lines: [{ sourceVariantId: 2175, quantity: 1, unitPrice: 499000 }],
				note: "Giao giờ hành chính",
			},
			{ depotId: 7, sourceName: "Website" },
		);
		// Nhanh keeps one person in shippingAddress: the buyer; the receiver is in the note, before the shopper's own.
		expect(mapped.shippingAddress.name).toBe(recipient.name);
		expect(mapped.info.description).toBe(
			"Giao cho người khác nhận: Trần Thu Hà · 0912345678\nGiao giờ hành chính\nPhí giao hàng cần ELIMAZ xác nhận.",
		);
		expect(() =>
			toNhanhOrder(
				{
					externalRef: "TEST-example",
					recipient,
					receiver: { name: "Hà", mobile: "123" },
					lines: [{ sourceVariantId: 2175, quantity: 1, unitPrice: 499000 }],
				},
				{ depotId: 7, sourceName: "Website" },
			),
		).toThrow();
	});
	it("passes the shopper's optional email to Nhanh as shippingAddress.email", () => {
		const mapped = toNhanhOrder(
			{
				externalRef: "TEST-example",
				recipient: { ...recipient, email: "lan@example.com" },
				lines: [{ sourceVariantId: 2175, quantity: 1, unitPrice: 499000 }],
			},
			{ depotId: 7, sourceName: "Website" },
		);
		expect(mapped.shippingAddress.email).toBe("lan@example.com");
		expect(() =>
			toNhanhOrder(
				{
					externalRef: "TEST-example",
					recipient: { ...recipient, email: "khong-phai-email" },
					lines: [{ sourceVariantId: 2175, quantity: 1, unitPrice: 499000 }],
				},
				{ depotId: 7, sourceName: "Website" },
			),
		).toThrow();
	});
	it("puts the test-order notice first in the CRM note during the order trial", () => {
		const mapped = toNhanhOrder(
			{
				externalRef: "TEST-example",
				recipient,
				lines: [{ sourceVariantId: 2175, quantity: 1, unitPrice: 499000 }],
				note: "Giao giờ hành chính",
			},
			{
				depotId: 7,
				sourceName: "Website",
				testOrderNote: "ĐƠN TEST TỪ WEBSITE",
			},
		);
		expect(mapped.info.description.split("\n")).toEqual([
			"ĐƠN TEST TỪ WEBSITE",
			"Giao giờ hành chính",
			"Phí giao hàng cần ELIMAZ xác nhận.",
		]);
	});
	it("recovers the same order after a simulated lost source response and restart", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-unknown-"));
		const api = createCommerce({
			...config,
			dataDir,
			fixtureCreateOutcome: "unknown-after-create",
		});
		const q = await quote(api);
		const body = {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "unknown-request-12345",
		};
		const unknown = await api.checkout(owner, body);
		expect(unknown.status).toBe("PROCESSING");
		expect(unknown.orderRef).toBeUndefined();
		const restarted = createCommerce({ ...config, dataDir });
		const recovered = await restarted.intent(owner, unknown.intentRef);
		expect(recovered.status).toBe("ACCEPTED");
		expect(recovered.intentRef).toBe(unknown.intentRef);
		expect(await restarted.checkout(owner, body)).toEqual(recovered);
	});
	it("requires a new quote after expiration, and cursor cannot change query", async () => {
		const api = await setup();
		const q = await quote(api);
		vi.useFakeTimers();
		vi.setSystemTime(new Date(Date.parse(q.expiresAt) + 1));
		try {
			await expect(
				api.checkout(owner, {
					quoteId: q.id,
					quoteVersion: 1,
					idempotencyKey: "expired-request-12345",
				}),
			).rejects.toThrow(/REQUOTE_REQUIRED/);
		} finally {
			vi.useRealTimers();
		}
		const cursor = api.catalog({ size: 1 }).next!;
		expect(() => api.catalog({ q: "ao", size: 1, cursor })).toThrow(
			/INVALID_INPUT/,
		);
	});
	it("persists in an actual SQLite database instead of a JSON file", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-sqlite-"));
		const api = createCommerce({ ...config, dataDir });
		await quote(api);
		const file = await readFile(join(dataDir, "commerce.sqlite"));
		expect(file.subarray(0, 16).toString()).toBe("SQLite format 3\0");
	});
	it("does not reread or overwrite a legacy file after SQLite is initialized", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-import-"));
		const api = createCommerce({ ...config, dataDir });
		const q = await quote(api),
			order = await api.checkout(owner, {
				quoteId: q.id,
				quoteVersion: 1,
				idempotencyKey: "legacy-checkout-12345",
			});
		// A pre-existing legacy file must never overwrite an initialized database.
		await writeFile(join(dataDir, "commerce.json"), "{broken legacy file");
		const restarted = createCommerce({ ...config, dataDir });
		expect(await restarted.order(owner, order.orderRef!)).toBeTruthy();
		expect(await readFile(join(dataDir, "commerce.json"), "utf8")).toBe(
			"{broken legacy file",
		);
	});
	it("migrates an existing JSON fixture into SQLite without losing order access", async () => {
		const original = await setup();
		const q = await quote(original);
		const a = await original.checkout(owner, {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "migration-key-12345678",
		});
		const order = await original.order(owner, a.orderRef!);
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-migrate-"));
		const legacy = JSON.stringify({
			quotes: {},
			intents: {},
			orders: { [a.orderRef!]: { owner, order } },
		});
		await writeFile(join(dataDir, "commerce.json"), legacy);
		const migrated = createCommerce({ ...config, dataDir });
		expect(await migrated.order(owner, a.orderRef!)).toEqual(order);
		await expect(
			migrated.order("different-owner", a.orderRef!),
		).rejects.toThrow(/NOT_FOUND/);
		expect(await readFile(join(dataDir, "commerce.json"), "utf8")).toBe(legacy);
	});
});
it("resolves exact requested SKUs without a catalog page and returns explicit unavailable IDs", async () => {
	const api = await setup();
	const lookup = api.cartProducts([
		"test-shirt-pink-m",
		"test-skirt-black-m",
		"not-a-source-sku",
	]);
	expect(lookup.items.map((p) => p.id).sort()).toEqual([
		"test-shirt",
		"test-skirt",
	]);
	expect(lookup.unavailableVariantIds).toEqual(["not-a-source-sku"]);
	expect(() => api.cartProducts(Array(31).fill("test-shirt-pink-m"))).toThrow(
		/INVALID_INPUT/,
	);
});
