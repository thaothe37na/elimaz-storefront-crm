// Bank transfer by VietQR (CRM plan "thanh toán trực tuyến", việc 10), against the fake CRM: the order sent as
// bank_qr, the shop's switch, the transfer the QR screen asks for, the payment on the order, and staff's links.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	crmProduct,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import {
	type FakeCrm,
	fakeClosedLink,
	fakeExpireOrder,
	fakeKeepOrder,
	fakePayment,
	fakePayOrder,
	startFakeCrm,
} from "../../../tests/support/fake-crm";
import {
	orderPaymentSchema,
	orderSchema,
	paymentLinkSchema,
} from "../../features/checkout/contracts";
import { createHandler } from "../commerce/http";
import {
	type Config,
	createCommerce,
	stopCrmOrderTimers,
} from "../commerce/service";
import { resetRateLimits } from "../security/rate-limit";
import { bankQrOption } from "../site/current";
import { createCatalogSync } from "./catalog-sync";
import { createCrmClient } from "./client";
import { CRM_VARIANT_PREFIX } from "./mapping";
import { forgetOrderViews, publicStatusOf } from "./orders";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

const OWNER = "a".repeat(64);
const W1 = CRM_VARIANT_PREFIX + variantId(1, 0);
const TOKEN = "Abc_-123".repeat(4);
const recipient = {
	name: "Nguyễn Thị Lan",
	mobile: "0912345678",
	address: "12 Phố Huế, tầng 3",
	cityId: 1,
	wardId: 4,
	locationVersion: "v2" as const,
};

describe("bank transfer by QR", () => {
	let crm: FakeCrm;
	let dir: string;
	let alerts: string[];
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-pay-"));
		alerts = [];
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [crmProduct(1)];
		crm.state.priceOrders = true;
		crm.state.webSite = {
			household: false,
			payment: { bankQrEnabled: true, expiresMinutes: 30 },
		};
		crm.state.shipping.fallbackFee = 30_000;
		await createCatalogSync({
			client: createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey }),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		stopCrmOrderTimers();
		resetCrmRuntimes();
		forgetOrderViews();
		resetRateLimits();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const config = (): Config => ({
		mode: "crm",
		deployment: "live",
		origin: "https://elimaz.com.vn",
		dataDir: dir,
		crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
		crmBackground: false,
		freeShipThreshold: null,
		notify: (text) => alerts.push(text),
	});
	const api = () => createCommerce(config());
	async function quote() {
		const lines = [{ variantId: W1, quantity: 1 }];
		const ship = await api().shippingOptions(OWNER, { lines, recipient });
		return api().quote(OWNER, {
			lines,
			recipient,
			shippingOptionRef: ship.options[0].ref,
		});
	}
	const checkout = (
		q: { id: string; version: number },
		paymentMethod?: string,
		n = 1,
	) =>
		api().checkout(OWNER, {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: `checkout-key-${String(n).padStart(8, "0")}`,
			...(paymentMethod ? { paymentMethod } : {}),
		});
	const sent = () =>
		crm.requests
			.filter((r) => r.operation === "webCreateOrder")
			.map((r) => r.body as { paymentMethod?: string; externalRef: string });
	async function placed(method = "bank_qr") {
		const r = await checkout(await quote(), method);
		return r.orderRef as string;
	}

	describe("placing the order", () => {
		it("bank_qr goes to the CRM; the order waits for the transfer", async () => {
			const ref = await placed();
			expect(sent()[0].paymentMethod).toBe("bank_qr");
			const order = await api().order(OWNER, ref);
			expect(orderSchema.parse(order)).toMatchObject({
				status: "AwaitingPayment",
				paymentMethod: "bank_qr",
				paymentStatus: "unpaid",
			});
		});

		it("the account's order list says it is waiting too, until the money is there", async () => {
			const q = await quote();
			const r = await api().checkout(
				OWNER,
				{
					quoteId: q.id,
					quoteVersion: q.version,
					idempotencyKey: "checkout-key-customer1",
					paymentMethod: "bank_qr",
				},
				"customer-1",
			);
			const status = async () =>
				(await api().customerOrderList("customer-1"))[0].status;
			expect(await status()).toBe("AwaitingPayment");
			fakePayOrder(
				crm,
				r.orderRef!,
				crm.state.payments.get(r.orderRef!)!.amount,
			);
			expect(await status()).toBe("AwaitingConfirmation");
		});

		it("staff moved the order to cash: no longer waiting for a transfer", async () => {
			const ref = await placed();
			crm.state.payments.set(ref, {
				...crm.state.payments.get(ref)!,
				status: "cancelled",
			});
			expect(await api().order(OWNER, ref)).toMatchObject({
				status: "AwaitingConfirmation",
			});
		});

		it("no method, or cod: the request stays as it was before transfers", async () => {
			const ref = await placed("cod");
			expect(sent()[0]).not.toHaveProperty("paymentMethod");
			expect(await api().order(OWNER, ref)).toMatchObject({
				paymentMethod: "cod",
				paymentStatus: "unpaid",
			});
		});

		it("an unknown method is refused before anything is sent", async () => {
			await expect(checkout(await quote(), "momo")).rejects.toMatchObject({
				code: "INVALID_INPUT",
			});
			expect(sent()).toHaveLength(0);
		});

		it("the shop switched transfers off meanwhile: no order; the same quote and key go through as cod", async () => {
			crm.state.webSite.payment = { bankQrEnabled: false, expiresMinutes: 30 };
			const q = await quote();
			await expect(checkout(q, "bank_qr")).rejects.toMatchObject({
				code: "PAYMENT_METHOD_UNAVAILABLE",
				status: 409,
			});
			expect(crm.state.orders.size).toBe(0);
			expect((await checkout(q, "cod")).status).toBe("ACCEPTED");
			expect(crm.state.orders.size).toBe(1);
		});

		it("double click with the other method: still one order, as first sent", async () => {
			const q = await quote();
			const a = await checkout(q, "bank_qr", 1);
			const b = await checkout(q, "cod", 2);
			expect(b.orderRef).toBe(a.orderRef);
			expect(crm.state.orders.size).toBe(1);
			expect(await api().order(OWNER, a.orderRef!)).toMatchObject({
				paymentMethod: "bank_qr",
			});
		});

		it("switched off before the queue's resend: no order, staff told once", async () => {
			const q = await quote();
			crm.down();
			expect((await checkout(q, "bank_qr")).status).toBe("PROCESSING");
			crm.up();
			crm.state.webSite.payment = { bankQrEnabled: false, expiresMinutes: 30 };
			await api().recoverStuck(Date.now() + 200_000);
			expect(crm.state.orders.size).toBe(0);
			expect(alerts.filter((a) => a.includes("chuyển khoản"))).toHaveLength(1);
			await api().recoverStuck(Date.now() + 900_000);
			expect(
				crm.requests.filter((r) => r.operation === "webCreateOrder").length,
			).toBe(1);
		});
	});

	describe("the QR screen asks for the transfer", () => {
		it("pending: what the CRM gave, with the server's clock", async () => {
			const ref = await placed();
			const p = await api().orderPayment(OWNER, ref);
			expect(orderPaymentSchema.safeParse(p).success).toBe(true);
			expect(p.payment).toEqual(crm.state.payments.get(ref));
			expect(p.received).toBe(0);
			expect(p.orderStatus).toBe("AwaitingPayment");
			expect(Math.abs(Date.parse(p.serverNow) - Date.now())).toBeLessThan(5000);
		});

		it("enough money: paid at once, on the order too, though the order was read a moment before", async () => {
			const ref = await placed();
			await api().order(OWNER, ref);
			fakePayOrder(crm, ref, crm.state.payments.get(ref)!.amount);
			expect(await api().orderPayment(OWNER, ref)).toMatchObject({
				payment: { status: "paid" },
				orderStatus: "AwaitingConfirmation",
			});
			expect(await api().order(OWNER, ref)).toMatchObject({
				paymentStatus: "paid",
				status: "AwaitingConfirmation",
			});
		});

		it("too little: still pending with the same code, and how much arrived", async () => {
			const ref = await placed();
			fakePayOrder(crm, ref, 100_000);
			const p = await api().orderPayment(OWNER, ref);
			expect(p).toMatchObject({
				payment: { status: "pending" },
				received: 100_000,
			});
			expect(await api().order(OWNER, ref)).toMatchObject({
				paymentStatus: "partial",
				prepaidTotal: 100_000,
			});
		});

		it("too much: paid, with all that arrived", async () => {
			const ref = await placed();
			const due = crm.state.payments.get(ref)!.amount;
			fakePayOrder(crm, ref, due + 50_000);
			expect(await api().orderPayment(OWNER, ref)).toMatchObject({
				payment: { status: "paid", amount: due },
				received: due + 50_000,
			});
		});

		it("overdue: expired and the order cancelled", async () => {
			const ref = await placed();
			await api().order(OWNER, ref);
			fakeExpireOrder(crm, ref);
			expect(await api().orderPayment(OWNER, ref)).toMatchObject({
				payment: { status: "expired" },
				orderStatus: "Cancelled",
			});
		});

		it.each(["cancelled", "expired"] as const)(
			"attempt %s, all the money on the order: says so, with the order's total",
			async (attempt) => {
				const ref = await placed();
				const due = crm.state.orderViews.get(ref)!.grandTotal;
				if (attempt === "expired") fakeExpireOrder(crm, ref);
				fakeKeepOrder(crm, ref, { received: due + 20_000, attempt });
				const p = await api().orderPayment(OWNER, ref);
				expect(orderPaymentSchema.safeParse(p).success).toBe(true);
				expect(p).toMatchObject({
					payment: { status: attempt },
					received: due + 20_000,
					settledTotal: due,
					orderStatus: "Preparing",
				});
			},
		);

		it("not settled: kept to be paid on delivery, part of the money, or paid in cash on delivery", async () => {
			const ref = await placed();
			for (const received of [0, 100_000]) {
				fakeKeepOrder(crm, ref, { received, attempt: "cancelled" });
				expect(await api().orderPayment(OWNER, ref)).not.toHaveProperty(
					"settledTotal",
				);
			}
			fakeKeepOrder(crm, ref, { received: 0, attempt: "cancelled" });
			crm.state.orderViews.set(ref, {
				...crm.state.orderViews.get(ref)!,
				status: "delivered",
				displayStatus: "delivered",
				paymentStatus: "paid",
			});
			expect(await api().orderPayment(OWNER, ref)).not.toHaveProperty(
				"settledTotal",
			);
		});

		it.each([0, 100_000])(
			"staff moved the order to cash, %i received: what is left to pay on delivery",
			async (received) => {
				const ref = await placed();
				const total = crm.state.orderViews.get(ref)!.grandTotal;
				fakeKeepOrder(crm, ref, { received, attempt: "cancelled" });
				const p = await api().orderPayment(OWNER, ref);
				expect(orderPaymentSchema.parse(p).cashDue).toBe(total - received);
			},
		);

		it("no amount to pay on delivery: all the money is here, the code is not over, or the order is not to be delivered", async () => {
			const ref = await placed();
			const due = async () => (await api().orderPayment(OWNER, ref)).cashDue;
			expect(await due()).toBeUndefined();
			const total = crm.state.orderViews.get(ref)!.grandTotal;
			fakeKeepOrder(crm, ref, { received: total, attempt: "cancelled" });
			expect(await due()).toBeUndefined();
			fakeKeepOrder(crm, ref, { received: 0, attempt: "expired" });
			expect(await due()).toBeUndefined();
			fakeKeepOrder(crm, ref, { received: 0, attempt: "cancelled" });
			const view = crm.state.orderViews.get(ref)!;
			for (const status of ["cancelled", "delivered"] as const) {
				forgetOrderViews();
				crm.state.orderViews.set(ref, {
					...view,
					status,
					displayStatus: status,
				});
				expect(await due()).toBeUndefined();
			}
		});

		it("staff changed the amount: the new code and amount", async () => {
			const ref = await placed();
			const next = fakePayment({ amount: 777_000 });
			crm.state.payments.set(ref, next);
			expect(await api().orderPayment(OWNER, ref)).toMatchObject({
				payment: { amount: 777_000, transferCode: next.transferCode },
			});
		});

		it("a cod order has none", async () => {
			const ref = await placed("cod");
			expect(await api().orderPayment(OWNER, ref)).toMatchObject({
				payment: null,
			});
		});

		it("someone else's order: not found; the CRM is not asked", async () => {
			const ref = await placed();
			await expect(
				api().orderPayment("b".repeat(64), ref),
			).rejects.toMatchObject({ code: "NOT_FOUND" });
			expect(
				crm.requests.some((r) => r.operation === "getWebOrderPayment"),
			).toBe(false);
		});

		it("CRM down: 503, never 'paid' or 'expired'", async () => {
			const ref = await placed();
			crm.down();
			await expect(api().orderPayment(OWNER, ref)).rejects.toMatchObject({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
		});

		it("an answer without what is needed to pay is never shown", async () => {
			const ref = await placed();
			crm.state.payments.set(ref, {
				...crm.state.payments.get(ref)!,
				qrPayload: "",
			});
			await expect(api().orderPayment(OWNER, ref)).rejects.toMatchObject({
				code: "CRM_UNAVAILABLE",
			});
		});
	});

	describe("the payment on the order", () => {
		it("once seen paid it stays so while the CRM is down", async () => {
			const ref = await placed();
			fakePayOrder(crm, ref, crm.state.payments.get(ref)!.amount);
			await api().order(OWNER, ref);
			forgetOrderViews();
			crm.down();
			expect(await api().order(OWNER, ref)).toMatchObject({
				paymentStatus: "paid",
			});
		});

		it("an order stored before this change (NOT_COLLECTED) still opens", async () => {
			const ref = await placed("cod");
			const db = new Database(join(dir, "commerce.sqlite"));
			db.prepare(
				"UPDATE orders SET payload=json_remove(json_set(payload,'$.order.paymentStatus','NOT_COLLECTED'),'$.order.paymentMethod') WHERE id=?",
			).run(ref);
			db.close();
			const order = await api().order(OWNER, ref);
			expect(orderSchema.parse(order)).toMatchObject({
				paymentMethod: "cod",
				paymentStatus: "unpaid",
			});
		});

		it("awaiting_payment has its own status, not 'being checked'", () => {
			expect(publicStatusOf("awaiting_payment")).toBe("AwaitingPayment");
		});
	});

	describe("staff's payment link", () => {
		const link = (body: unknown, origin = "https://elimaz.com.vn") =>
			createHandler(config())(
				new Request("https://elimaz.com.vn/commerce/v1/payment-links", {
					method: "POST",
					headers: { "content-type": "application/json", origin },
					body: JSON.stringify(body),
				}),
				["payment-links"],
			);

		it("pending: the order code and the transfer", async () => {
			const payment = fakePayment();
			crm.state.paymentLinks.set(TOKEN, { orderCode: "DH000123", payment });
			const r = await link({ token: TOKEN });
			expect(r.status).toBe(200);
			expect(r.headers.get("cache-control")).toBe("private, no-store");
			const { data } = await r.json();
			expect(paymentLinkSchema.safeParse(data).success).toBe(true);
			expect(data).toMatchObject({
				orderCode: "DH000123",
				payment,
			});
		});

		it.each(["shipped", "paid"] as const)(
			"closed, %s: says why; nothing to pay with leaves the server",
			async (reason) => {
				crm.state.paymentLinks.set(TOKEN, fakeClosedLink("cancelled", reason));
				const r = await link({ token: TOKEN });
				expect(r.status).toBe(200);
				const { data } = await r.json();
				expect(paymentLinkSchema.safeParse(data).success).toBe(true);
				expect(data).toMatchObject({ orderCode: "DH000777", closed: reason });
				expect(data.payment).toBeNull();
			},
		);

		it("paid another way after its deadline: paid, not over", async () => {
			crm.state.paymentLinks.set(TOKEN, fakeClosedLink("expired", "paid"));
			const { data } = await (await link({ token: TOKEN })).json();
			expect(data).toMatchObject({ closed: "paid", payment: null });
		});

		it("over its deadline: an answer, though the CRM leaves the QR and the account empty", async () => {
			crm.state.paymentLinks.set(TOKEN, fakeClosedLink("expired"));
			const r = await link({ token: TOKEN });
			expect(r.status).toBe(200);
			const { data } = await r.json();
			expect(paymentLinkSchema.safeParse(data).success).toBe(true);
			expect(data.payment.status).toBe("expired");
			expect(data.closed).toBeUndefined();
		});

		it.each(["qrPayload", "accountNumber"] as const)(
			"still to pay but no %s: no answer, never a QR screen without it",
			async (field) => {
				crm.state.paymentLinks.set(TOKEN, {
					orderCode: "DH000777",
					payment: { ...fakePayment(), [field]: "" },
				});
				expect((await link({ token: TOKEN })).status).toBe(503);
			},
		);

		it("wrong or cancelled: 404", async () => {
			expect((await link({ token: TOKEN })).status).toBe(404);
		});

		it("not the shape of a token: 404 without asking the CRM", async () => {
			for (const token of ["../orders", "", "a".repeat(500), 5])
				expect((await link({ token })).status).toBe(404);
			expect(
				crm.requests.some((r) => r.operation === "getWebPaymentLink"),
			).toBe(false);
		});

		it("guessing is limited per visitor", async () => {
			let last = 0;
			for (let i = 0; i < 200 && last !== 429; i++)
				last = (await link({ token: TOKEN })).status;
			expect(last).toBe(429);
		});

		it("the token is never logged, whatever the CRM answers", async () => {
			const lines: unknown[] = [];
			const spies = (["log", "warn", "error"] as const).map((m) =>
				vi.spyOn(console, m).mockImplementation((...a) => {
					lines.push(...a);
				}),
			);
			await link({ token: TOKEN });
			crm.script("getWebPaymentLink", {
				kind: "error",
				status: 403,
				error: "forbidden",
			});
			await link({ token: TOKEN });
			crm.down();
			expect((await link({ token: TOKEN })).status).toBe(503);
			for (const s of spies) s.mockRestore();
			expect(
				lines
					.map((l) => (l instanceof Error ? l.stack : JSON.stringify(l)))
					.join("\n"),
			).not.toContain(TOKEN);
		});
	});

	it("the shop's switch as the checkout reads it", () => {
		const on = { bankQrEnabled: true, expiresMinutes: 30 };
		expect(bankQrOption({ household: false, payment: on })).toEqual({
			minutes: 30,
		});
		expect(
			bankQrOption({
				household: false,
				payment: { ...on, bankQrEnabled: false },
			}),
		).toBeNull();
		// An older CRM, or no answer yet: cash on delivery only.
		expect(bankQrOption({ household: false })).toBeNull();
		expect(bankQrOption(null)).toBeNull();
	});
});
