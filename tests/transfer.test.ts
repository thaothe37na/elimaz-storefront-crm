// The QR payment screen's decisions, apart from React: which screen, the countdown, and the payment line of an order.
import { describe, expect, it } from "vitest";
import type { Transfer } from "../src/features/checkout/contracts";
import {
	clock,
	msLeft,
	paymentLine,
	transferPhase,
} from "../src/features/checkout/transfer";
import { hidePaymentToken } from "../src/features/checkout/payment-path";
import { parseCspReports } from "../src/server/security/csp-report";
import { cleanPath } from "../src/server/notify/errors";

const payment = (status: Transfer["status"]) => ({ status }) as Transfer;

describe("which screen", () => {
	it("pending inside the deadline: the QR; the deadline passed but the CRM still says pending: being checked", () => {
		expect(transferPhase({ payment: payment("pending") }, 1000)).toBe("qr");
		expect(transferPhase({ payment: payment("pending") }, 0)).toBe("checking");
	});
	it("only the CRM says paid, even after the deadline", () => {
		expect(transferPhase({ payment: payment("paid") }, -5000)).toBe("paid");
	});
	it("overdue only when the order really is cancelled; staff may have kept it", () => {
		expect(
			transferPhase(
				{ payment: payment("expired"), orderStatus: "Cancelled" },
				-1,
			),
		).toBe("overdue");
		expect(
			transferPhase(
				{ payment: payment("expired"), orderStatus: "Preparing" },
				-1,
			),
		).toBe("closed");
		// A link from staff: its end does not cancel the order.
		expect(transferPhase({ payment: payment("expired") }, -1)).toBe("closed");
	});
	it("the code is over but the order has all its money (attached by staff, or late): paid, unless the order is cancelled", () => {
		for (const status of ["cancelled", "expired"] as const) {
			const d = { payment: payment(status), settledTotal: 480_000 };
			expect(transferPhase({ ...d, orderStatus: "Preparing" }, -1)).toBe("paid");
			expect(transferPhase({ ...d, orderStatus: "Delivered" }, -1)).toBe("paid");
			for (const orderStatus of [
				"Cancelled",
				"ShipmentCancelled",
				"Deleted",
			] as const)
				expect(transferPhase({ ...d, orderStatus }, -1)).not.toBe("paid");
			expect(
				transferPhase(
					{ payment: payment(status), orderStatus: "Preparing" },
					-1,
				),
			).toBe("closed");
		}
	});
	it("cancelled, or shipped, or nothing to pay", () => {
		expect(transferPhase({ payment: payment("cancelled") }, 1000)).toBe(
			"closed",
		);
		expect(transferPhase({ payment: null, closed: "shipped" }, 0)).toBe(
			"shipped",
		);
		expect(transferPhase({ payment: null }, 0)).toBe("none");
	});
	it("a link whose order got its money another way: paid", () => {
		expect(transferPhase({ payment: null, closed: "paid" }, 0)).toBe("paid");
	});
	it("moved to cash on delivery: only when the server says what is left to pay", () => {
		const d = { payment: payment("cancelled"), cashDue: 380_000 };
		expect(transferPhase({ ...d, orderStatus: "Preparing" }, 1000)).toBe(
			"cash",
		);
		expect(
			transferPhase(
				{ payment: payment("cancelled"), orderStatus: "Cancelled" },
				1000,
			),
		).toBe("closed");
	});
});

describe("the countdown", () => {
	it("follows the server's clock: a phone 10 minutes ahead does not lose 10 minutes", () => {
		const phone = Date.parse("2026-12-31T10:10:00Z");
		expect(
			msLeft("2026-12-31T10:30:00Z", {
				serverNow: "2026-12-31T10:00:00Z",
				at: phone,
			}, phone + 60_000),
		).toBe(29 * 60_000);
	});
	it("reads mm:ss, hours when a link lasts longer, never negative", () => {
		expect(clock(29 * 60_000 + 5_000)).toBe("29:05");
		expect(clock(24 * 3600_000 - 1000)).toBe("23:59:59");
		expect(clock(-5)).toBe("00:00");
	});
});

describe("the payment line of an order", () => {
	const order = {
		status: "AwaitingConfirmation",
		paymentMethod: "bank_qr",
		paymentStatus: "unpaid",
		payableTotal: 480_000,
		merchandiseTotal: 450_000,
	} as Parameters<typeof paymentLine>[0];
	const line = (o: Partial<typeof order>) =>
		paymentLine({ ...order, ...o }).replace(/\u00a0/g, " ");
	it.each([
		[{ status: "AwaitingPayment" }, "Chờ chuyển khoản"],
		[{ paymentStatus: "paid", prepaidTotal: 480_000 }, "Đã thanh toán"],
		[
			{ status: "AwaitingPayment", paymentStatus: "partial", prepaidTotal: 100_000 },
			"Đã nhận 100.000 ₫, còn 380.000 ₫",
		],
		[
			{ status: "Cancelled", paymentStatus: "partial", prepaidTotal: 100_000 },
			"Đã nhận 100.000 ₫",
		],
		[{ status: "Cancelled" }, "Chưa thanh toán"],
		[{ paymentStatus: "refunded" }, "Đã hoàn tiền"],
		[{ paymentMethod: "cod" }, "Chưa thu tiền"],
		// Staff kept an unpaid transfer order going: it is paid on delivery.
		[{ status: "Preparing" }, "Chưa thu tiền"],
		[{ paymentMethod: "cod", status: "Delivered" }, "Đã thanh toán khi nhận hàng"],
		[
			{ paymentMethod: "cod", status: "Delivered", paymentStatus: "paid" },
			"Đã thanh toán khi nhận hàng",
		],
	] as const)("%j", (o, text) => {
		expect(line(o as Partial<typeof order>)).toBe(text);
	});
});

describe("a payment link's token stays out of reports", () => {
	const token = "Abc_-123".repeat(4);
	it("paths", () => {
		expect(hidePaymentToken(`/thanh-toan/${token}`)).toBe("/thanh-toan/…");
		expect(hidePaymentToken("/don-hang/abc")).toBe("/don-hang/abc");
		expect(hidePaymentToken("/thong-tin/thanh-toan")).toBe(
			"/thong-tin/thanh-toan",
		);
	});
	it("code error reports and CSP reports", () => {
		expect(cleanPath(`GET /thanh-toan/${token}?x=1`)).toBe(
			"GET /thanh-toan/…",
		);
		const [v] = parseCspReports(
			JSON.stringify({
				"csp-report": {
					"document-uri": `https://elimaz.com.vn/thanh-toan/${token}`,
					"blocked-uri": "https://www.google.com",
					"effective-directive": "img-src",
				},
			}),
		);
		expect(v.page).toBe("/thanh-toan/…");
	});
});
