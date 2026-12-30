import { orderLabel, orderTone } from "../../features/checkout/order-status";
import type { readCommerce } from "./read";

/** One card of the account's order list. */
export type AccountOrder = {
	publicRef: string;
	/** The CRM's order code; an order still on its way there has none. */
	name: string;
	/** The order page opens (the CRM has the order). */
	open: boolean;
	/** The shop deleted the order: no items, no money, as on its page. */
	deleted: boolean;
	label: string;
	tone: "ok" | "bad" | "";
	date: string;
	/** Pieces in the order, and how many of them are not the piece shown. */
	pieces: number;
	others: number;
	product: string;
	photo?: string;
	total: number;
};
const day = new Intl.DateTimeFormat("vi-VN", {
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
	timeZone: "Asia/Ho_Chi_Minh",
});
/** Everything the account's order cards show, newest first; `show` limits the cards, never `count`. */
export async function accountOrders(
	api: Pick<
		ReturnType<typeof readCommerce>,
		"customerOrderList" | "cartProducts"
	>,
	customerId: string,
	show = Number.POSITIVE_INFINITY,
): Promise<{ orders: AccountOrder[]; count: number }> {
	const all = await api.customerOrderList(customerId);
	const rows = all.slice(0, show);
	const ids = [...new Set(rows.flatMap((o) => o.lines[0]?.variantId ?? []))];
	const products: ReturnType<typeof api.cartProducts>["items"] = [];
	for (let i = 0; i < ids.length; i += 30)
		products.push(...api.cartProducts(ids.slice(i, i + 30)).items);
	return {
		count: all.length,
		orders: rows.map((o) => {
			const first = o.lines[0];
			const product = products.find((p) =>
				p.variants.some((v) => v.id === first?.variantId),
			);
			const color = product?.variants.find(
				(v) => v.id === first?.variantId,
			)?.color;
			const pieces = o.lines.reduce((n, l) => n + l.quantity, 0);
			return {
				publicRef: o.publicRef,
				name: o.code ?? (o.pending ? "Đơn vừa đặt" : o.publicRef),
				open: !o.pending,
				deleted: o.status === "Deleted",
				label: o.unconfirmed
					? "Đang đối chiếu"
					: o.pending
						? "Đang tiếp nhận"
						: orderLabel(o.status),
				tone: o.pending ? "" : orderTone(o.status),
				date: day.format(new Date(o.createdAt)),
				pieces,
				others: pieces - (first?.quantity ?? 0),
				product: product?.name ?? "Sản phẩm đã đặt",
				photo: color ? product?.galleryByColor[color]?.[0]?.url : undefined,
				total: o.total,
			};
		}),
	};
}
