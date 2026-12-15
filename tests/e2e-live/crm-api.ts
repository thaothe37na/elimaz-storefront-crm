// Gọi CRM thử (crm.elimaz.com.vn) từ test mua sắm thật: đọc đơn, số tồn, sửa giá rồi trả lại, hủy đơn thử.
// CRM_GATEWAY là cổng nội bộ của bản thử (đường nối ssh tới gateway, nhân viên chu-shop của bản thử); không bao giờ là CRM
// thật của shop. Mọi lệnh ghi mang Idempotency-Key và Origin của màn nhân viên như màn CRM.
import { randomUUID } from "node:crypto";

const GW = process.env.CRM_GATEWAY ?? "http://127.0.0.1:18080";
const ORIGIN = "https://crm.elimaz.com.vn";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
	// Gateway của bản thử trả 502 vài giây khi API vừa khởi động lại: thử lại lệnh đọc tối đa 3 lần.
	for (let i = 0; method === "GET" && i < 3; i++) {
		const r = await fetch(GW + path, { headers: { Origin: ORIGIN } });
		if (r.status !== 502) return parse<T>(r, method, path);
		await new Promise((ok) => setTimeout(ok, 2000));
	}
	const res = await fetch(GW + path, {
		method,
		headers: {
			Origin: ORIGIN,
			"Content-Type": "application/json",
			...(body === undefined ? {} : { "Idempotency-Key": randomUUID() }),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return parse<T>(res, method, path);
}

async function parse<T>(res: Response, method: string, path: string): Promise<T> {
	const text = await res.text();
	if (!res.ok) throw new Error(`CRM ${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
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
	version?: number;
	items: { sku: string; variantId: string; qty: number; unitPrice: number }[];
}

export const crm = {
	product: (id: string) => call<CrmProduct>("GET", `/api/v1/catalog/products/${id}`),
	findProduct: async (code: string) => {
		const page = await call<{ items: { id: string; code: string }[] }>(
			"GET",
			`/api/v1/catalog/products?q=${encodeURIComponent(code)}&limit=20`,
		);
		const hit = page.items.find((p) => p.code === code);
		if (!hit) throw new Error(`CRM không có mẫu ${code}`);
		return crm.product(hit.id);
	},
	setVariant: (v: CrmVariant, patch: Partial<Pick<CrmVariant, "price" | "status">>) =>
		call<CrmVariant>("PATCH", `/api/v1/catalog/variants/${v.id}`, { version: v.version, ...patch }),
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
		const page = await call<{ items: { code: string }[] }>("GET", `/api/v1/orders?q=${encodeURIComponent(phone)}&limit=20`);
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
		const whs = await call<{ id: string }[]>("GET", "/api/v1/inventory/warehouses");
		const wh = whs[0];
		if (!wh) throw new Error("CRM không có kho");
		const doc = await call<{ id: string; version: number }>("POST", "/api/v1/inventory/documents", {
			warehouseId: wh.id,
			kind: "adjust",
			note: "Test mua sắm thật: đổi tồn rồi trả lại",
		});
		const withLines = await call<{ id: string; version: number }>("PUT", `/api/v1/inventory/documents/${doc.id}/lines`, {
			version: doc.version,
			lines: [{ variantId, quantity }],
		});
		const posted = await call<{ id: string; status: string; code?: string }>(
			"POST",
			`/api/v1/inventory/documents/${doc.id}/post`,
			{ version: withLines.version },
		);
		return posted;
	},
	/** Số có thể bán của một biến thể, cộng các kho. */
	available: async (variantId: string, productCode: string) => {
		const whs = await call<{ id: string }[]>("GET", "/api/v1/inventory/warehouses");
		let n = 0;
		for (const w of whs) {
			const page = await call<{ items: { variantId: string; available: number }[] }>(
				"GET",
				`/api/v1/inventory/balances?warehouseId=${w.id}&q=${encodeURIComponent(productCode)}&limit=100`,
			);
			for (const b of page.items) if (b.variantId === variantId) n += b.available;
		}
		return n;
	},
};
