// Gọi CRM thử (crm.elimaz.com.vn) từ test mua sắm thật: đọc đơn, số tồn, sửa giá rồi trả lại, hủy đơn thử.
// CRM_GATEWAY là cổng nội bộ của bản thử (đường nối ssh tới gateway, tài khoản thử, scripts/live-crm-login.mjs); không bao giờ là CRM
// thật của shop. Mọi lệnh ghi mang Idempotency-Key và Origin của màn nhân viên như màn CRM.
import { randomUUID } from "node:crypto";
import { staffCookie } from "../../scripts/live-crm-login.mjs";

const GW = process.env.CRM_GATEWAY ?? "http://127.0.0.1:18080";
const CARRIER = (process.env.FAKECARRIER_URL ?? "").replace(/\/+$/u, "");
const ORIGIN = "https://crm.elimaz.com.vn";

/** Một lệnh của màn nhân viên CRM thử (qua cổng của bản thử). */
export async function call<T>(
	method: string,
	path: string,
	body?: unknown,
): Promise<T> {
	const Cookie = await staffCookie(GW);
	// Gateway của bản thử trả 502 vài giây khi API vừa khởi động lại: thử lại lệnh đọc tối đa 3 lần.
	for (let i = 0; method === "GET" && i < 3; i++) {
		const r = await fetch(GW + path, { headers: { Origin: ORIGIN, Cookie } });
		if (r.status !== 502) return parse<T>(r, method, path);
		await new Promise((ok) => setTimeout(ok, 2000));
	}
	const res = await fetch(GW + path, {
		method,
		headers: {
			Origin: ORIGIN,
			Cookie,
			"Content-Type": "application/json",
			// Mọi lệnh ghi cần Idempotency-Key, kể cả lệnh không có thân (đồng bộ vận đơn).
			"Idempotency-Key": randomUUID(),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return parse<T>(res, method, path);
}

async function parse<T>(
	res: Response,
	method: string,
	path: string,
): Promise<T> {
	const text = await res.text();
	if (!res.ok)
		throw new Error(
			`CRM ${method} ${path} → ${res.status} ${text.slice(0, 300)}`,
		);
	return (text ? JSON.parse(text) : {}) as T;
}

export interface CrmVariant {
	id: string;
	sku: string;
	color: string;
	size: string;
	price: number;
	costPrice?: number;
	status: "active" | "discontinued";
	version: number;
}
export interface CrmProduct {
	id: string;
	code: string;
	name: string;
	description: string;
	status: string;
	version: number;
	variants: CrmVariant[];
}
export interface CrmOrder {
	id: string;
	code: string;
	status: string;
	grandTotal: number;
	subtotal: number;
	shippingFee: number;
	codAmount?: number;
	orderType?: "ship" | "exchange" | "customer_return";
	paymentStatus?: "unpaid" | "partial" | "paid" | "refunded";
	prepaidTotal?: number;
	version?: number;
	items: { sku: string; variantId: string; qty: number; unitPrice: number }[];
}

export const crm = {
	product: (id: string) =>
		call<CrmProduct>("GET", `/api/v1/catalog/products/${id}`),
	findProduct: async (code: string) => {
		const page = await call<{ items: { id: string; code: string }[] }>(
			"GET",
			`/api/v1/catalog/products?q=${encodeURIComponent(code)}&limit=20`,
		);
		const hit = page.items.find((p) => p.code === code);
		if (!hit) throw new Error(`CRM không có mẫu ${code}`);
		return crm.product(hit.id);
	},
	setVariant: (
		v: CrmVariant,
		patch: Partial<Pick<CrmVariant, "price" | "status">>,
	) =>
		call<CrmVariant>("PATCH", `/api/v1/catalog/variants/${v.id}`, {
			version: v.version,
			...patch,
		}),
	findOrder: async (code: string) => {
		const page = await call<{ items: { id: string; code: string }[] }>(
			"GET",
			`/api/v1/orders?q=${encodeURIComponent(code)}&limit=10`,
		);
		const hit = page.items.find((o) => o.code === code);
		return hit ? call<CrmOrder>("GET", `/api/v1/orders/${hit.id}`) : null;
	},
	/** Mã các đơn gần nhất của một SĐT (mới trước). */
	orderCodesOfPhone: async (phone: string) => {
		const page = await call<{ items: { code: string }[] }>(
			"GET",
			`/api/v1/orders?q=${encodeURIComponent(phone)}&limit=20`,
		);
		return page.items.map((o) => o.code);
	},
	cancelOrder: (o: CrmOrder) =>
		call<CrmOrder>("POST", `/api/v1/orders/${o.id}/cancel`, {
			version: o.version ?? 0,
			reason: "other",
			note: "Đơn thử của test mua sắm thật, tự hủy",
		}),
	/**
	 * Đổi tồn như nút "Đổi tồn → Điều chỉnh tồn" của màn sản phẩm: phiếu điều chỉnh ở kho chính (một dòng, số âm là giảm),
	 * ghi sổ ngay. Trả mã phiếu.
	 */
	adjustStock: async (variantId: string, quantity: number) => {
		const whs = await call<{ id: string }[]>(
			"GET",
			"/api/v1/inventory/warehouses",
		);
		const wh = whs[0];
		if (!wh) throw new Error("CRM không có kho");
		const doc = await call<{ id: string; version: number }>(
			"POST",
			"/api/v1/inventory/documents",
			{
				warehouseId: wh.id,
				kind: "adjust",
				note: "Test mua sắm thật: đổi tồn rồi trả lại",
			},
		);
		const withLines = await call<{ id: string; version: number }>(
			"PUT",
			`/api/v1/inventory/documents/${doc.id}/lines`,
			{
				version: doc.version,
				lines: [{ variantId, quantity }],
			},
		);
		const posted = await call<{ id: string; status: string; code?: string }>(
			"POST",
			`/api/v1/inventory/documents/${doc.id}/post`,
			{ version: withLines.version },
		);
		return posted;
	},
	/** Số có thể bán của một biến thể, cộng các kho. */
	available: async (variantId: string, productCode: string) => {
		const whs = await call<{ id: string }[]>(
			"GET",
			"/api/v1/inventory/warehouses",
		);
		let n = 0;
		for (const w of whs) {
			const page = await call<{
				items: { variantId: string; available: number }[];
			}>(
				"GET",
				`/api/v1/inventory/balances?warehouseId=${w.id}&q=${encodeURIComponent(productCode)}&limit=100`,
			);
			for (const b of page.items)
				if (b.variantId === variantId) n += b.available;
		}
		return n;
	},
};

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Đơn CRM theo id (đủ trường cho các lệnh có version). */
export const orderById = (id: string) =>
	call<CrmOrder & { id: string; version: number }>(
		"GET",
		`/api/v1/orders/${id}`,
	);

/**
 * Nhân viên xử lý đơn như trên màn CRM: xác nhận, tạo vận đơn với hãng giả "Hãng giao hàng A" của bản thử (không bao giờ
 * SPX), rồi hãng giả đẩy kiện tới từng bước. `until` là bước dừng: in_transit (đang giao) hay delivered (đã giao).
 */
export async function shipOrder(
	orderId: string,
	until: "in_transit" | "delivered",
) {
	if (!CARRIER)
		throw new Error("FAKECARRIER_URL chưa đặt (hãng giả của bản thử)");
	let o = await orderById(orderId);
	if (o.status === "new")
		o = await call("POST", `/api/v1/orders/${orderId}/confirm`, {
			version: o.version,
		});
	let ship = (
		await call<{
			items: { id: string; trackingCode?: string; status: string }[];
		}>("GET", `/api/v1/orders/${orderId}/shipments`)
	).items.find((s) => s.status !== "cancelled");
	if (!ship) {
		const accounts = await call<{
			items: { id: string; name: string; carrierKey: string }[];
		}>("GET", `/api/v1/orders/${orderId}/shipping-accounts`);
		const fake =
			accounts.items.find(
				(a) => a.carrierKey === "fake" && a.name === "Hãng giao hàng A",
			) ?? accounts.items.find((a) => a.carrierKey === "fake");
		if (!fake)
			throw new Error(`đơn ${orderId}: CRM thử không có hãng giả để giao`);
		await call("POST", `/api/v1/orders/${orderId}/shipments`, {
			carrierAccountId: fake.id,
		});
	}
	for (
		const deadline = Date.now() + 60_000;
		Date.now() < deadline;
		await sleep(1000)
	) {
		const list = await call<{
			items: { id: string; trackingCode?: string; status: string }[];
		}>("GET", `/api/v1/orders/${orderId}/shipments`);
		ship = list.items.find((s) => s.status !== "cancelled");
		if (ship?.trackingCode) break;
	}
	if (!ship?.trackingCode)
		throw new Error(`đơn ${orderId}: hãng giả không trả mã vận đơn`);
	const steps =
		until === "delivered"
			? ["picked_up", "in_transit", "delivered"]
			: ["picked_up", "in_transit"];
	for (const to of steps) {
		const r = await fetch(
			`${CARRIER}/admin/parcels/${encodeURIComponent(ship.trackingCode)}/advance`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ to }),
			},
		);
		// Kiện đã ở bước đó (chạy lại) thì hãng giả báo lỗi: bỏ qua, CRM vẫn được đồng bộ bên dưới.
		if (!r.ok && r.status !== 409 && r.status !== 400)
			throw new Error(`hãng giả đẩy ${to} → ${r.status}`);
	}
	// Đơn CRM vẫn "confirmed" khi đang giao; trạng thái giao nằm ở vận đơn (shipping → delivered).
	for (const deadline = Date.now() + 120_000; ; ) {
		await call("POST", `/api/v1/shipments/${ship.id}/sync`).catch((e: Error) =>
			console.log("đồng bộ vận đơn:", e.message),
		);
		await sleep(3000);
		o = await orderById(orderId);
		const s = (
			await call<{ items: { id: string; status: string }[] }>(
				"GET",
				`/api/v1/orders/${orderId}/shipments`,
			)
		).items.find((x) => x.id === ship?.id);
		if (
			until === "delivered"
				? o.status === "delivered"
				: s?.status === "shipping"
		)
			return o;
		if (Date.now() > deadline)
			throw new Error(
				`đơn ${orderId} chưa tới ${until} trên CRM (đơn ${o.status}, vận đơn ${s?.status})`,
			);
	}
}

const returned = new Set<string>(); // đơn đã nhận hoàn trong lượt chạy

/** Khách trả hàng: nhân viên lập phiếu hoàn cả đơn và nhận hàng về kho (còn bán được). */
export async function returnOrder(orderId: string, reason: string) {
	const o = await call<{ items: { id: string; qty: number }[] }>(
		"GET",
		`/api/v1/orders/${orderId}`,
	);
	const ret = await call<{ id: string; version: number }>(
		"POST",
		`/api/v1/orders/${orderId}/returns`,
		{
			kind: "customer_return",
			lines: o.items.map((i) => ({ orderItemId: i.id, qty: i.qty })),
			reason,
		},
	);
	await call("POST", `/api/v1/returns/${ret.id}/receive`, {
		version: ret.version,
		lines: o.items.map((i) => ({ orderItemId: i.id, condition: "sellable" })),
	});
	returned.add(orderId);
}

/** Dọn một đơn thử: chưa giao thì hủy; đã giao mà chưa hoàn thì nhận hoàn. Không ném lỗi (dọn dẹp). */
export async function cleanupOrder(code: string) {
	try {
		const o = await crm.findOrder(code);
		// CRM tự tạo một đơn "trả hàng" cho mỗi phiếu hoàn (cùng SĐT khách): không phải đơn cần dọn.
		if (!o || o.orderType === "customer_return") return;
		const ships = (
			await call<{ items: { status: string }[] }>(
				"GET",
				`/api/v1/orders/${o.id}/shipments`,
			)
		).items.filter((x) => x.status !== "cancelled");
		// Đã có vận đơn (hãng giả đã nhận kiện): hủy chỉ làm đơn kẹt ở "chờ hủy"; giao nốt rồi nhận hoàn.
		if (o.status === "new" || (o.status === "confirmed" && ships.length === 0))
			await crm.cancelOrder(o);
		else if (o.status === "confirmed") {
			await shipOrder(o.id, "delivered");
			await returnOrder(o.id, "TEST-E2E: dọn đơn thử");
		} else if (o.status === "delivered" && !returned.has(o.id))
			await returnOrder(o.id, "TEST-E2E: dọn đơn thử");
		console.log(
			"dọn đơn thử",
			code,
			"→",
			(await crm.findOrder(code))?.status,
			returned.has(o.id) ? "(đã nhận hoàn)" : "",
		);
	} catch (e) {
		console.log("không dọn được đơn thử", code, e);
	}
}
