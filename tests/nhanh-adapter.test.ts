import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	ALLOWED_PATHS,
	createNhanhClient,
	exchangeAccessCode,
	NhanhError,
	NhanhUnknownOutcome,
} from "../src/server/nhanh/client";
import {
	readNhanhSettings,
	readStoredToken,
	writeStoredToken,
} from "../src/server/nhanh/config";
import { orderSchema } from "../src/features/checkout/contracts";
import {
	carrierChoices,
	httpsUrl,
	mapOrderProjection,
	mapProduct,
	parseOrderAdd,
	publicOrderStatus,
} from "../src/server/nhanh/mapping";
import {
	markWebhook,
	pendingWebhooks,
	purgeWebhooks,
	receiveWebhook,
} from "../src/server/nhanh/webhook";

// Responses below follow the documented shapes at developers.nhanh.group/pos (fake transport, no network).
type Call = { url: string; init: RequestInit };
function fakeFetch(responses: unknown[]) {
	const calls: Call[] = [];
	const fetch = async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		const next = responses.shift();
		if (next instanceof Error) throw next;
		return new Response(JSON.stringify(next), {
			headers: { "Content-Type": "application/json" },
		});
	};
	return { fetch, calls };
}
const client = (responses: unknown[], now = () => 1_000_000) => {
	const f = fakeFetch(responses);
	return {
		...f,
		api: createNhanhClient({
			appId: 1,
			businessId: 220244,
			accessToken: "t".repeat(64),
			fetch: f.fetch,
			now,
		}),
	};
};

describe("Nhanh client", () => {
	it("posts JSON to v3 with appId/businessId in the URL and the token only in Authorization", async () => {
		const { api, calls } = client([{ code: 1, data: [{ id: 228219 }] }]);
		const r = await api.call("business/depot", { filters: { ids: [] } });
		expect(r.data).toEqual([{ id: 228219 }]);
		expect(calls[0].url).toBe(
			"https://pos.open.nhanh.vn/v3.0/business/depot?appId=1&businessId=220244",
		);
		expect(calls[0].init.method).toBe("POST");
		expect(
			(calls[0].init.headers as Record<string, string>).Authorization,
		).toBe("t".repeat(64));
		expect(calls[0].url).not.toContain("t".repeat(16));
	});
	it("allows only read endpoints plus order/add and the gift coupon writes; no edit/delete/cancel exists", async () => {
		expect(ALLOWED_PATHS).toContain("order/add");
		for (const forbidden of [
			"order/edit",
			"order/cancelCarrier",
			"product/edit",
			"product/add",
			"customer/add",
		])
			expect(ALLOWED_PATHS).not.toContain(forbidden);
		const { api, calls } = client([]);
		await expect(api.call("order/edit" as never)).rejects.toThrow(
			/NHANH_PATH_NOT_ALLOWED/,
		);
		expect(calls).toHaveLength(0);
	});
	it("maps code 0 to its errorCode without echoing submitted values", async () => {
		const { api } = client([
			{
				code: 0,
				errorCode: "ERR_INVALID_FORM_FIELDS",
				messages: { "shippingAddress.mobile": "0900000000 invalid" },
			},
		]);
		const e = await api.call("order/list").catch((x) => x);
		expect(e).toBeInstanceOf(NhanhError);
		expect(e.code).toBe("ERR_INVALID_FORM_FIELDS");
		expect(JSON.stringify(e.detail)).not.toContain("0900000000");
	});
	it("stops calling a rate-limited URL until unlockedAt instead of extending the lock", async () => {
		let t = 1_000_000;
		const { api, calls } = client(
			[
				{
					code: 0,
					errorCode: "ERR_429",
					data: { lockedSeconds: 10, unlockedAt: 1_010 },
				},
				{ code: 1, data: [] },
			],
			() => t,
		);
		await expect(api.call("product/list")).rejects.toThrow(/RATE_LIMITED/);
		await expect(api.call("product/list")).rejects.toThrow(/RATE_LIMITED/);
		expect(calls).toHaveLength(1);
		t = 1_010_001;
		await api.call("product/list");
		expect(calls).toHaveLength(2);
	});
	it("treats a lost order/add response as unknown outcome, but a lost read as unavailable", async () => {
		const { api } = client([
			new Error("socket hang up"),
			new Error("socket hang up"),
		]);
		await expect(api.call("order/add", {})).rejects.toBeInstanceOf(
			NhanhUnknownOutcome,
		);
		const e = await api.call("product/list").catch((x) => x);
		expect(e).not.toBeInstanceOf(NhanhUnknownOutcome);
		expect(e.code).toBe("CRM_UNAVAILABLE");
	});
	it("gives up on a Nhanh call that never answers: a read is unavailable, an order/add is an unknown outcome", async () => {
		// A server that accepts the request and never replies; only the client's timeout ends the wait.
		const hang = ((_url: string, init: RequestInit) =>
			new Promise((_, reject) =>
				init.signal?.addEventListener("abort", () =>
					reject(init.signal?.reason),
				),
			)) as typeof fetch;
		const api = createNhanhClient({
			appId: 1,
			businessId: 220244,
			accessToken: "a".repeat(64),
			fetch: hang,
			timeoutMs: 30,
		});
		const started = Date.now();
		const read = await api.call("product/list").catch((x) => x);
		expect(read.code).toBe("CRM_UNAVAILABLE");
		await expect(api.call("order/add", {})).rejects.toBeInstanceOf(
			NhanhUnknownOutcome,
		);
		expect(Date.now() - started).toBeLessThan(2000);
	});
	it("treats a 5xx with an error body on order/add as unknown (it may have been created), but a 200 refusal as definite", async () => {
		const answer = (status: number) =>
			(async () =>
				new Response(JSON.stringify({ code: 0, errorCode: "ERR_SERVER" }), {
					status,
					headers: { "Content-Type": "application/json" },
				})) as unknown as typeof fetch;
		const make = (status: number) =>
			createNhanhClient({
				appId: 1,
				businessId: 220244,
				accessToken: "a".repeat(64),
				fetch: answer(status),
			});
		await expect(make(502).call("order/add", {})).rejects.toBeInstanceOf(
			NhanhUnknownOutcome,
		);
		const refused = await make(200)
			.call("order/add", {})
			.catch((x) => x);
		expect(refused).not.toBeInstanceOf(NhanhUnknownOutcome);
		expect(refused.code).toBe("ERR_SERVER");
		// Reads stay plain errors either way.
		expect(
			await make(502)
				.call("product/list")
				.catch((x) => x instanceof NhanhUnknownOutcome),
		).toBe(false);
	});
	it("follows paginator.next exactly as returned and stops when it is absent", async () => {
		const { api, calls } = client([
			{ code: 1, data: [{ id: 3 }, { id: 2 }], paginator: { next: { id: 2 } } },
			{ code: 1, data: [{ id: 1 }], paginator: { next: null } },
		]);
		const ids: number[] = [];
		for await (const page of api.pages<{ id: number }>(
			"product/list",
			{ status: [2] },
			2,
		))
			ids.push(...page.map((p) => p.id));
		expect(ids).toEqual([3, 2, 1]);
		expect(JSON.parse(String(calls[1].init.body)).paginator).toEqual({
			size: 2,
			next: { id: 2 },
		});
	});
	it("exchanges an access code for a token", async () => {
		const f = fakeFetch([
			{
				code: 1,
				data: {
					accessToken: "a".repeat(128),
					version: "3.0",
					expiredAt: 1785603599,
					businessId: 220244,
					depotIds: [],
					permissions: [],
				},
			},
		]);
		const token = await exchangeAccessCode({
			appId: 1,
			secretKey: "secret-123",
			accessCode: "code",
			fetch: f.fetch,
		});
		expect(token.businessId).toBe(220244);
		expect(f.calls[0].url).toBe(
			"https://pos.open.nhanh.vn/v3.0/app/getaccesstoken?appId=1",
		);
	});
	it("accepts depotIds/permissions as the JSON strings the live API returns", async () => {
		const f = fakeFetch([
			{
				code: 1,
				data: {
					accessToken: "t".repeat(64),
					expiredAt: 1785603599,
					businessId: 220244,
					depotIds: "[228219]",
					permissions: '{"pos":["productList","productInventory"],"vpage":[]}',
				},
			},
		]);
		const token = await exchangeAccessCode({
			appId: 1,
			secretKey: "secret-123",
			accessCode: "code",
			fetch: f.fetch,
		});
		expect(token.depotIds).toEqual([228219]);
		expect(token.permissions).toEqual(["productList", "productInventory"]);
	});
});

describe("Nhanh settings and token storage", () => {
	it("reports missing settings instead of falling back to fixture", () => {
		const r = readNhanhSettings({});
		expect(r.ok).toBe(false);
		if (!r.ok)
			expect(r.missing).toEqual(
				expect.arrayContaining([
					"appId",
					"businessId",
					"secretKey",
					"depotId",
					"shipConnection",
				]),
			);
	});
	it("uses the Best account the CRM uses (709) unless NHANH_CARRIER_ACCOUNTS says otherwise", () => {
		const env = {
			NHANH_APP_ID: "78607",
			NHANH_BUSINESS_ID: "220244",
			NHANH_SECRET_KEY: "secret-key",
			NHANH_DEPOT_ID: "228219",
			NHANH_SHIP_CONNECTION: "2",
		};
		const base = readNhanhSettings(env);
		expect(base.ok && base.settings.carrierAccounts).toEqual({ "26": 709 });
		const custom = readNhanhSettings({
			...env,
			NHANH_CARRIER_ACCOUNTS: "26:134, 29:708",
		});
		expect(custom.ok && custom.settings.carrierAccounts).toEqual({
			"26": 134,
			"29": 708,
		});
	});
	it("keeps the token in a private server file", async () => {
		const dir = await mkdtemp(join(tmpdir(), "nhanh-token-"));
		expect(readStoredToken(dir)).toBeNull();
		writeStoredToken(dir, {
			accessToken: "a".repeat(64),
			expiredAt: 1785603599,
			businessId: 220244,
			depotIds: [],
			permissions: [],
		});
		expect(readStoredToken(dir)?.businessId).toBe(220244);
	});
});

describe("Nhanh mapping", () => {
	const product = {
		id: 2175,
		parentId: 2100,
		code: "ECV26.002-XANH THAN-XL",
		name: "Chân váy chữ A xòe",
		status: 2,
		priceVatMode: 1,
		prices: { retail: 499000, retailVat: 0, import: 150000, avgCost: 150000 },
		images: {
			avatar: "https://cdn.example/a.jpg",
			others: ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"],
		},
		shipping: { weight: 350 },
		inventory: {
			available: 999,
			depots: [
				{ id: 228219, available: 3 },
				{ id: 9, available: 999 },
			],
		},
		attributes: [
			{ name: "Màu", value: "Xanh than" },
			{ name: "Size", value: "XL" },
		],
	};
	it("whitelists a child SKU: configured depot stock, colour/size attributes, no cost fields", () => {
		const v = mapProduct(product, 228219);
		expect(v).toMatchObject({
			sourceVariantId: 2175,
			sourceParentId: 2100,
			color: "Xanh than",
			size: "XL",
			unitPrice: 499000,
			available: 3,
			publication: "SELLABLE",
			weightGrams: 350,
		});
		expect(v.images).toEqual([
			"https://cdn.example/a.jpg",
			"https://cdn.example/b.jpg",
		]);
		expect(JSON.stringify(v)).not.toMatch(/avgCost|import|150000/);
	});
	it("prices Nhanh's default priceVatMode 2 as retail + VAT, and reviews it when VAT is unknown", () => {
		expect(
			mapProduct(
				{
					...product,
					priceVatMode: 2,
					prices: { retail: 462037, retailVat: 36963 },
				},
				228219,
			).unitPrice,
		).toBe(499000);
		expect(() =>
			mapProduct(
				{ ...product, priceVatMode: 2, prices: { retail: 462037 } },
				228219,
			),
		).toThrow(/INTEGRATION_REVIEW/);
	});
	it("never sells negative stock, hides stopped products and fails closed on an ungranted depot", () => {
		expect(
			mapProduct(
				{ ...product, inventory: { depots: [{ id: 228219, available: -12 }] } },
				228219,
			).available,
		).toBe(0);
		expect(mapProduct({ ...product, status: 3 }, 228219).publication).toBe(
			"HIDDEN",
		);
		expect(mapProduct({ ...product, status: 4 }, 228219).publication).toBe(
			"OUT_OF_STOCK",
		);
		// "Mới" (new arrival) is sold online too, by owner decision.
		expect(mapProduct({ ...product, status: 1 }, 228219).publication).toBe(
			"SELLABLE",
		);
		expect(() => mapProduct(product, 1)).toThrow(/STALE_SOURCE/);
		// Just created in Nhanh, never stocked anywhere: zero stock, not a missing permission.
		const fresh = mapProduct({ ...product, inventory: { depots: [] } }, 228219);
		expect([fresh.available, fresh.publication]).toEqual([0, "SELLABLE"]);
	});
	it("maps every documented order status and sends unknown ones to review", () => {
		expect(publicOrderStatus(54)).toBe("AwaitingConfirmation");
		expect(publicOrderStatus(56)).toBe("Preparing");
		expect(publicOrderStatus(43)).toBe("AwaitingPickup");
		expect(publicOrderStatus(61)).toBe("DeliveryIssue");
		expect(publicOrderStatus(73)).toBe("ProcessingReview");
		expect(publicOrderStatus(999)).toBe("ProcessingReview");
	});
	it("turns shipping/fee rows into server-held carrier payloads and applies freeship to the customer fee", () => {
		const rows = [
			{
				carrier: {
					id: 26,
					accountId: 11,
					accountName: "Best 1",
					shopId: "808957",
				},
				service: { id: 0, name: "Chuẩn", code: "STD" },
				shipFee: 18000,
				codFee: 0,
				customerShipFee: 30000,
			},
			{
				carrier: { id: 29, accountId: null },
				service: { name: "SPX", code: "SPX" },
				customerShipFee: 30000,
			},
		];
		const shop = carrierChoices(rows, {
			connection: 2,
			merchandiseTotal: 499000,
			freeShipThreshold: 500000,
		});
		expect(shop).toEqual([
			{
				carrierId: 26,
				serviceName: "Chuẩn",
				customerFee: 30000,
				carrier: {
					sendCarrierType: 2,
					id: 26,
					serviceCode: "STD",
					accountId: 11,
					shopId: 808957,
				},
			},
		]);
		expect(
			carrierChoices(rows, {
				connection: 2,
				merchandiseTotal: 500000,
				freeShipThreshold: 500000,
			})[0].customerFee,
		).toBe(0);
		const nhanh = carrierChoices(
			[
				{
					carrier: { id: 2 },
					service: { id: 5, name: "Nhanh" },
					customerShipFee: 30000,
				},
			],
			{ connection: 1, merchandiseTotal: 1, freeShipThreshold: null },
		);
		expect(nhanh[0].carrier).toEqual({
			sendCarrierType: 1,
			id: 2,
			serviceId: 5,
		});
	});
	it("reads order/add and order projections without trusting missing fields", () => {
		expect(parseOrderAdd({ id: 123, trackingUrl: "https://x" })).toEqual({
			sourceOrderId: 123,
			trackingUrl: "https://x",
		});
		expect(() => parseOrderAdd({})).toThrow(/INVALID_SOURCE_ORDER/);
		const p = mapOrderProjection({
			info: { id: 123, status: 60, updatedAt: 1700000000 },
			channel: { appOrderId: "WEB-1" },
			carrier: { name: "SPX", carrierCode: "SPX1", deliveryAt: 1700000000 },
		});
		expect(p).toMatchObject({
			status: "Delivered",
			appOrderId: "WEB-1",
			carrierCode: "SPX1",
			deliveredAt: "2023-11-14T22:13:20.000Z",
		});
	});
	it("keeps a tracking link only when it is https; anything else shows no link", () => {
		const bad = [
			"javascript:alert(1)",
			"JavaScript:alert(1)",
			"http://nhanh.vn/t/1",
			"data:text/html,<script>alert(1)</script>",
			"//evil.test/x",
			"/orders/1",
			"",
			42,
			null,
			undefined,
		];
		for (const url of bad) {
			expect(httpsUrl(url)).toBeNull();
			expect(parseOrderAdd({ id: 1, trackingUrl: url }).trackingUrl).toBeNull();
			expect(
				mapOrderProjection({ info: { id: 1, status: 54, trackingUrl: url } })
					.trackingUrl,
			).toBeNull();
			expect(orderSchema.shape.trackingUrl.parse(url)).toBeUndefined();
		}
		const good = "https://nhanh.vn/order/tracking?id=9001";
		expect(httpsUrl(good)).toBe(good);
		expect(
			mapOrderProjection({ info: { id: 1, status: 54, trackingUrl: good } })
				.trackingUrl,
		).toBe(good);
		expect(orderSchema.shape.trackingUrl.parse(good)).toBe(good);
	});
});

describe("Nhanh webhooks", () => {
	const post = (body: unknown, token = "v".repeat(32)) =>
		new Request("https://shop.test/integrations/nhanh/webhook", {
			method: "POST",
			headers: { Authorization: token, "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
	it("is absent until configured and rejects a wrong token or business", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "nhanh-hook-"));
		expect(
			(
				await receiveWebhook(post({ event: "orderAdd" }), {
					token: null,
					businessId: 1,
					dataDir,
				})
			).status,
		).toBe(404);
		const cfg = { token: "v".repeat(32), businessId: 220244, dataDir };
		expect(
			(
				await receiveWebhook(
					post({ event: "orderAdd", businessId: 220244 }, "w".repeat(32)),
					cfg,
				)
			).status,
		).toBe(401);
		expect(
			(
				await receiveWebhook(
					post({ event: "orderAdd", businessId: 1, data: {} }),
					cfg,
				)
			).status,
		).toBe(403);
		expect(
			(await receiveWebhook(post({ event: "webhooksEnabled" }), cfg)).status,
		).toBe(200);
	});
	it("stores events once and answers retries as duplicates", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "nhanh-hook-"));
		const cfg = { token: "v".repeat(32), businessId: 220244, dataDir };
		const body = {
			event: "inventoryChange",
			businessId: 220244,
			data: [{ id: 2175, available: 2 }],
		};
		expect(await receiveWebhook(post(body), cfg)).toMatchObject({
			status: 200,
			duplicate: false,
		});
		expect(await receiveWebhook(post(body), cfg)).toMatchObject({
			status: 200,
			duplicate: true,
		});
		expect(pendingWebhooks(dataDir)).toHaveLength(1);
	});
	it("keeps an identical body sent after the retry window: stock can return to a value it had before", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "nhanh-hook-"));
		let at = Date.parse("2026-10-28T19:47:58+07:00");
		const cfg = {
			token: "v".repeat(32),
			businessId: 220244,
			dataDir,
			now: () => at,
		};
		const body = (available: number) => ({
			event: "inventoryChange",
			businessId: 220244,
			data: [{ id: 2175, available }],
		});
		await receiveWebhook(post(body(1)), cfg);
		at += 10_000;
		expect(await receiveWebhook(post(body(1)), cfg)).toMatchObject({
			duplicate: true,
		});
		at += 5 * 60_000;
		await receiveWebhook(post(body(0)), cfg);
		at += 5 * 60_000;
		expect(await receiveWebhook(post(body(1)), cfg)).toMatchObject({
			duplicate: false,
		});
		expect(
			pendingWebhooks(dataDir).map(
				(r) => JSON.parse(r.payload).data[0].available,
			),
		).toEqual([1, 0, 1]);
	});
	it("never stores orders from other channels and clears payloads once applied", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "nhanh-hook-"));
		const cfg = { token: "v".repeat(32), businessId: 220244, dataDir };
		const order = (appOrderId: string | undefined) => ({
			event: "orderUpdate",
			businessId: 220244,
			data: {
				info: { id: 1, status: 59 },
				shippingAddress: { name: "Khách Live", mobile: "0900000000" },
				...(appOrderId ? { channel: { appOrderId } } : {}),
			},
		});
		expect(await receiveWebhook(post(order(undefined)), cfg)).toMatchObject({
			status: 200,
			ignored: true,
		});
		expect(await receiveWebhook(post(order("SHOPEE-123")), cfg)).toMatchObject({
			status: 200,
			ignored: true,
		});
		expect(pendingWebhooks(dataDir)).toHaveLength(0);
		await receiveWebhook(post(order("ELIMAZ-abc")), cfg);
		const [row] = pendingWebhooks(dataDir);
		expect(row.payload).toContain("ELIMAZ-abc");
		markWebhook(dataDir, row.id);
		expect(purgeWebhooks(dataDir)).toMatchObject({ removed: 0, cleared: 0 });
		// Retries of an applied event still dedupe after its payload is gone.
		expect(await receiveWebhook(post(order("ELIMAZ-abc")), cfg)).toMatchObject({
			duplicate: true,
		});
		expect(
			purgeWebhooks(dataDir, Date.now() + 8 * 24 * 3600_000),
		).toMatchObject({ expired: 1 });
	});
});
