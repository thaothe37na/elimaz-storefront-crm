import { money } from "../format/money";
import type { PublicOrder, Transfer } from "./contracts";

/** What the QR screen knows: the CRM's word, passed on by the server. */
export type TransferData = {
	payment: Transfer | null;
	/** Money already received for the order (a link does not say). */
	received?: number;
	/** The order's total, only when the money received covers it (orderPaymentSchema). */
	settledTotal?: number;
	/** The order as it is now; a link does not say, and its end cancels nothing. */
	orderStatus?: PublicOrder["status"];
	/** Moved to cash on delivery: what is left to pay (orderPaymentSchema). */
	cashDue?: number;
	closed?: "shipped" | "paid";
	serverNow: string;
};
export type TransferPhase =
	| "qr"
	/** The deadline passed here, but the CRM still looks at the bank a last time. */
	| "checking"
	| "paid"
	| "overdue"
	| "shipped"
	/** Staff moved the order to cash on delivery. */
	| "cash"
	/** The code no longer works for another reason (order cancelled by someone, link over, replaced). */
	| "closed"
	| "none";

export function transferPhase(
	d: Pick<
		TransferData,
		"payment" | "orderStatus" | "closed" | "settledTotal" | "cashDue"
	>,
	left: number,
): TransferPhase {
	if (d.closed) return d.closed;
	// Staff attached the money by hand (the CRM closes the code as cancelled), or restored an order paid too late: the
	// code is over, the order is paid. A cancelled order never is, whatever money came.
	const settled =
		!!d.settledTotal &&
		!["Cancelled", "ShipmentCancelled", "Deleted"].includes(
			d.orderStatus ?? "Cancelled",
		);
	switch (d.payment?.status) {
		case "paid":
			return "paid";
		case "pending":
			return left > 0 ? "qr" : "checking";
		case "expired":
			if (settled) return "paid";
			return d.orderStatus === "Cancelled" ? "overdue" : "closed";
		case "cancelled":
			if (settled) return "paid";
			return d.cashDue ? "cash" : "closed";
		default:
			return "none";
	}
}

/** Time left by the server's clock; `at` is this device's clock when the answer came. */
export const msLeft = (
	expiresAt: string,
	answer: { serverNow: string; at: number },
	now: number,
) => Date.parse(expiresAt) - (Date.parse(answer.serverNow) + now - answer.at);

export function clock(ms: number) {
	const s = Math.max(0, Math.floor(ms / 1000));
	const two = (n: number) => String(n).padStart(2, "0");
	const hours = Math.floor(s / 3600);
	return `${hours ? `${two(hours)}:` : ""}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** "Thanh toán" on an order. */
export function paymentLine(
	order: Pick<
		PublicOrder,
		| "status"
		| "paymentMethod"
		| "paymentStatus"
		| "prepaidTotal"
		| "payableTotal"
		| "merchandiseTotal"
	>,
) {
	const prepaid = order.prepaidTotal ?? 0;
	const cancelled =
		order.status === "Cancelled" || order.status === "ShipmentCancelled";
	if (order.paymentStatus === "refunded") return "Đã hoàn tiền";
	if (order.paymentStatus === "partial") {
		const rest = (order.payableTotal ?? order.merchandiseTotal) - prepaid;
		return `Đã nhận ${money(prepaid)}${!cancelled && rest > 0 ? `, còn ${money(rest)}` : ""}`;
	}
	if (order.status === "Delivered" && !prepaid)
		return "Đã thanh toán khi nhận hàng";
	if (order.paymentStatus === "paid") return "Đã thanh toán";
	if (order.status === "AwaitingPayment") return "Chờ chuyển khoản";
	if (cancelled && order.paymentMethod === "bank_qr") return "Chưa thanh toán";
	return "Chưa thu tiền";
}
