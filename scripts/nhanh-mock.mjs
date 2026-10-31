#!/usr/bin/env node
// Local mock of Nhanh POS Open API v3 (https://developers.nhanh.group/pos/) for end-to-end tests
// before the real CRM is connected. Listens on 127.0.0.1 only and never forwards to nhanh.vn.
//   node scripts/nhanh-mock.mjs            (PORT=4199, WEBHOOK_URL, WEBHOOK_TOKEN)
// Control endpoints (test only): GET /mock/state, POST /mock/order-status {id,status},
// POST /mock/inventory {productId,available}; both fire the matching webhook like Nhanh does.
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";

const PORT = Number(process.env.PORT ?? 4199);
const BUSINESS_ID = Number(process.env.MOCK_BUSINESS_ID ?? 220244);
const DEPOT_ID = Number(process.env.MOCK_DEPOT_ID ?? 228219);
const ACCESS_CODE = process.env.MOCK_ACCESS_CODE ?? "MOCK-ACCESS-CODE";
const TOKEN = "mock-token-".padEnd(80, "x");
const WEBHOOK_URL = process.env.WEBHOOK_URL ?? "";
const WEBHOOK_TOKEN = process.env.WEBHOOK_TOKEN ?? "";
const LOG = process.env.MOCK_LOG ?? "";

// Same models and photos as the fixture catalog, shaped like product/list (parent + children with attributes).
const models = [
	["ECV26.002", "Chân váy chữ A xòe", 10, 499000, { "Xanh than": 4, Đen: 5 }],
	["EA26.150", "Sơ mi lụa tay bồng", 11, 459000, { Hồng: 1, Cam: 6 }],
	["EA26.149", "Sơ mi cổ sen màu be", 11, 399000, { Be: 2 }],
	["EA26.147", "Sơ mi cổ đức EA26.147", 11, 399000, { Xanh: 8, Vàng: 9, Cam: 10 }],
	["EQ26.001", "Quần suông trơn", 12, 499000, { Nâu: 11, Ghi: 12, Đen: 13, "Trắng kem": 14 }],
	["ECV26.001", "Chân váy dáng dài cạp cao", 10, 499000, { "Xanh than": 15, Đen: 16 }],
];
const categories = [
	{ id: 10, parentId: 0, name: "Chân váy", status: 1 },
	{ id: 11, parentId: 0, name: "Áo sơ mi", status: 1 },
	{ id: 12, parentId: 0, name: "Quần", status: 1 },
];
const products = [];
const stock = new Map();
let nextId = 3000;
for (const [code, name, categoryId, price, photos] of models) {
	const parentId = nextId++;
	const colors = Object.keys(photos);
	products.push({
		id: parentId, parentId: -2, code, name, categoryId, status: 2,
		images: { avatar: `/media/fixture/product-${Object.values(photos)[0]}.jpg` },
		prices: { retail: 0 }, inventory: { depots: [] },
	});
	for (const color of colors)
		for (const size of ["S", "M", "L"]) {
			const id = nextId++;
			const retail = Math.round(price / 1.08);
			stock.set(id, size === "L" && color === colors[0] ? 1 : 6);
			products.push({
				id, parentId, code: `${code}-${color}-${size}`, name, status: 2, categoryId,
				priceVatMode: 2, prices: { retail, retailVat: price - retail },
				shipping: { weight: 350 },
				images: { avatar: `/media/fixture/product-${photos[color]}.jpg` },
				attributes: [{ name: "Màu", value: color }, { name: "Size", value: size }],
			});
		}
}
const withStock = (p) =>
	p.parentId === -2 ? p : { ...p, inventory: { depots: [{ id: DEPOT_ID, available: stock.get(p.id) }] } };
const cities = [{ id: 1, name: "Hà Nội" }, { id: 79, name: "TP. Hồ Chí Minh" }];
const wards = {
	1: [{ id: 11, name: "Phường Ô Chợ Dừa" }, { id: 12, name: "Phường Hoàn Kiếm" }],
	79: [{ id: 7901, name: "Phường Sài Gòn" }, { id: 7902, name: "Phường Bến Thành" }],
};
const orders = new Map(); // appOrderId -> order (order/add dedupes on appId + appOrderId)
let nextOrderId = 9001;
const calls = [];

const ok = (data, paginator) => ({ code: 1, data, ...(paginator ? { paginator } : {}) });
const fail = (errorCode, messages) => ({ code: 0, errorCode, messages: [messages] });

function orderView(o) {
	return {
		info: { id: o.id, status: o.status, updatedAt: o.updatedAt, trackingUrl: o.trackingUrl },
		channel: { appOrderId: o.appOrderId, sourceName: o.payload.channel?.sourceName },
		carrier: o.carrier,
		shippingAddress: o.payload.shippingAddress,
		products: o.payload.products,
		payment: o.payload.payment ?? null,
		createdAt: o.createdAt,
	};
}

const routes = {
	"app/checkaccesstoken": () => ok({ businessId: BUSINESS_ID, expiredAt: Math.floor(Date.now() / 1000) + 31536000 }),
	"business/depot": () => ok([{ id: DEPOT_ID, name: "Kho ELIMAZ", locationV2: { cityId: 1, wardId: 11, address: "Kho tổng" } }]),
	"product/category": () => ok(categories),
	// Reads by ids return only those (webhooks are applied by reading the named products back).
	"product/list": (b) =>
		ok(products.filter((p) => !b.filters?.ids || b.filters.ids.includes(p.id)).map(withStock), { next: null }),
	"product/detail": (b) => ok(products.filter((p) => (b.filters?.ids ?? []).includes(p.id)).map(withStock)),
	"product/inventory": () =>
		ok([...stock].map(([productId, available]) => ({ productId, inventory: { depots: [{ id: DEPOT_ID, available }] } })), { next: null }),
	"shipping/carrier": () => ok([{ id: 26, name: "Best Express" }, { id: 8, name: "Giao Hàng Nhanh" }]),
	"shipping/location": (b) =>
		ok(b.filters?.type === "CITY" ? cities : (wards[b.filters?.parentId] ?? [])),
	"shipping/fee": (b) => {
		const to = b.filters?.shippingTo ?? {};
		if (!to.cityId) return fail("ERR_INVALID_DATA", "shippingTo.cityId is required");
		const far = to.cityId !== 1;
		return ok([
			{ carrier: { id: 26, accountId: 5, accountName: "Best Express", shopId: "77" }, service: { id: 0, name: "Chuẩn", code: "STD" }, shipFee: far ? 28000 : 18000, customerShipFee: far ? 35000 : 25000 },
			{ carrier: { id: 8, accountId: 6, accountName: "Giao Hàng Nhanh", shopId: "88" }, service: { id: 2, name: "Nhanh", code: "EXP" }, shipFee: far ? 40000 : 26000, customerShipFee: far ? 45000 : 32000 },
		]);
	},
	"order/add": (b) => {
		const appOrderId = b.channel?.appOrderId;
		if (!appOrderId) return fail("ERR_INVALID_DATA", "channel.appOrderId is required");
		if (orders.has(appOrderId)) return fail("ERR_DUPLICATE_APP_ORDER_ID", `appOrderId ${appOrderId} đã tồn tại`);
		for (const line of b.products ?? []) {
			const have = stock.get(line.id);
			if (have === undefined) return fail("ERR_INVALID_DATA", `product ${line.id} not found`);
			if (have < line.quantity) return fail("ERR_INVENTORY", `product ${line.id} không đủ tồn`);
		}
		for (const line of b.products) stock.set(line.id, stock.get(line.id) - line.quantity);
		const id = nextOrderId++;
		const now = Math.floor(Date.now() / 1000);
		const o = { id, appOrderId, status: b.info?.status ?? 54, payload: b, createdAt: now, updatedAt: now, trackingUrl: `https://nhanh.vn/order/tracking?id=${id}`, carrier: b.carrier ? { name: "Best Express", carrierCode: null } : null };
		orders.set(appOrderId, o);
		return ok({ id, trackingUrl: o.trackingUrl });
	},
	"order/list": (b) => {
		const f = b.filters ?? {};
		return ok(
			[...orders.values()]
				.filter((o) => (f.ids ? f.ids.includes(o.id) : (!f.createdAtFrom || o.createdAt >= f.createdAtFrom) && (!f.createdAtTo || o.createdAt <= f.createdAtTo)))
				.map(orderView),
			{ next: null },
		);
	},
	"promotion/batch": (b) =>
		ok(String(b.filters?.couponCode ?? "").toUpperCase() === "WEB50"
			? [{ id: 5, startDate: "2026-01-01", endDate: "2099-12-31", status: 1, valueType: 1, value: 50000, depotIds: [], notApplyWithDiscountPromotion: false }]
			: []),
	"promotion/couponcode": () => ok([{ code: "WEB50", status: 1, totalCanUsed: 100, totalUsed: 0 }]),
	"promotion/couponproduct": () => ok([], { next: null }),
	"promotion/pricelist": () => ok([], { next: null }),
	"promotion/pricelistproduct": () => ok([], { next: null }),
};

async function fireWebhook(event, data) {
	if (!WEBHOOK_URL) return { skipped: true };
	const r = await fetch(WEBHOOK_URL, {
		method: "POST",
		headers: { "Content-Type": "application/json", Authorization: WEBHOOK_TOKEN, "ngrok-skip-browser-warning": "1" },
		body: JSON.stringify({ event, businessId: BUSINESS_ID, data }),
	});
	return { status: r.status };
}

const read = (req) => new Promise((done) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => done(s)); });
const send = (res, status, body) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(body)); };

createServer(async (req, res) => {
	const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
	const text = await read(req);
	let body = {};
	try { body = text ? JSON.parse(text) : {}; } catch { return send(res, 200, fail("ERR_INVALID_JSON", "body is not JSON")); }
	if (url.pathname === "/mock/state") return send(res, 200, { calls, orders: [...orders.values()].map(orderView), stock: Object.fromEntries(stock) });
	if (url.pathname === "/mock/order-status" && req.method === "POST") {
		const o = [...orders.values()].find((x) => x.id === body.id);
		if (!o) return send(res, 404, { error: "order not found" });
		o.status = body.status;
		o.updatedAt = Math.floor(Date.now() / 1000);
		if (body.status >= 59) o.carrier = { name: "Best Express", carrierCode: `BE${o.id}`, ...(body.status === 60 ? { deliveryAt: o.updatedAt } : {}) };
		return send(res, 200, { webhook: await fireWebhook("orderUpdate", orderView(o)) });
	}
	if (url.pathname === "/mock/inventory" && req.method === "POST") {
		stock.set(body.productId, body.available);
		return send(res, 200, { webhook: await fireWebhook("inventoryChange", [{ productId: body.productId, inventory: { depots: [{ id: DEPOT_ID, available: body.available }] } }]) });
	}
	const path = url.pathname.replace(/^\/v3\.0\//, "");
	calls.push({ at: new Date().toISOString(), path });
	if (LOG) appendFileSync(LOG, `${new Date().toISOString()} ${path}\n`);
	if (req.method !== "POST") return send(res, 405, fail("ERR_METHOD", "POST only"));
	if (path === "app/getaccesstoken") {
		if (body.accessCode !== ACCESS_CODE || !body.secretKey) return send(res, 200, fail("ERR_INVALID_ACCESS_CODE", "accessCode không hợp lệ"));
		return send(res, 200, ok({ accessToken: TOKEN, version: "3.0", expiredAt: Math.floor(Date.now() / 1000) + 31536000, businessId: BUSINESS_ID, depotIds: [], pageIds: [], permissions: [] }));
	}
	if (req.headers.authorization !== TOKEN) return send(res, 200, fail("ERR_INVALID_ACCESS_TOKEN", "accessToken không hợp lệ"));
	if (Number(url.searchParams.get("businessId")) !== BUSINESS_ID) return send(res, 200, fail("ERR_INVALID_BUSINESS_ID", "businessId không khớp"));
	const handler = routes[path];
	if (!handler) return send(res, 200, fail("ERR_NOT_FOUND", `unknown path ${path}`));
	return send(res, 200, handler(body));
}).listen(PORT, "127.0.0.1", () => console.log(`Nhanh mock on http://127.0.0.1:${PORT}`));
