import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCommerce } from "../src/server/commerce/service";
import { createNhanhClient } from "../src/server/nhanh/client";
import {
	type NhanhSettings,
	writeStoredToken,
} from "../src/server/nhanh/config";
import { createNhanhStore } from "../src/server/nhanh/store";
import {
	processWebhooks,
	refreshInBackground,
	syncCatalog,
} from "../src/server/nhanh/sync";
import { receiveWebhook } from "../src/server/nhanh/webhook";

// A fake Nhanh POS v3 answering the documented shapes. No request leaves the process.
type Handler = (body: Record<string, unknown>) => unknown;
function fakeNhanh(overrides: Partial<Record<string, Handler>> = {}) {
	const calls: { path: string; body: Record<string, unknown> }[] = [];
	const routes: Record<string, Handler> = {
		"product/category": () => ({
			code: 1,
			data: [
				{ id: 10, parentId: 0, name: "Chân váy nữ", status: 1 },
				{ id: 11, parentId: 0, name: "Áo vest nữ", status: 2 },
			],
		}),
		"business/depot": () => ({
			code: 1,
			data: [
				{
					id: 228219,
					name: "Elimaz",
					locationV2: { cityId: 1, wardId: 11, address: "Kho" },
				},
			],
		}),
		"product/list": () => ({
			code: 1,
			data: [
				{
					id: 2100,
					parentId: -2,
					name: "Chân váy chữ A xòe",
					code: "ECV26.002",
					categoryId: 10,
					status: 2,
					createdAt: 1792589446,
					images: { avatar: "https://pos.nvncdn.com/a.jpg" },
					prices: { retail: 0 },
					inventory: { depots: [] },
				},
				child(2175, "Xanh than", "XL", 3, 2),
				child(2176, "Đen", "M", -12, 2),
				child(2177, "Đen", "L", 9, 3),
			],
			paginator: { next: null },
		}),
		"product/inventory": () => ({
			code: 1,
			data: [
				{
					productId: 2175,
					inventory: { depots: [{ id: 228219, available: 2 }] },
				},
			],
			paginator: { next: null },
		}),
		"shipping/location": (b) => {
			const f = b.filters as { type: string; parentId?: number };
			return {
				code: 1,
				data:
					f.type === "CITY"
						? [{ id: 1, name: "Hà Nội" }]
						: [{ id: 11, name: "Phường Ô Chợ Dừa" }],
			};
		},
		// Like Nhanh type 2: one carrier per call; carriers without a shop account are refused.
		"shipping/fee": (b) => {
			const id = (b.filters as { carrier?: { id?: number } }).carrier?.id;
			if (id === 29)
				return {
					code: 1,
					data: [
						{
							carrier: { id: 29, accountId: 708, accountName: "SPX" },
							service: {
								id: 0,
								name: "Giao tiêu chuẩn",
								code: "DefaultService",
							},
							shipFee: 12000,
							customerShipFee: 25000,
						},
					],
				};
			if (id !== 26)
				return {
					code: 0,
					messages: ["Doanh nghiệp không có cấu hình kết nối riêng"],
				};
			return {
				code: 1,
				data: [
					{
						carrier: {
							id: 26,
							accountId: 5,
							accountName: "Best",
							shopId: "77",
						},
						service: { id: 0, name: "Chuẩn", code: "STD" },
						shipFee: 20000,
						customerShipFee: 30000,
					},
				],
			};
		},
		"order/add": () => ({
			code: 1,
			data: { id: 9001, trackingUrl: "https://nhanh.vn/t/9001" },
		}),
		"order/list": () => ({ code: 1, data: [], paginator: { next: null } }),
		"product/detail": () => ({
			code: 1,
			data: {
				id: 2100,
				description:
					"<p>Chất liệu Tằm Mỹ&nbsp;mềm mại</p><p>Form xòe &amp; rủ<script>alert(1)</script></p>",
				content: "",
			},
		}),
		...overrides,
	};
	const fakeFetch = (async (url: string, init: RequestInit) => {
		const path = new URL(url).pathname.replace("/v3.0/", "");
		const body = JSON.parse(String(init.body ?? "{}"));
		calls.push({ path, body });
		const handler = routes[path];
		if (!handler) throw new Error("unexpected path " + path);
		const result = handler(body);
		if (result instanceof Error) throw result;
		// Like Nhanh, a read by ids returns only those ids (that still exist).
		const wanted = (body.filters as { ids?: number[] } | undefined)?.ids;
		if (
			wanted &&
			(path === "product/list" || path === "order/list") &&
			Array.isArray((result as { data?: unknown }).data)
		) {
			const r = result as { data: Record<string, unknown>[] };
			r.data = r.data.filter((row) =>
				wanted.includes(
					Number(
						path === "order/list"
							? (row.info as { id?: number } | undefined)?.id
							: row.id,
					),
				),
			);
		}
		return new Response(JSON.stringify(result), {
			headers: { "Content-Type": "application/json" },
		});
	}) as typeof fetch;
	return { fetch: fakeFetch, calls, routes };
}
function child(
	id: number,
	color: string,
	size: string,
	available: number,
	status: number,
) {
	return {
		id,
		parentId: 2100,
		code: `ECV26.002-${color}-${size}`,
		name: "Chân váy chữ A xòe",
		status,
		categoryId: 10,
		priceVatMode: 2,
		prices: { retail: 462037, retailVat: 36963, avgCost: 150000 },
		shipping: { weight: 350 },
		inventory: { depots: [{ id: 228219, available }] },
		attributes: [
			{ name: "Màu", value: color },
			{ name: "Size", value: size },
		],
	};
}
async function setup(
	overrides: Partial<Record<string, Handler>> = {},
	options: {
		token?: boolean;
		freeShipThreshold?: number | null;
		readOnly?: boolean;
		dryRunOrders?: boolean;
		carrierAccounts?: Record<string, number>;
	} = {},
) {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-nhanh-"));
	const settings: NhanhSettings = {
		appId: 1,
		businessId: 220244,
		secretKey: "secret-key",
		depotId: 228219,
		shipConnection: 2,
		locationVersion: "v2",
		sourceName: "Website",
		freeShipThreshold: options.freeShipThreshold ?? 500000,
		webhookToken: null,
		flashPriceListIds: [],
		baseUrl: "https://pos.open.nhanh.vn",
		readOnly: options.readOnly ?? false,
		...(options.dryRunOrders ? { dryRunOrders: true } : {}),
		...(options.carrierAccounts
			? { carrierAccounts: options.carrierAccounts }
			: {}),
		dataDir,
	};
	const fake = fakeNhanh(overrides);
	if (options.token !== false) {
		writeStoredToken(dataDir, {
			accessToken: "a".repeat(64),
			expiredAt: Math.floor(Date.now() / 1000) + 86400,
			businessId: 220244,
			depotIds: [],
			permissions: [],
		});
		await syncCatalog(
			createNhanhClient({
				appId: 1,
				businessId: 220244,
				accessToken: "a".repeat(64),
				fetch: fake.fetch,
			}),
			settings,
			createNhanhStore(dataDir),
		);
	}
	const api = () =>
		createCommerce({
			mode: "nhanh",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir,
			nhanh: settings,
			nhanhFetch: fake.fetch,
		});
	return { api, fake, dataDir, settings };
}
const clientFor = (fake: { fetch: typeof fetch }) =>
	createNhanhClient({
		appId: 1,
		businessId: 220244,
		accessToken: "a".repeat(64),
		fetch: fake.fetch,
	});
const recipient = {
	name: "Khách thử",
	mobile: "0900000000",
	address: "170 La Thành",
	cityId: 1,
	wardId: 11,
	locationVersion: "v2" as const,
};

async function quoteFor(api: ReturnType<typeof createCommerce>, quantity = 1) {
	await api.addresses();
	await api.addresses(1);
	const lines = [{ variantId: "nhanh-2175", quantity }];
	const options = await api.shippingOptions("owner", { lines, recipient });
	return api.quote("owner", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
	});
}

describe("COMMERCE_MODE=nhanh", () => {
	it("serves the synced catalog: child SKUs by colour/size, VAT-inclusive price, stock from inventory, stopped SKUs hidden", async () => {
		const { api } = await setup();
		const c = api();
		const [p] = c.catalog().items;
		expect(p).toMatchObject({
			name: "Chân váy chữ A xòe",
			code: "ECV26.002",
			categoryId: "nhanh-cat-10",
			mediaStatus: "AVAILABLE",
			listedAt: new Date(1792589446000).toISOString(),
		});
		expect(p.variants).toEqual([
			{
				id: "nhanh-2175",
				color: "Xanh than",
				size: "XL",
				unitPrice: 499000,
				available: 2,
				// The Nhanh SKU, shown as "Mã" once colour and size are chosen.
				sku: "ECV26.002-Xanh than-XL",
			},
			{
				id: "nhanh-2176",
				color: "Đen",
				size: "M",
				unitPrice: 499000,
				available: 0,
				sku: "ECV26.002-Đen-M",
			},
		]);
		// Names come from Nhanh; a category with nothing on sale (even a paused one) is "Sắp ra mắt".
		expect(c.categories()).toEqual([
			{ id: "nhanh-cat-10", name: "Chân váy nữ" },
		]);
		expect(c.upcomingCategories()).toEqual([
			{ id: "nhanh-cat-11", name: "Áo vest nữ" },
		]);
		expect(c.product(p.slug).id).toBe(p.id);
		expect(JSON.stringify(c.catalog())).not.toMatch(/avgCost|150000|462037/);
	});
	it("rescans the whole catalog once after an upgrade so older models get their creation date, then goes incremental", async () => {
		const { fake, dataDir, settings } = await setup();
		const store = createNhanhStore(dataDir);
		const client = createNhanhClient({
			appId: 1,
			businessId: 220244,
			accessToken: "a".repeat(64),
			fetch: fake.fetch,
		});
		const lastScan = () =>
			fake.calls.filter((c) => c.path === "product/list").at(-1)?.body
				.filters as Record<string, unknown> | undefined;
		await syncCatalog(client, settings, store);
		expect(lastScan()).toHaveProperty("updatedAtFrom");
		store.setState("catalogSchema", "1");
		await syncCatalog(client, settings, store);
		expect(lastScan()?.updatedAtFrom).toBeUndefined();
	});
	it("is unavailable without a token or before the first sync, and never falls back to fixture data", async () => {
		const { api } = await setup({}, { token: false });
		expect(() => api()).toThrow(/CRM_UNAVAILABLE/);
	});
	it("quotes Nhanh's customer fee per service and keeps carrier account data on the server", async () => {
		const { api, fake } = await setup();
		const c = api();
		const options = await (async () => {
			await c.addresses();
			await c.addresses(1);
			return c.shippingOptions("owner", {
				lines: [{ variantId: "nhanh-2175", quantity: 1 }],
				recipient,
			});
		})();
		// No CRM usage and no preferred carriers: every carrier the shop has an account for.
		expect(options.options.map((o) => o.carrierName)).toEqual([
			"Best Express",
			"SPX",
		]);
		expect(options.options[0]).toMatchObject({
			carrierName: "Best Express",
			serviceName: "Chuẩn",
			customerFee: 30000,
		});
		expect(JSON.stringify(options)).not.toMatch(/accountId|"77"|shopId/);
		const fee = fake.calls.find((x) => x.path === "shipping/fee")?.body
			.filters as Record<string, unknown>;
		expect(fee).toMatchObject({
			type: 2,
			depotId: 228219,
			shippingWeight: 350,
			price: 499000,
		});
		// Type 2 needs carrier.id: one quote per carrier.
		expect(
			fake.calls
				.filter((x) => x.path === "shipping/fee")
				.every(
					(x) =>
						typeof (x.body.filters as { carrier?: { id?: number } }).carrier
							?.id === "number",
				),
		).toBe(true);
	});
	it("quotes with the carrier account the CRM uses when a carrier has several", async () => {
		const best = (accountId: number, fee: number) => ({
			carrier: { id: 26, accountId, accountName: `BEST_${accountId}` },
			service: { id: 0, name: "Giao Nhanh", code: "12490" },
			shipFee: 19000,
			customerShipFee: fee,
		});
		const { api, fake } = await setup(
			{
				"shipping/fee": (b) =>
					(b.filters as { carrier: { id: number } }).carrier.id === 26
						? {
								code: 1,
								data: [best(134, 31000), best(709, 30000), best(173, 32000)],
							}
						: {
								code: 0,
								messages: ["Doanh nghiệp không có cấu hình kết nối riêng"],
							},
			},
			{ carrierAccounts: { "26": 709 } },
		);
		const c = api();
		await c.addresses();
		await c.addresses(1);
		const options = await c.shippingOptions("owner", {
			lines: [{ variantId: "nhanh-2175", quantity: 1 }],
			recipient,
		});
		expect(options.options).toEqual([
			expect.objectContaining({
				carrierName: "Best Express",
				customerFee: 30000,
			}),
		]);
		expect(JSON.stringify(options)).not.toMatch(/709|accountId/);
		expect(fake.calls.some((x) => x.path === "shipping/fee")).toBe(true);
	});
	it("follows the carrier and service the CRM's own recent orders use (CRM is the source of truth)", async () => {
		const crmOrder = (id: number, code: string) => ({
			info: { id: 1 },
			carrier: { id, sendCarrierType: 2, service: { id: 0, code } },
		});
		const { api, fake } = await setup({
			"order/list": () => ({
				code: 1,
				data: [
					crmOrder(29, "DefaultService"),
					crmOrder(29, "DefaultService"),
					crmOrder(26, "STD"),
					{ carrier: { id: 12, sendCarrierType: 1, service: { id: 0 } } },
				],
				paginator: { next: null },
			}),
		});
		const c = api();
		await c.addresses();
		await c.addresses(1);
		const options = await c.shippingOptions("owner", {
			lines: [{ variantId: "nhanh-2175", quantity: 1 }],
			recipient,
		});
		// Owner 05/11 ("đơn vị vận chuyển là 3 bên, sao chỉ hiển thị 1"): every carrier the CRM uses, with its own
		// service, the most used one first (SPX 2 orders, then Best 1); the type 1 price-list order is ignored.
		expect(options.options.map((o) => o.carrierName)).toHaveLength(2);
		expect(options.options[0]).toMatchObject({
			carrierName: "SPX",
			serviceName: "Giao tiêu chuẩn",
			customerFee: 25000,
		});
		expect(options.options[1].carrierName).not.toBe("SPX");
		const asked = fake.calls
			.filter((x) => x.path === "shipping/fee")
			.map((x) => (x.body.filters as { carrier: { id: number } }).carrier.id);
		expect(asked.sort()).toEqual([26, 29]);
	});
	it("applies freeship at the configured threshold", async () => {
		const { api } = await setup({}, { freeShipThreshold: 400000 });
		const q = await quoteFor(api());
		expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 0 });
		expect(q.payableTotal).toBe(499000);
	});
	describe("live stock at checkout", () => {
		// product/inventory: the catalog sync asks by depot (snapshot: 2 left); checkout asks by ids (live answer).
		const inventory =
			(live: (calls: number) => number | Error) =>
			(b: Record<string, unknown>) => {
				const f = b.filters as { ids?: number[] };
				const available = f.ids ? live(0) : 2;
				if (available instanceof Error) throw available;
				return {
					code: 1,
					data: [
						{
							productId: 2175,
							inventory: { depots: [{ id: 228219, available }] },
						},
					],
					paginator: { next: null },
				};
			};
		async function quoteAs(
			c: ReturnType<typeof createCommerce>,
			owner: string,
			quantity = 1,
		) {
			await c.addresses();
			await c.addresses(1);
			const lines = [{ variantId: "nhanh-2175", quantity }];
			const options = await c.shippingOptions(owner, { lines, recipient });
			return c.quote(owner, {
				lines,
				recipient,
				shippingOptionRef: options.options[0].ref,
			});
		}
		const checkoutAs = (
			c: ReturnType<typeof createCommerce>,
			owner: string,
			quoteId: string,
			key: string,
		) => c.checkout(owner, { quoteId, quoteVersion: 1, idempotencyKey: key });

		it("refuses when Nhanh has less than ordered (sold at the shop meanwhile) and corrects the web stock", async () => {
			const { api, fake } = await setup({
				"product/inventory": inventory(() => 0),
			});
			const c = api();
			const q = await quoteAs(c, "owner");
			await expect(
				checkoutAs(c, "owner", q.id, "live-stock-checkout-key-1"),
			).rejects.toMatchObject({ code: "INSUFFICIENT_AVAILABLE" });
			expect(fake.calls.some((x) => x.path === "order/add")).toBe(false);
			expect(
				api()
					.catalog({})
					.items[0].variants.find((v) => v.id === "nhanh-2175")?.available,
			).toBe(0);
		});
		it("fails closed when Nhanh stock cannot be read: no order is sent", async () => {
			const { api, fake } = await setup({
				"product/inventory": (b) => {
					if ((b.filters as { ids?: number[] }).ids)
						return { code: 0, errorCode: "ERR_500", messages: ["down"] };
					return inventory(() => 2)(b);
				},
			});
			const c = api();
			const q = await quoteAs(c, "owner");
			await expect(
				checkoutAs(c, "owner", q.id, "live-stock-checkout-key-2"),
			).rejects.toMatchObject({ code: "STOCK_CHECK_UNAVAILABLE" });
			expect(fake.calls.some((x) => x.path === "order/add")).toBe(false);
		});
		it("answers a retry of a started order from its record even while Nhanh stock cannot be read", async () => {
			let down = false,
				left = 2;
			const { api, fake } = await setup({
				"product/inventory": (b) =>
					down && (b.filters as { ids?: number[] }).ids
						? { code: 0, errorCode: "ERR_500", messages: ["down"] }
						: inventory(() => left)(b),
			});
			const c = api();
			const q = await quoteAs(c, "owner");
			const first = await checkoutAs(c, "owner", q.id, "started-order-key-1");
			// Sold out since (another shopper's check brings the web stock to 0), then Nhanh stops answering.
			left = 0;
			const other = await quoteAs(c, "owner-b");
			await expect(
				checkoutAs(c, "owner-b", other.id, "started-order-key-b"),
			).rejects.toMatchObject({ code: "INSUFFICIENT_AVAILABLE" });
			down = true;
			// Only STOCK_CHECK_UNAVAILABLE for orders never started: the shopper's retry is safe to treat as "not sent".
			await expect(
				checkoutAs(c, "owner", q.id, "started-order-key-1"),
			).resolves.toMatchObject({ intentRef: first.intentRef });
			expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		});
		it("resumeOnly never starts an order: the cart changed since the request was sent", async () => {
			const { api, fake } = await setup({
				"product/inventory": inventory(() => 2),
			});
			const c = api();
			const q = await quoteAs(c, "owner", 2);
			const calls = fake.calls.length;
			await expect(
				c.checkout("owner", {
					quoteId: q.id,
					quoteVersion: 1,
					idempotencyKey: "resume-only-key-1",
					resumeOnly: true,
				}),
			).rejects.toMatchObject({ code: "NOT_STARTED" });
			expect(fake.calls.slice(calls).map((x) => x.path)).toEqual([]);
			// A request that did start is still answered.
			const first = await checkoutAs(c, "owner", q.id, "resume-only-key-2");
			await expect(
				c.checkout("owner", {
					quoteId: q.id,
					quoteVersion: 1,
					idempotencyKey: "resume-only-key-2",
					resumeOnly: true,
				}),
			).resolves.toMatchObject({ intentRef: first.intentRef });
			expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		});
		it("sells the last unit once when two shoppers check out at the same time", async () => {
			let left = 1;
			const { api, fake } = await setup({
				"product/inventory": inventory(() => left),
				"order/add": () => {
					left -= 1; // Nhanh holds stock for a new order immediately
					return {
						code: 1,
						data: { id: 9001 + left, trackingUrl: "https://nhanh.vn/t/1" },
					};
				},
			});
			const c = api();
			const [qa, qb] = [
				await quoteAs(c, "owner-a"),
				await quoteAs(c, "owner-b"),
			];
			const results = await Promise.allSettled([
				checkoutAs(c, "owner-a", qa.id, "race-checkout-key-a1"),
				checkoutAs(c, "owner-b", qb.id, "race-checkout-key-b1"),
			]);
			expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
			const lost = results.find(
				(r) => r.status === "rejected",
			) as PromiseRejectedResult;
			expect(lost.reason).toMatchObject({ code: "INSUFFICIENT_AVAILABLE" });
			expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		});
		it("lets a restocked item through even if the web snapshot still says sold out", async () => {
			const { api, fake, dataDir } = await setup({
				"product/inventory": inventory(() => 2),
			});
			const c = api();
			const q = await quoteAs(c, "owner", 2);
			// The snapshot falls behind (shows 0) while Nhanh really has 2 again after a restock.
			createNhanhStore(dataDir).setAvailable(
				[{ id: 2175, available: 0 }],
				Date.now(),
			);
			const r = await checkoutAs(c, "owner", q.id, "restock-checkout-key-1");
			expect(r).toMatchObject({ status: "ACCEPTED" });
			expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		});
		it("does not check stock again when the same order is retried", async () => {
			const { api, fake } = await setup({
				"product/inventory": inventory(() => 2),
			});
			const c = api();
			const q = await quoteAs(c, "owner");
			const first = await checkoutAs(c, "owner", q.id, "retry-checkout-key-1");
			const checks = fake.calls.filter(
				(x) =>
					x.path === "product/inventory" &&
					(x.body.filters as { ids?: number[] }).ids,
			).length;
			expect(
				await checkoutAs(c, "owner", q.id, "retry-checkout-key-1"),
			).toEqual(first);
			expect(
				fake.calls.filter(
					(x) =>
						x.path === "product/inventory" &&
						(x.body.filters as { ids?: number[] }).ids,
				),
			).toHaveLength(checks);
			expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		});
	});
	it("serves the catalog from memory but sees writes made by another process at once", async () => {
		const { api, dataDir } = await setup();
		const first = api().catalog({}).items;
		expect(first.length).toBeGreaterThan(0);
		// Another connection (second container, restore script) hides every variant directly in SQLite.
		const other = new Database(join(dataDir, "nhanh.sqlite"));
		other
			.prepare(
				"UPDATE nhanh_variants SET payload=json_set(payload,'$.publication','HIDDEN')",
			)
			.run();
		other.close();
		expect(api().catalog({}).items).toHaveLength(0);
	});
	it("shows the Nhanh product/detail description as plain paragraphs (read-only, no HTML)", async () => {
		const { api, fake } = await setup();
		const p = api().catalog({}).items[0];
		expect(p.description).toEqual([
			"Chất liệu Tằm Mỹ mềm mại",
			"Form xòe & rủ",
		]);
		const detail = fake.calls.filter((x) => x.path === "product/detail");
		expect(detail).toEqual([
			{ path: "product/detail", body: { filters: { id: 2100 } } },
		]);
	});
	it("stops serving and checkout when the stored token has expired (owner must grant again)", async () => {
		const { api, dataDir } = await setup();
		writeStoredToken(dataDir, {
			accessToken: "a".repeat(64),
			expiredAt: Math.floor(Date.now() / 1000) - 60,
			businessId: 220244,
			depotIds: [],
			permissions: [],
		});
		expect(() => api()).toThrow(/CRM_UNAVAILABLE/);
	});
	it("read-only trial (NHANH_READ_ONLY=1) serves the catalog but pauses checkout and never calls order/add", async () => {
		const { api, fake } = await setup({}, { readOnly: true });
		const c = api();
		expect(c.catalog({}).items.length).toBeGreaterThan(0);
		const q = await quoteFor(c);
		await expect(
			c.checkout("owner", {
				quoteId: q.id,
				quoteVersion: 1,
				idempotencyKey: "nhanh-readonly-key-1",
			}),
		).rejects.toMatchObject({ code: "CHECKOUT_PAUSED" });
		expect(fake.calls.some((x) => x.path === "order/add")).toBe(false);
		await expect(
			createNhanhClient({
				appId: 1,
				businessId: 220244,
				accessToken: "a".repeat(64),
				fetch: fake.fetch,
				readOnly: true,
			}).call("order/add", {}),
		).rejects.toMatchObject({ code: "NHANH_READ_ONLY" });
		expect(fake.calls.some((x) => x.path === "order/add")).toBe(false);
	});
	it("dry run (NHANH_READ_ONLY=1 + NHANH_DRY_RUN_ORDERS=1) saves the exact order/add body locally and never sends it", async () => {
		const { api, fake, dataDir } = await setup(
			{},
			{ readOnly: true, dryRunOrders: true },
		);
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-dryrun-key-1",
		});
		expect(r).toMatchObject({ status: "ACCEPTED", source: "nhanh" });
		expect(fake.calls.some((x) => x.path === "order/add")).toBe(false);
		const saved = JSON.parse(
			readFileSync(
				join(dataDir, "nhanh-dry-run", r.orderRef + ".json"),
				"utf8",
			),
		);
		expect(saved).toMatchObject({ appOrderId: r.orderRef, sentToNhanh: false });
		expect(saved.payload.channel).toEqual({
			appOrderId: r.orderRef,
			sourceName: "Website",
		});
		expect(saved.payload.info).toMatchObject({ status: 54, depotId: 228219 });
		expect(saved.payload.products).toEqual([
			{ id: 2175, quantity: 1, price: 499000, priceVatMode: 1 },
		]);
		expect(saved.summary.lines[0]).toMatchObject({
			nhanhProductId: 2175,
			name: "Chân váy chữ A xòe",
			color: "Xanh than",
			size: "XL",
			quantity: 1,
		});
		// The order page still opens for the customer.
		expect((await c.order("owner", r.orderRef!)).publicRef).toBe(r.orderRef);
	});
	it("creates one source order with a fixed appOrderId, status 54, no auto-send and no payment", async () => {
		const { api, fake } = await setup();
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-1",
		});
		expect(r).toMatchObject({ status: "ACCEPTED", source: "nhanh" });
		const sent = fake.calls.filter((x) => x.path === "order/add");
		expect(sent).toHaveLength(1);
		const body = sent[0].body as Record<string, any>;
		expect(body.channel.appOrderId).toBe(r.orderRef);
		expect(body.info).toMatchObject({ type: 1, status: 54, depotId: 228219 });
		expect(body.carrier).toMatchObject({
			sendCarrierType: 2,
			id: 26,
			serviceCode: "STD",
			accountId: 5,
			shopId: 77,
			customerShipFee: 30000,
		});
		expect(body.carrier).not.toHaveProperty("autoSend");
		expect(body).not.toHaveProperty("payment");
		expect(body.products).toEqual([
			{ id: 2175, quantity: 1, price: 499000, priceVatMode: 1 },
		]);
		expect((await c.order("owner", r.orderRef as string)).source).toBe("nhanh");
		const again = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-1",
		});
		expect(again.orderRef).toBe(r.orderRef);
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
	});
	it("keeps a lost order/add response PROCESSING and recovers it from order/list without sending again", async () => {
		let appOrderId = "";
		const { api, fake } = await setup({
			"order/add": (b) => {
				appOrderId = (b.channel as { appOrderId: string }).appOrderId;
				return new Error("socket hang up");
			},
			"order/list": () => ({
				code: 1,
				data: [{ info: { id: 9002, status: 54 }, channel: { appOrderId } }],
				paginator: { next: null },
			}),
		});
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-2",
		});
		expect(r.status).toBe("PROCESSING");
		await expect(c.order("owner", appOrderId)).rejects.toThrow(/NOT_FOUND/);
		const recovered = await c.intent("owner", r.intentRef);
		expect(recovered).toMatchObject({
			status: "ACCEPTED",
			orderRef: appOrderId,
		});
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		expect((await c.order("owner", appOrderId)).publicRef).toBe(appOrderId);
	});
	it("turns a definite source rejection into requote and never resends it under the same key", async () => {
		const { api, fake } = await setup({
			"order/add": () => ({
				code: 0,
				errorCode: "ERR_INVALID_FORM_FIELDS",
				messages: { "products.0.id": "invalid" },
			}),
		});
		const c = api();
		const q = await quoteFor(c);
		const body = {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-3",
		};
		await expect(c.checkout("owner", body)).rejects.toThrow(/REQUOTE_REQUIRED/);
		await expect(c.checkout("owner", body)).rejects.toThrow(/REQUOTE_REQUIRED/);
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
	});
	it("a rate-limited order/add says no order was made and a fresh quote can still order", async () => {
		let adds = 0;
		const { api, fake } = await setup({
			"order/add": () =>
				++adds === 1
					? {
							code: 0,
							errorCode: "ERR_429",
							data: { unlockedAt: Math.floor(Date.now() / 1000) - 1 },
						}
					: { code: 1, data: { id: 9003 } },
		});
		const c = api();
		const q = await quoteFor(c);
		const body = {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-429",
		};
		await expect(c.checkout("owner", body)).rejects.toMatchObject({
			code: "ORDER_NOT_CREATED",
		});
		// The same key keeps that answer and is never resent.
		await expect(c.checkout("owner", body)).rejects.toMatchObject({
			code: "ORDER_NOT_CREATED",
		});
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		const again = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: again.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-429b",
		});
		expect(r.status).toBe("ACCEPTED");
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(2);
	});
	it("resends a lost order once after two minutes with the same appOrderId when order/list still has nothing", async () => {
		const ids: string[] = [];
		const { api, fake } = await setup({
			"order/add": (b) => {
				ids.push((b.channel as { appOrderId: string }).appOrderId);
				return ids.length === 1
					? new Error("socket hang up")
					: { code: 1, data: { id: 9004 } };
			},
		});
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-resend",
		});
		expect(r.status).toBe("PROCESSING");
		// Under two minutes: wait, never resend.
		expect((await c.intent("owner", r.intentRef)).status).toBe("PROCESSING");
		expect(ids).toHaveLength(1);
		const now = Date.now();
		vi.spyOn(Date, "now").mockReturnValue(now + 121_000);
		try {
			expect(await c.intent("owner", r.intentRef)).toMatchObject({
				status: "ACCEPTED",
			});
		} finally {
			vi.restoreAllMocks();
		}
		expect(ids).toHaveLength(2);
		expect(ids[1]).toBe(ids[0]);
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(2);
	});
	it("never resends a lost order a second time, even when the resend is lost too", async () => {
		const { api, fake } = await setup({
			"order/add": () => new Error("socket hang up"),
		});
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-resend-2",
		});
		const now = Date.now();
		try {
			for (const later of [121_000, 300_000, 3_600_000]) {
				vi.spyOn(Date, "now").mockReturnValue(now + later);
				expect((await c.intent("owner", r.intentRef)).status).toBe(
					"PROCESSING",
				);
			}
		} finally {
			vi.restoreAllMocks();
		}
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(2);
	});
	it("settles a lost order in the background after the shopper left, and alerts staff once if it stays unsettled", async () => {
		let appOrderId = "";
		let listed = false;
		const { api } = await setup({
			"order/add": (b) => {
				appOrderId = (b.channel as { appOrderId: string }).appOrderId;
				return new Error("socket hang up");
			},
			"order/list": () => ({
				code: 1,
				data: listed
					? [{ info: { id: 9005, status: 54 }, channel: { appOrderId } }]
					: [],
				paginator: { next: null },
			}),
		});
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-checkout-key-sweep",
		});
		expect(r.status).toBe("PROCESSING");
		const sent: string[] = [];
		vi.stubEnv("TELEGRAM_BOT_TOKEN", "1:x");
		vi.stubEnv("TELEGRAM_CHAT_ID", "-1");
		vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
			sent.push(JSON.parse(String(init.body)).text);
			return new Response("{}");
		});
		const start = Date.now();
		const at = (ms: number) =>
			vi.spyOn(Date, "now").mockReturnValue(start + ms);
		try {
			// Too early: nothing to do yet.
			at(30_000);
			expect(await c.recoverStuck(start + 30_000)).toBe(0);
			// Still not in Nhanh after 11 minutes (the one resend is lost too): one staff alert, not more.
			at(660_000);
			expect(await c.recoverStuck(start + 660_000)).toBe(0);
			at(780_000);
			expect(await c.recoverStuck(start + 780_000)).toBe(0);
			expect(sent).toHaveLength(1);
			expect(sent[0]).toContain(appOrderId);
			// Nhanh lists it later: settled without the shopper.
			listed = true;
			at(900_000);
			expect(await c.recoverStuck(start + 900_000)).toBe(1);
			expect((await c.intent("owner", r.intentRef)).status).toBe("ACCEPTED");
		} finally {
			vi.restoreAllMocks();
			vi.unstubAllGlobals();
			vi.unstubAllEnvs();
		}
	});
	it("keeps selling from the last catalog while a refresh fails, and clears the admin warning once a sync works", async () => {
		let down = false;
		const { api, fake, settings, dataDir } = await setup({
			"product/category": () =>
				down
					? new Error("connect ECONNREFUSED")
					: {
							code: 1,
							data: [{ id: 10, parentId: 0, name: "Chân váy nữ", status: 1 }],
						},
		});
		const store = createNhanhStore(dataDir);
		const client = createNhanhClient({
			appId: 1,
			businessId: 220244,
			accessToken: "a".repeat(64),
			fetch: fake.fetch,
		});
		down = true;
		await refreshInBackground(client, settings, store, 0);
		expect(store.getState("lastSyncError")).toBe("CRM_UNAVAILABLE");
		const c = api();
		expect(c.catalog({}).items.length).toBeGreaterThan(0);
		down = false;
		await refreshInBackground(client, settings, store, 0);
		expect(store.getState("lastSyncError")).toBeFalsy();
	});
	it("never lets an older stock update overwrite a newer one", async () => {
		const { dataDir } = await setup();
		const store = createNhanhStore(dataDir);
		const at = Date.now() + 60_000;
		store.setAvailable([{ id: 2175, available: 1 }], at);
		// A webhook that arrived earlier but was applied later, or a sync that started before: ignored.
		store.setAvailable([{ id: 2175, available: 9 }], at - 1000);
		expect(store.variant(2175)?.available).toBe(1);
		store.setAvailable([{ id: 2175, available: 4 }], at + 1000);
		expect(store.variant(2175)?.available).toBe(4);
	});
	it("a catalog sync that started before a delete or a newer stock count does not undo them", async () => {
		const { dataDir } = await setup();
		const store = createNhanhStore(dataDir);
		const db = new Database(join(dataDir, "nhanh.sqlite"), { readonly: true });
		const modelId = (
			db
				.prepare("SELECT model_id m FROM nhanh_variants WHERE id=2175")
				.get() as {
				m: number;
			}
		).m;
		db.close();
		const old = store.variant(2175)!;
		const t = Date.now() + 60_000;
		store.hideVariants([2175], t);
		store.upsertCatalog(
			[],
			[
				{
					modelId,
					variant: { ...old, publication: "SELLABLE", available: 50 },
				},
			],
			t - 5_000,
		);
		expect(store.variant(2175)?.publication).toBe("HIDDEN");
		expect(store.variant(2175)?.available).toBe(old.available);
		// A later sync applies normally.
		store.upsertCatalog(
			[],
			[{ modelId, variant: { ...old, available: 7 } }],
			t + 5_000,
		);
		expect(store.variant(2175)?.available).toBe(7);
	});
	it("refuses broken webhooks, keeps unreadable data for review, and hides deleted products", async () => {
		const { api, dataDir, settings, fake } = await setup();
		const token = "v".repeat(32);
		const send = (body: string) =>
			receiveWebhook(
				new Request("https://shop.test/integrations/nhanh/webhook", {
					method: "POST",
					headers: { Authorization: token, "Content-Type": "application/json" },
					body,
				}),
				{ token, businessId: 220244, dataDir },
			);
		expect((await send("{not json")).status).toBe(400);
		expect((await send(JSON.stringify({ event: "somethingNew" }))).status).toBe(
			400,
		);
		expect((await send("x".repeat(3 * 1024 * 1024))).status).toBe(413);
		await send(
			JSON.stringify({
				event: "inventoryChange",
				businessId: 220244,
				data: "not a list",
			}),
		);
		await send(
			JSON.stringify({
				event: "productDelete",
				businessId: 220244,
				data: [2175],
			}),
		);
		// Deleted in Nhanh: product/list no longer returns it.
		const list = fake.routes["product/list"]!;
		fake.routes["product/list"] = (body) => {
			const r = list(body) as { data: { id: number }[] };
			return { ...r, data: r.data.filter((p) => p.id !== 2175) };
		};
		const store = createNhanhStore(dataDir);
		expect(
			(await processWebhooks(clientFor(fake), store, settings, { settleMs: 0 }))
				.applied,
		).toBe(1);
		const db = new Database(join(dataDir, "nhanh.sqlite"));
		const rows = db
			.prepare(
				"SELECT event, error FROM nhanh_webhook_inbox ORDER BY received_at",
			)
			.all() as { event: string; error: string | null }[];
		db.close();
		expect(rows.find((r) => r.event === "inventoryChange")?.error).toBeTruthy();
		expect(rows.find((r) => r.event === "productDelete")?.error).toBeNull();
		const c = api();
		expect(
			c
				.catalog({})
				.items.some((p) => p.variants.some((v) => v.id === "nhanh-2175")),
		).toBe(false);
	});
	it("answers CHECKOUT_BUSY when another checkout holds the same item for over 10 seconds, without sending", async () => {
		const { api, fake, dataDir } = await setup();
		const c = api();
		const q = await quoteFor(c);
		const db = new Database(join(dataDir, "commerce.sqlite"));
		db.prepare(
			"INSERT INTO stock_locks(variant_id,holder,expires_at) VALUES(?,?,?)",
		).run("nhanh-2175", "another-checkout", Date.now() + 600_000);
		db.close();
		vi.useFakeTimers({ now: Date.now(), toFake: ["Date", "setTimeout"] });
		try {
			const pending = c.checkout("owner", {
				quoteId: q.id,
				quoteVersion: 1,
				idempotencyKey: "nhanh-checkout-key-busy",
			});
			const outcome = expect(pending).rejects.toMatchObject({
				code: "CHECKOUT_BUSY",
			});
			await vi.advanceTimersByTimeAsync(11_000);
			await outcome;
		} finally {
			vi.useRealTimers();
		}
		expect(fake.calls.some((x) => x.path === "order/add")).toBe(false);
	});
	it("rejects an address that Nhanh did not list under the chosen city", async () => {
		const { api } = await setup();
		const c = api();
		await c.addresses();
		await c.addresses(1);
		await expect(
			c.shippingOptions("owner", {
				lines: [{ variantId: "nhanh-2175", quantity: 1 }],
				recipient: { ...recipient, wardId: 999 },
			}),
		).rejects.toThrow(/INVALID_INPUT/);
	});
	it("gives support the delivery status Nhanh reported for this website's order", async () => {
		const { api, dataDir } = await setup();
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-support-key-1",
		});
		const ref = r.orderRef as string;
		expect((await c.authorizedOrder("owner", ref)).order.status).toBe(
			"AwaitingConfirmation",
		);
		createNhanhStore(dataDir).setState(
			`order:${ref}`,
			JSON.stringify({
				sourceOrderId: 9001,
				appOrderId: ref,
				sourceStatus: 60,
				status: "Delivered",
				deliveredAt: "2026-10-20T03:00:00.000Z",
				sourceUpdatedAt: 1,
				// Stored before the https rule: never shown as a link.
				trackingUrl: "javascript:alert(1)",
			}),
		);
		const supportView = (await c.authorizedOrder("owner", ref)).order;
		expect(supportView).toMatchObject({
			status: "Delivered",
			deliveredAt: "2026-10-20T03:00:00.000Z",
		});
		expect(supportView.trackingUrl).toBeUndefined();
		await expect(c.authorizedOrder("someone-else", ref)).rejects.toThrow(
			/NOT_FOUND/,
		);
	});
	it("shows the tracking status Nhanh reports when a webhook names the order, for this website's orders only", async () => {
		let current: Record<string, unknown> | null = null;
		const { api, dataDir, settings, fake } = await setup({
			"order/list": () => ({
				code: 1,
				data: current ? [current] : [],
				paginator: { next: null },
			}),
		});
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-tracking-key-1",
		});
		const ref = r.orderRef as string;
		const hook = (status: number, updatedAt: number) =>
			receiveWebhook(
				new Request("https://shop.test/integrations/nhanh/webhook", {
					method: "POST",
					headers: {
						Authorization: "v".repeat(32),
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						event: "orderUpdate",
						businessId: 220244,
						data: {
							info: { id: 9001, status, updatedAt },
							channel: { appOrderId: ref },
						},
					}),
				}),
				{ token: "v".repeat(32), businessId: 220244, dataDir },
			);
		current = {
			info: {
				id: 9001,
				status: 59,
				updatedAt: 1700000100,
				trackingUrl: "https://nhanh.vn/t/9001",
			},
			channel: { appOrderId: ref },
			carrier: { name: "Best Express", carrierCode: "BEST123" },
		};
		await hook(59, 1700000100);
		await hook(56, 1700000000);
		const store = createNhanhStore(dataDir);
		const run = await processWebhooks(clientFor(fake), store, settings, {
			settleMs: 0,
		});
		expect(run.applied).toBe(2);
		// Both events about order 9001 became one read.
		expect(
			fake.calls.filter(
				(x) =>
					x.path === "order/list" &&
					(x.body.filters as { ids?: number[] }).ids?.[0] === 9001,
			),
		).toHaveLength(1);
		const o = await api().order("owner", ref);
		expect(o).toMatchObject({
			status: "InTransit",
			shipmentStatus: "WITH_CARRIER",
			carrier: { name: "Best Express", code: "BEST123" },
			trackingUrl: "https://nhanh.vn/t/9001",
			statusUpdatedAt: "2023-11-14T22:15:00.000Z",
		});
		await expect(api().order("someone-else", ref)).rejects.toThrow(/NOT_FOUND/);
	});
	it("shows the shopper a partial return and, when staff delete the order in Nhanh, that it is under review", async () => {
		let listed: Record<string, unknown>[] = [];
		const { api, dataDir, settings, fake } = await setup({
			"order/list": () => ({
				code: 1,
				data: listed,
				paginator: { next: null },
			}),
		});
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-deleted-key-1",
		});
		const ref = r.orderRef as string;
		const send = (event: string, data: unknown) =>
			receiveWebhook(
				new Request("https://shop.test/integrations/nhanh/webhook", {
					method: "POST",
					headers: { Authorization: "v".repeat(32) },
					body: JSON.stringify({ event, businessId: 220244, data }),
				}),
				{ token: "v".repeat(32), businessId: 220244, dataDir },
			);
		listed = [
			{
				info: { id: 9001, status: 60, updatedAt: 1700000100 },
				channel: { appOrderId: ref },
			},
			{
				info: { id: 9600, status: 54, returnFromId: 9001 },
				channel: { appOrderId: ref },
			},
		];
		await send("orderUpdate", {
			info: { id: 9001, status: 60, updatedAt: 1700000100 },
			channel: { appOrderId: ref },
		});
		await send("orderPartialReturn", {
			info: { id: 9600, status: 54 },
			originalOrder: { id: 9001, channel: { appOrderId: ref } },
		});
		const process = () =>
			processWebhooks(clientFor(fake), createNhanhStore(dataDir), settings, {
				settleMs: 0,
			});
		await process();
		expect(await api().order("owner", ref)).toMatchObject({
			status: "Delivered",
			partialReturn: true,
		});
		// A delete Nhanh still lists the order for is not applied; once Nhanh no longer returns it, it is.
		await send("orderDelete", [9001]);
		await process();
		expect((await api().order("owner", ref)).status).toBe("Delivered");
		listed = [];
		await send("orderDelete", [9001, 123456]);
		await process();
		expect((await api().order("owner", ref)).status).toBe("ProcessingReview");
	});
	it("reads a Nhanh voucher read-only and sends it as an exact cash order discount plus code", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const { api, fake } = await setup({
			"promotion/batch": () => ({
				code: 1,
				data: [
					{
						id: 5,
						startDate: "2026-01-01",
						endDate: "2099-12-31",
						status: 1,
						valueType: 1,
						value: 50000,
						depotIds: [],
						notApplyWithDiscountPromotion: false,
					},
				],
			}),
			"promotion/couponcode": () => ({
				code: 1,
				data: [{ code: "WEB50", status: 1, totalCanUsed: 10, totalUsed: 0 }],
			}),
			"promotion/couponproduct": () => ({
				code: 1,
				data: [],
				paginator: { next: null },
			}),
		});
		const c = api();
		await c.addresses();
		await c.addresses(1);
		const lines = [{ variantId: "nhanh-2175", quantity: 1 }];
		const options = await c.shippingOptions("owner", { lines, recipient });
		const q = await c.quote("owner", {
			lines,
			recipient,
			shippingOptionRef: options.options[0].ref,
			couponCode: "web50",
		});
		expect(q.promotion?.coupon).toEqual({ code: "WEB50", amount: 50000 });
		expect(q.merchandiseTotal).toBe(449000);
		expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 30000 });
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-voucher-key-1",
		});
		expect(r.status).toBe("ACCEPTED");
		const body = fake.calls.find((x) => x.path === "order/add")?.body as Record<
			string,
			any
		>;
		expect(body.payment).toEqual({
			discountAmount: 50000,
			discountType: "cash",
			couponCode: "WEB50",
		});
		expect(body.carrier.customerShipFee).toBe(30000);
		expect(
			fake.calls.some((x) => /coupon(update|add)|batchadd/.test(x.path)),
		).toBe(false);
		// The voucher preview (engagement API) reads the same Nhanh source as checkout.
		const preview = await c.promotions().coupon("WEB50");
		expect(preview?.code).toBe("WEB50");
		expect(await c.promotions().coupon("NOPE")).toBeUndefined();
	});
});
afterEach(() => {
	vi.unstubAllEnvs();
});

describe("voucher usage is enforced by the website's own ledger", () => {
	// A Nhanh coupon allowing `limit` uses; `nhanh.used` is what Nhanh reports as totalUsed (it may or may not count
	// web orders, which is exactly what the ledger must survive).
	function couponRoutes(limit: number, nhanh = { used: 0 }) {
		return {
			"promotion/batch": () => ({
				code: 1,
				data: [
					{
						id: 7,
						startDate: "2026-01-01",
						endDate: "2099-12-31",
						status: 1,
						valueType: 1,
						value: 20000,
						depotIds: [],
					},
				],
			}),
			"promotion/couponcode": () => ({
				code: 1,
				data: [
					{
						code: "ONCE",
						status: 1,
						totalCanUsed: limit,
						totalUsed: nhanh.used,
					},
				],
			}),
			"promotion/couponproduct": () => ({
				code: 1,
				data: [],
				paginator: { next: null },
			}),
		};
	}
	async function couponQuote(
		c: ReturnType<typeof createCommerce>,
		owner: string,
	) {
		await c.addresses();
		await c.addresses(1);
		const lines = [{ variantId: "nhanh-2175", quantity: 1 }];
		const options = await c.shippingOptions(owner, { lines, recipient });
		return c.quote(owner, {
			lines,
			recipient,
			shippingOptionRef: options.options[0].ref,
			couponCode: "once",
		});
	}
	const held = (dataDir: string) => {
		const db = new Database(join(dataDir, "commerce.sqlite"), {
			readonly: true,
		});
		try {
			return (
				db
					.prepare(
						"SELECT COUNT(*) n FROM coupon_uses WHERE code='ONCE' AND released_at IS NULL",
					)
					.get() as { n: number }
			).n;
		} finally {
			db.close();
		}
	};
	const checkout = (
		c: ReturnType<typeof createCommerce>,
		owner: string,
		quoteId: string,
		key: string,
	) => c.checkout(owner, { quoteId, quoteVersion: 1, idempotencyKey: key });

	it("a single-use code works once, then the quote and the voucher preview say USED_UP", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const { api, dataDir } = await setup(couponRoutes(1));
		const c = api();
		const first = await couponQuote(c, "owner-a");
		expect(first.promotion?.coupon).toEqual({ code: "ONCE", amount: 20000 });
		expect(
			(await checkout(c, "owner-a", first.id, "ledger-key-single-1")).status,
		).toBe("ACCEPTED");
		expect(held(dataDir)).toBe(1);
		const second = await couponQuote(c, "owner-b");
		expect(second.promotion?.couponError).toBe("USED_UP");
		expect(second.promotion?.coupon).toBeUndefined();
		const preview = await c.previewPromotion({
			lines: [{ variantId: "nhanh-2175", quantity: 1 }],
			couponCode: "ONCE",
		});
		expect(preview.couponError).toBe("USED_UP");
	});
	it("of two checkouts priced for the last use, only the first is accepted", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const { api, fake, dataDir } = await setup(couponRoutes(1));
		const c = api();
		// Both shoppers were quoted with the discount before either ordered.
		const a = await couponQuote(c, "owner-a");
		const b = await couponQuote(c, "owner-b");
		expect(b.promotion?.coupon?.amount).toBe(20000);
		const results = await Promise.allSettled([
			checkout(c, "owner-a", a.id, "ledger-key-race-a1"),
			checkout(c, "owner-b", b.id, "ledger-key-race-b1"),
		]);
		expect(results.map((r) => r.status).sort()).toEqual([
			"fulfilled",
			"rejected",
		]);
		const lost = results.find((r) => r.status === "rejected");
		expect((lost as PromiseRejectedResult).reason).toMatchObject({
			code: "REQUOTE_REQUIRED",
		});
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		expect(held(dataDir)).toBe(1);
	});
	it("a retried checkout (same key or same quote) never counts twice", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const { api, fake, dataDir } = await setup(couponRoutes(1));
		const c = api();
		const q = await couponQuote(c, "owner-a");
		const one = await checkout(c, "owner-a", q.id, "ledger-key-retry-1");
		const again = await checkout(c, "owner-a", q.id, "ledger-key-retry-1");
		const otherKey = await checkout(c, "owner-a", q.id, "ledger-key-retry-2");
		expect(again.intentRef).toBe(one.intentRef);
		expect(otherKey.intentRef).toBe(one.intentRef);
		expect(fake.calls.filter((x) => x.path === "order/add")).toHaveLength(1);
		expect(held(dataDir)).toBe(1);
	});
	it("does not double count when Nhanh counts web orders too (max, not sum)", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const nhanh = { used: 0 };
		const { api, dataDir } = await setup(couponRoutes(2, nhanh));
		const c = api();
		const a = await couponQuote(c, "owner-a");
		await checkout(c, "owner-a", a.id, "ledger-key-max-a1");
		nhanh.used = 1; // Nhanh counted the web order
		// limit 2, Nhanh 1, ledger 1: one use left, not "2 used".
		const b = await couponQuote(c, "owner-b");
		expect(b.promotion?.coupon?.amount).toBe(20000);
		expect(
			(await checkout(c, "owner-b", b.id, "ledger-key-max-b1")).status,
		).toBe("ACCEPTED");
		expect(held(dataDir)).toBe(2);
		nhanh.used = 2;
		expect((await couponQuote(c, "owner-c")).promotion?.couponError).toBe(
			"USED_UP",
		);
	});
	it("an order Nhanh refused gives the use back; a lost answer keeps it", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		let outcome: "refuse" | "lost" = "refuse";
		const { api, dataDir } = await setup({
			...couponRoutes(1),
			"order/add": () =>
				outcome === "refuse"
					? {
							code: 0,
							errorCode: "ERR_INVALID_FORM_FIELDS",
							messages: { "products.0.id": "invalid" },
						}
					: new Error("socket hang up"),
		});
		const c = api();
		const refused = await couponQuote(c, "owner-a");
		await expect(
			checkout(c, "owner-a", refused.id, "ledger-key-refused-1"),
		).rejects.toMatchObject({ code: "REQUOTE_REQUIRED" });
		expect(held(dataDir)).toBe(0);
		outcome = "lost";
		const lost = await couponQuote(c, "owner-a");
		expect(lost.promotion?.coupon?.amount).toBe(20000);
		expect(
			(await checkout(c, "owner-a", lost.id, "ledger-key-lost-1")).status,
		).toBe("PROCESSING");
		// The order may exist in Nhanh: the use stays held.
		expect(held(dataDir)).toBe(1);
		expect((await couponQuote(c, "owner-b")).promotion?.couponError).toBe(
			"USED_UP",
		);
	});
	it("a dry run never reaches Nhanh, so it keeps no use", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const { api, dataDir } = await setup(couponRoutes(1), {
			dryRunOrders: true,
		});
		const c = api();
		const q = await couponQuote(c, "owner-a");
		expect(
			(await checkout(c, "owner-a", q.id, "ledger-key-dry-1")).status,
		).toBe("ACCEPTED");
		expect(held(dataDir)).toBe(0);
	});
});

describe("Nhanh webhooks are signals: data is read back from Nhanh", () => {
	const token = "v".repeat(32);
	const sender =
		(dataDir: string, receivedAt?: number) => (event: string, data: unknown) =>
			receiveWebhook(
				new Request("https://shop.test/integrations/nhanh/webhook", {
					method: "POST",
					headers: { Authorization: token, "Content-Type": "application/json" },
					body: JSON.stringify({ event, businessId: 220244, data }),
				}),
				{
					token,
					businessId: 220244,
					dataDir,
					...(receivedAt ? { now: () => receivedAt } : {}),
				},
			);
	const inbox = (dataDir: string) => {
		const db = new Database(join(dataDir, "nhanh.sqlite"), { readonly: true });
		try {
			return db
				.prepare(
					"SELECT event, processed_at processedAt, error FROM nhanh_webhook_inbox ORDER BY received_at",
				)
				.all() as {
				event: string;
				processedAt: number | null;
				error: string | null;
			}[];
		} finally {
			db.close();
		}
	};
	const forgedProduct = {
		...child(2175, "Xanh than", "XL", 999, 2),
		name: "Hàng giả",
		priceVatMode: 1,
		prices: { retail: 1000, retailVat: 0 },
	};

	it("a forged productUpdate or inventoryChange body never sets price, name or stock: Nhanh's answer does", async () => {
		const { dataDir, settings, fake } = await setup();
		const store = createNhanhStore(dataDir);
		const before = store.variant(2175)!;
		expect(before.unitPrice).toBe(499000);
		const send = sender(dataDir);
		await send("productUpdate", forgedProduct);
		await send("inventoryChange", [
			{ id: 2175, depots: [{ id: 228219, available: 999 }] },
		]);
		fake.calls.length = 0;
		const run = await processWebhooks(clientFor(fake), store, settings, {
			settleMs: 0,
		});
		expect(run.applied).toBe(2);
		const after = store.variant(2175)!;
		expect(after.unitPrice).toBe(499000);
		expect(after.name).toBe("Chân váy chữ A xòe");
		expect(after.available).toBe(3);
		// One read for both events, by id.
		expect(fake.calls.map((c) => c.path)).toEqual(["product/list"]);
		expect(fake.calls[0].body.filters).toEqual({ ids: [2175] });
		expect(inbox(dataDir).every((r) => r.processedAt && !r.error)).toBe(true);
	});

	it("a real price change in Nhanh is applied when a webhook names the product", async () => {
		const { dataDir, settings, fake } = await setup();
		const list = fake.routes["product/list"]!;
		fake.routes["product/list"] = (body) => {
			const r = list(body) as { data: Record<string, unknown>[] };
			return {
				...r,
				data: r.data.map((p) =>
					p.id === 2175
						? { ...p, prices: { retail: 370370, retailVat: 29630 } }
						: p,
				),
			};
		};
		await sender(dataDir)("productUpdate", { id: 2175, prices: { retail: 1 } });
		const store = createNhanhStore(dataDir);
		await processWebhooks(clientFor(fake), store, settings, { settleMs: 0 });
		expect(store.variant(2175)?.unitPrice).toBe(400000);
	});

	it("a forged productDelete for a product Nhanh still has hides nothing", async () => {
		const { dataDir, settings, fake } = await setup();
		await sender(dataDir)("productDelete", [2175, 2177]);
		const store = createNhanhStore(dataDir);
		const run = await processWebhooks(clientFor(fake), store, settings, {
			settleMs: 0,
		});
		expect(run.applied).toBe(1);
		expect(store.variant(2175)?.publication).toBe("SELLABLE");
	});

	it("when the read fails nothing changes, the event waits with a backoff, and is kept for review after 6 hours", async () => {
		const { dataDir, settings, fake } = await setup();
		fake.routes["product/list"] = () => ({
			code: 0,
			errorCode: "ERR_429",
			data: { lockedSeconds: 60 },
		});
		const store = createNhanhStore(dataDir);
		await sender(dataDir)("productUpdate", forgedProduct);
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const run = await processWebhooks(clientFor(fake), store, settings, {
				settleMs: 0,
			});
			expect(run).toMatchObject({ applied: 0, waiting: 1 });
			expect(run.backoffUntil).toBeGreaterThan(Date.now() + 50_000);
			expect(store.variant(2175)?.unitPrice).toBe(499000);
			expect(inbox(dataDir)[0]).toMatchObject({
				processedAt: null,
				error: null,
			});
			expect(String(errors.mock.calls[0])).toContain("RATE_LIMITED");
			// Still failing 6 hours on: given up, kept with its error.
			await sender(dataDir, Date.now() - 7 * 3600_000)("productDelete", [2175]);
			await processWebhooks(clientFor(fake), store, settings, {
				settleMs: 0,
			});
			expect(
				inbox(dataDir).find((r) => r.event === "productDelete"),
			).toMatchObject({
				error: "REFETCH_FAILED",
			});
			expect(store.variant(2175)?.publication).toBe("SELLABLE");
		} finally {
			errors.mockRestore();
		}
	});

	it("coalesces a burst into one read, waits for events to settle, and caps reads per run", async () => {
		const { dataDir, settings, fake } = await setup();
		const store = createNhanhStore(dataDir);
		const send = sender(dataDir);
		for (let i = 0; i < 30; i++) {
			await send("productUpdate", { id: 2175 + (i % 3), i });
			await send("inventoryChange", [{ id: 2175 + (i % 3), i }]);
		}
		fake.calls.length = 0;
		// Just arrived: nothing is read yet.
		const early = await processWebhooks(clientFor(fake), store, settings);
		expect(early).toMatchObject({ applied: 0, waiting: 60, calls: 0 });
		expect(fake.calls).toHaveLength(0);
		const run = await processWebhooks(clientFor(fake), store, settings, {
			settleMs: 0,
		});
		expect(run.applied).toBe(60);
		expect(fake.calls.map((c) => c.path)).toEqual(["product/list"]);
		expect(
			(fake.calls[0].body.filters as { ids: number[] }).ids.sort(),
		).toEqual([2175, 2176, 2177]);
		// With room for one read, product events go first; the order event waits for the next run.
		await send("productUpdate", { id: 2175, again: 1 });
		await send("orderUpdate", {
			info: { id: 9001, status: 60 },
			channel: { appOrderId: "ELIMAZ-X" },
		});
		fake.calls.length = 0;
		const capped = await processWebhooks(clientFor(fake), store, settings, {
			settleMs: 0,
			maxCalls: 1,
		});
		expect(capped).toMatchObject({ applied: 1, waiting: 1, calls: 1 });
		expect(fake.calls.map((c) => c.path)).toEqual(["product/list"]);
	});

	it("a forged order webhook never sets the status or tracking link shown to the shopper", async () => {
		let currentRef = "";
		const { api, dataDir, settings, fake } = await setup({
			"order/list": () => ({
				code: 1,
				data: [
					{
						info: {
							id: 9001,
							status: 56,
							updatedAt: 1700000000,
							trackingUrl: "https://nhanh.vn/t/9001",
						},
						channel: {
							appOrderId: currentRef,
						},
					},
				],
				paginator: { next: null },
			}),
		});
		const c = api();
		const q = await quoteFor(c);
		const r = await c.checkout("owner", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "nhanh-forged-order-1",
		});
		currentRef = r.orderRef as string;
		await sender(dataDir)("orderUpdate", {
			info: {
				id: 9001,
				status: 60,
				updatedAt: 1800000000,
				trackingUrl: "javascript:alert(1)",
			},
			channel: { appOrderId: currentRef },
			carrier: { name: "Giả", carrierCode: "FAKE" },
		});
		await processWebhooks(
			clientFor(fake),
			createNhanhStore(dataDir),
			settings,
			{
				settleMs: 0,
			},
		);
		const o = await api().order("owner", currentRef);
		expect(o.status).toBe("Preparing");
		expect(o.trackingUrl).toBe("https://nhanh.vn/t/9001");
		expect(o.carrier).toBeUndefined();
	});

	it("revokes the token on appUninstalled only when Nhanh refuses it", async () => {
		let answer: unknown = {
			code: 1,
			data: { businessId: 220244, expiredAt: 1900000000 },
		};
		const { dataDir, settings, fake } = await setup({
			"app/checkaccesstoken": () => answer,
		});
		const store = createNhanhStore(dataDir);
		const send = sender(dataDir);
		const process = () =>
			processWebhooks(clientFor(fake), store, settings, { settleMs: 0 });
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			// Forged: the token still works, the shop stays connected; the event is kept for review.
			await send("appUninstalled", undefined);
			await process();
			expect(store.getState("tokenRevoked")).toBeNull();
			expect(inbox(dataDir).at(-1)?.error).toBe("NOT_CONFIRMED");
			const check = fake.calls.find((c) => c.path === "app/checkaccesstoken");
			expect(check?.body).toEqual({ secretKey: "secret-key" });
			// Nhanh cannot be reached: nothing is decided, the event waits.
			answer = new Error("connect ECONNREFUSED");
			await send("appUninstalled", { retry: 1 });
			expect((await process()).waiting).toBe(1);
			expect(store.getState("tokenRevoked")).toBeNull();
			// Really removed: Nhanh refuses the token.
			answer = {
				code: 0,
				errorCode: "ERR_INVALID_ACCESS_TOKEN",
				messages: ["accessToken không hợp lệ"],
			};
			await send("appUninstalled", { retry: 2 });
			await processWebhooks(clientFor(fake), store, settings, {
				settleMs: 0,
			});
			expect(store.getState("tokenRevoked")).toBeTruthy();
		} finally {
			errors.mockRestore();
		}
	});

	it("does not confirm a partial return Nhanh does not link to the order", async () => {
		const { dataDir, settings, fake } = await setup({
			"order/list": () => ({
				code: 1,
				data: [
					{
						info: { id: 9001, status: 60, updatedAt: 1 },
						channel: { appOrderId: "ELIMAZ-REF1" },
					},
					{ info: { id: 9600, status: 54 }, channel: {} },
				],
				paginator: { next: null },
			}),
		});
		const store = createNhanhStore(dataDir);
		store.setState(
			"order:ELIMAZ-REF1",
			JSON.stringify({
				sourceOrderId: 9001,
				appOrderId: "ELIMAZ-REF1",
				status: "Delivered",
				sourceUpdatedAt: 1,
			}),
		);
		await sender(dataDir)("orderPartialReturn", {
			info: { id: 9600, status: 54 },
			originalOrder: { id: 9001, channel: { appOrderId: "ELIMAZ-REF1" } },
		});
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await processWebhooks(clientFor(fake), store, settings, { settleMs: 0 });
		} finally {
			errors.mockRestore();
		}
		expect(
			JSON.parse(store.getState("order:ELIMAZ-REF1")!).partialReturnAt,
		).toBeUndefined();
		expect(inbox(dataDir).at(-1)?.error).toBe("NOT_CONFIRMED");
	});
});
