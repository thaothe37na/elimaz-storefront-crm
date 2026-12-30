// Orders through the CRM (Task 212, M5-29), against the fake CRM (a real HTTP server): quote with the CRM's numbers,
// one order per appOrderId whatever happens on the wire, the local queue while the CRM is down, the status feed, the
// order page, cancel, delivered phones for the birthday gift, and the campaign rounding table shared with the CRM.
// [WB01] [WB03] [WB07] [WB10] [WB13] [WB14]
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	crmProduct,
	crmVariant,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import {
	type FakeCrm,
	fakeQuote,
	startFakeCrm,
	times,
} from "../../../tests/support/fake-crm";
import { orderSchema, quoteSchema } from "../../features/checkout/contracts";
import { accountOrders } from "../commerce/account-orders";
import { deliveredPhones } from "../birthday/delivered";
import {
	type Config,
	createCommerce,
	stopCrmOrderTimers,
} from "../commerce/service";
import { campaignPrice } from "../promotions/engine";
import { createCatalogSync } from "./catalog-sync";
import { createCrmClient } from "./client";
import { CRM_VARIANT_PREFIX } from "./mapping";
import {
	CrmQuoteMismatch,
	classifyCreate,
	couponErrorOf,
	forgetOrderViews,
	mapCrmQuote,
	nextDelay,
	orderKey,
	publicStatusOf,
	syncOrderChanges,
} from "./orders";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

const OWNER = "a".repeat(64);
const V1 = variantId(1, 0);
const V2 = variantId(1, 1);
const W1 = CRM_VARIANT_PREFIX + V1;
const W2 = CRM_VARIANT_PREFIX + V2;
const recipient = {
	name: "Nguyễn Thị Lan",
	mobile: "0912345678",
	address: "12 Phố Huế, tầng 3",
	cityId: 1,
	wardId: 4,
	locationVersion: "v2" as const,
};
const key = (n: number) => `checkout-key-${String(n).padStart(8, "0")}`;

describe("orders through the CRM (createCommerce, crm mode)", () => {
	let crm: FakeCrm;
	let dir: string;
	let alerts: string[];
	let extra: Partial<Config>;
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-orders-"));
		alerts = [];
		extra = {};
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [crmProduct(1), crmProduct(2)];
		crm.state.priceOrders = true;
		// One carrier at 30.000 ₫ on the CRM (Task 214: shipping options come from webShippingQuote).
		crm.state.shipping.carriers = [
			{
				accountId: "7e57ca11-0000-4000-8000-000000000007",
				carrierKey: "test",
				name: "Hãng thử",
				preferred: false,
				service: "Tiêu chuẩn",
				fee: 30_000,
			},
		];
		await createCatalogSync({
			client: client(),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		stopCrmOrderTimers();
		resetCrmRuntimes();
		forgetOrderViews();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const client = () =>
		createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
			timeoutMs: 400,
		});
	const api = () =>
		createCommerce({
			mode: "crm",
			deployment: "live",
			origin: "https://elimaz.com.vn",
			dataDir: dir,
			crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
			crmBackground: false,
			freeShipThreshold: null,
			notify: (text) => alerts.push(text),
			...extra,
		});
	const requests = (operation: string) =>
		crm.requests.filter((r) => r.operation === operation);
	const setPrice = (price: number) => {
		crm.state.products = [
			crmProduct(1, {
				variants: [0, 1, 2].map((k) => crmVariant(1, k, { price })),
			}),
			crmProduct(2),
		];
	};
	async function quote(
		o: {
			lines?: { variantId: string; quantity: number }[];
			couponCode?: string;
			receiver?: { name: string; mobile: string };
			clientIp?: string;
			/** The CRM stops between the fee (Task 214: from the CRM) and the quote. */
			downAfterShipping?: boolean;
		} = {},
	) {
		const lines = o.lines ?? [{ variantId: W1, quantity: 2 }];
		const ship = await api().shippingOptions(OWNER, { lines, recipient });
		if (o.downAfterShipping) crm.down();
		return api().quote(
			OWNER,
			{
				lines,
				recipient,
				shippingOptionRef: ship.options[0].ref,
				...(o.couponCode ? { couponCode: o.couponCode } : {}),
				...(o.receiver ? { receiver: o.receiver } : {}),
			},
			o.clientIp ? { clientIp: o.clientIp } : {},
		);
	}
	const checkout = (
		q: { id: string; version: number },
		k = key(1),
		ctx: { clientIp?: string } = {},
	) =>
		api().checkout(
			OWNER,
			{ quoteId: q.id, quoteVersion: q.version, idempotencyKey: k },
			undefined,
			ctx,
		);
	const created = () => requests("webCreateOrder");
	const sent = (i: number) =>
		created()[i].body as import("./client").CrmSchemas["WebOrderRequest"];

	describe("quote: the CRM's numbers [WB01] [WB13]", () => {
		it("sends the copy's price only to compare; shows and keeps the CRM's", async () => {
			setPrice(480_000); // the CRM moved on, the copy still says 450.000
			const q = await quote();
			expect(quoteSchema.safeParse(q).success).toBe(true);
			const asked = requests("webQuote").at(-1)?.body as {
				lines: { variantId: string; qty: number; quotedUnitPrice: number }[];
				shippingFee: number;
			};
			expect(asked.lines).toEqual([
				{ variantId: V1, qty: 2, quotedUnitPrice: 450_000 },
			]);
			expect(asked.shippingFee).toBe(30_000);
			expect(q.lines).toEqual([
				{ variantId: W1, quantity: 2, unitPrice: 480_000, lineTotal: 960_000 },
			]);
			expect(q.merchandiseTotal).toBe(960_000);
			expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 30_000 });
			expect(q.payableTotal).toBe(990_000);
			// Server-only bookkeeping never reaches the browser.
			expect(JSON.stringify(q)).not.toContain("fingerprint");
		});

		it("an amount from the browser is refused, never used", async () => {
			const ship = await api().shippingOptions(OWNER, {
				lines: [{ variantId: W1, quantity: 1 }],
				recipient,
			});
			await expect(
				api().quote(OWNER, {
					lines: [{ variantId: W1, quantity: 1, unitPrice: 1000 }],
					recipient,
					shippingOptionRef: ship.options[0].ref,
				}),
			).rejects.toMatchObject({ code: "INVALID_INPUT" });
			const q = await quote();
			await expect(
				api().checkout(OWNER, {
					quoteId: q.id,
					quoteVersion: q.version,
					idempotencyKey: key(9),
					payableTotal: 1000,
				}),
			).rejects.toMatchObject({ code: "INVALID_INPUT" });
			expect(created()).toHaveLength(0);
		});

		it("a CRM campaign: sale price per unit, list price kept", async () => {
			crm.state.campaigns.set(V1, { id: "c1", percent: 20, revision: 3 });
			const q = await quote();
			expect(q.lines[0]).toEqual({
				variantId: W1,
				quantity: 2,
				unitPrice: 360_000,
				lineTotal: 720_000,
				listPrice: 450_000,
			});
			expect(q.merchandiseTotal).toBe(720_000);
			expect(q.payableTotal).toBe(750_000);
			expect(q.promotion?.merchandiseBeforeDiscounts).toBe(720_000);
		});

		it("a coupon the CRM applies: the line share and the order amount", async () => {
			crm.state.coupons.set("GIAM50", { amount: 50_000 });
			const q = await quote({
				lines: [
					{ variantId: W1, quantity: 1 },
					{ variantId: W2, quantity: 1 },
				],
				couponCode: "giam50",
				clientIp: "203.0.113.7",
			});
			expect(q.promotion?.coupon).toEqual({ code: "GIAM50", amount: 50_000 });
			expect(q.lines.map((l) => l.discount)).toEqual([25_000, 25_000]);
			expect(q.merchandiseTotal).toBe(850_000);
			expect(q.payableTotal).toBe(880_000);
			const asked = requests("webQuote").at(-1)?.body as Record<
				string,
				unknown
			>;
			expect(asked.couponCode).toBe("GIAM50");
			expect(asked.customerPhone).toBe("0912345678");
			expect(asked.clientIp).toBe("203.0.113.7");
		});

		it("a coupon the CRM refuses: the reason shown, the order priced without it", async () => {
			crm.state.coupons.set("HETHAN", { reason: "expired" });
			const q = await quote({ couponCode: "HETHAN" });
			expect(q.promotion?.couponError).toBe("EXPIRED");
			expect(q.promotion?.coupon).toBeUndefined();
			expect(q.payableTotal).toBe(930_000);
			const asks = requests("webQuote").map(
				(r) => (r.body as { couponCode?: string }).couponCode,
			);
			expect(asks).toEqual(["HETHAN", undefined]);
			await checkout(q);
			expect(sent(0).couponCode).toBeUndefined();
			expect(crm.state.orders.size).toBe(1);
		});

		it("free shipping decided on the CRM's amount after campaign", async () => {
			extra = { freeShipThreshold: 800_000 };
			crm.state.campaigns.set(V1, { id: "c1", percent: 20, revision: 1 });
			// Copy: 900.000 ≥ 800.000 → first guess free; CRM after campaign: 720.000 → the fee is due.
			const q = await quote();
			const fees = requests("webQuote").map(
				(r) => (r.body as { shippingFee: number }).shippingFee,
			);
			expect(fees).toEqual([0, 30_000]);
			expect(q.shippingFee).toEqual({ state: "QUOTED", amount: 30_000 });
			expect(q.payableTotal).toBe(750_000);
		});

		it("too many wrong codes (429 coupon_attempts_exceeded) → RATE_LIMITED", async () => {
			crm.script("webQuote", {
				kind: "error",
				status: 429,
				error: "coupon_attempts_exceeded",
				retryAfter: 900,
			});
			await expect(quote({ couponCode: "DOAN" })).rejects.toMatchObject({
				code: "RATE_LIMITED",
				status: 429,
			});
		});

		it("a line the CRM cannot sell → the cart error, no quote", async () => {
			crm.state.products = [
				crmProduct(1, {
					variants: [
						crmVariant(1, 0, { available: false }),
						crmVariant(1, 1, { status: "discontinued", sellable: false }),
					],
				}),
			];
			await expect(quote()).rejects.toMatchObject({
				code: "INSUFFICIENT_AVAILABLE",
				status: 409,
			});
			await expect(
				quote({ lines: [{ variantId: W2, quantity: 1 }] }),
			).rejects.toMatchObject({ code: "VARIANT_UNAVAILABLE", status: 409 });
		});

		it("a CRM quote that does not add up is never shown (503)", async () => {
			crm.handle("webQuote", (req, c) => {
				const q = fakeQuote(c, req.body as never);
				return { status: 200, body: { ...q, grandTotal: q.grandTotal - 1 } };
			});
			await expect(quote()).rejects.toMatchObject({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
		});

		it("an invoice request is not taken in crm mode (the CRM has no invoice yet)", async () => {
			const saved = process.env.INVOICE_ENABLED;
			process.env.INVOICE_ENABLED = "1";
			try {
				await expect(
					api().quote(OWNER, {
						lines: [{ variantId: W1, quantity: 1 }],
						recipient,
						invoice: {
							type: 3,
							name: "Nguyễn Thị Lan",
							address: "12 Phố Huế",
							email: "lan@example.com",
						},
					}),
				).rejects.toMatchObject({ code: "INVOICE_NOT_READY" });
			} finally {
				if (saved === undefined) delete process.env.INVOICE_ENABLED;
				else process.env.INVOICE_ENABLED = saved;
			}
		});
	});

	describe("checkout: one order per appOrderId [WB07] [WB10] [WB14]", () => {
		it("a direct order: same key as the externalRef, the quote's fingerprint, buyer and address", async () => {
			const q = await quote({ couponCode: undefined });
			const result = await checkout(q, key(1), { clientIp: "203.0.113.7" });
			expect(result).toMatchObject({ status: "ACCEPTED", source: "crm" });
			expect(created()).toHaveLength(1);
			const body = sent(0);
			expect(created()[0].headers["idempotency-key"]).toBe(body.externalRef);
			expect(result.orderRef).toBe(body.externalRef);
			expect(body).toMatchObject({
				submittedVia: "sync",
				customer: { phone: "0912345678", name: "Nguyễn Thị Lan" },
				shipAddress: {
					name: "Nguyễn Thị Lan",
					phone: "0912345678",
					line: "12 Phố Huế, tầng 3",
					provinceCode: "01",
					wardCode: "00004",
				},
				lines: [{ variantId: V1, qty: 2, quotedUnitPrice: 450_000 }],
				shippingFee: 30_000,
				quoted: { grandTotal: 930_000 },
			});
			// No code → no IP sent (only the wrong-code limit uses it).
			expect(body.clientIp).toBeUndefined();
			const order = await api().order(OWNER, result.orderRef as string);
			expect(orderSchema.safeParse(order).success).toBe(true);
			expect(order).toMatchObject({ source: "crm", payableTotal: 930_000 });
			expect(await api().intent(OWNER, result.intentRef)).toEqual(result);
		});

		it("someone else receives the parcel: buyer as customer, receiver on the address", async () => {
			const q = await quote({
				receiver: { name: "Trần Văn Bình", mobile: "0987654321" },
			});
			await checkout(q);
			expect(sent(0).customer).toMatchObject({
				phone: "0912345678",
				name: "Nguyễn Thị Lan",
			});
			expect(sent(0).shipAddress).toMatchObject({
				phone: "0987654321",
				name: "Trần Văn Bình",
			});
		});

		it("double click: same key or same quote → the CRM gets one order", async () => {
			const q = await quote();
			const [a, b] = await Promise.all([
				checkout(q, key(1)),
				checkout(q, key(1)),
			]);
			const c = await checkout(q, key(2)); // same quote, another key
			expect(created()).toHaveLength(1);
			expect(crm.state.orders.size).toBe(1);
			expect(new Set([a.intentRef, b.intentRef, c.intentRef]).size).toBe(1);
		});

		it("CRM wrote it but the answer was lost → resent with the same externalRef → one order", async () => {
			crm.script("webCreateOrder", { kind: "lose-answer" });
			const q = await quote();
			const first = await checkout(q);
			expect(first.status).toBe("PROCESSING");
			expect(crm.state.orders.size).toBe(1);
			// The shopper's page polling the intent never sends anything.
			await api().intent(OWNER, first.intentRef);
			expect(created()).toHaveLength(1);
			const t0 = Date.now();
			expect(await api().recoverStuck(t0 + 10_000)).toBe(0); // not due yet
			// Rounds are at least 30 s apart; this one finds it due.
			expect(await api().recoverStuck(t0 + 41_000)).toBe(1);
			// Same key, same body: the CRM hands back the order it stored (Idempotent-Replayed).
			expect(created()).toHaveLength(2);
			expect(sent(1)).toEqual(sent(0));
			expect(created()[1].headers["idempotency-key"]).toBe(
				orderKey(sent(0).externalRef, "sync"),
			);
			expect(crm.state.orders.size).toBe(1);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "ACCEPTED",
				orderRef: sent(0).externalRef,
			});
		});

		it("answer lost, then the resend also unanswered → queued under its own key still finds the one order", async () => {
			crm.script("webCreateOrder", { kind: "lose-answer" }, { kind: "drop" });
			const q = await quote();
			const first = await checkout(q);
			const t0 = Date.now();
			await api().recoverStuck(t0 + 31_000); // same key, no answer → queued from now on
			await api().recoverStuck(t0 + 92_000);
			expect(created()).toHaveLength(3);
			expect(sent(2)).toMatchObject({
				submittedVia: "queued",
				externalRef: sent(0).externalRef,
			});
			// The sync key holds the sync body on the CRM: the queued body needs its own key, or it is refused.
			expect(created()[2].headers["idempotency-key"]).toBe(
				orderKey(sent(0).externalRef, "queued"),
			);
			expect(crm.state.orders.size).toBe(1);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "ACCEPTED",
			});
		});

		it("the original send still running on the CRM (409 request_in_progress) → wait under the same key, stay sync", async () => {
			crm.script(
				"webCreateOrder",
				{ kind: "drop" },
				{
					kind: "error",
					status: 409,
					error: "request_in_progress",
					retryAfter: 1,
				},
			);
			const q = await quote();
			const first = await checkout(q);
			const t0 = Date.now();
			await api().recoverStuck(t0 + 31_000);
			await api().recoverStuck(t0 + 92_000);
			expect(created()).toHaveLength(3);
			expect(
				created().every(
					(r) => (r.body as { submittedVia: string }).submittedVia === "sync",
				),
			).toBe(true);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "ACCEPTED",
			});
		});

		it("the shopper's own first send gets 409 request_in_progress → waits Retry-After and resends under the same key, the order lands, no error (Task 533)", async () => {
			crm.script("webCreateOrder", {
				kind: "error",
				status: 409,
				error: "request_in_progress",
				retryAfter: 1,
			});
			const q = await quote();
			const first = await checkout(q);
			expect(first.status).toBe("ACCEPTED");
			expect(created()).toHaveLength(2);
			expect(created()[1].headers["idempotency-key"]).toBe(
				created()[0].headers["idempotency-key"],
			);
			expect((created()[1].body as { externalRef: string }).externalRef).toBe(
				(created()[0].body as { externalRef: string }).externalRef,
			);
			expect(crm.state.orders.size).toBe(1);
			expect(alerts).toHaveLength(0);
		});

		it("409 request_in_progress with Retry-After 3 s (> 2 s) → the shopper's request does not wait: one send, PROCESSING, the queue resends under the same key (Task 534)", async () => {
			crm.script("webCreateOrder", {
				kind: "error",
				status: 409,
				error: "request_in_progress",
				retryAfter: 3,
			});
			const q = await quote();
			const t0 = Date.now();
			const first = await checkout(q);
			expect(Date.now() - t0).toBeLessThan(2000);
			expect(first.status).toBe("PROCESSING");
			expect(created()).toHaveLength(1);
			await api().recoverStuck(Date.now() + 31_000);
			expect(created()).toHaveLength(2);
			expect(created()[1].headers["idempotency-key"]).toBe(
				created()[0].headers["idempotency-key"],
			);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "ACCEPTED",
			});
			expect(crm.state.orders.size).toBe(1);
			expect(alerts).toHaveLength(0);
		});

		it("409 request_in_progress twice in a row → the shopper's request stops after the resend (PROCESSING, no error), the queue finishes it under the same key (Task 534)", async () => {
			crm.script(
				"webCreateOrder",
				{
					kind: "error",
					status: 409,
					error: "request_in_progress",
					retryAfter: 1,
				},
				{
					kind: "error",
					status: 409,
					error: "request_in_progress",
					retryAfter: 1,
				},
			);
			const q = await quote();
			const first = await checkout(q);
			expect(first.status).toBe("PROCESSING");
			expect(created()).toHaveLength(2);
			await api().recoverStuck(Date.now() + 31_000);
			expect(created()).toHaveLength(3);
			expect(
				new Set(created().map((r) => r.headers["idempotency-key"])).size,
			).toBe(1);
			expect(
				created().every(
					(r) => (r.body as { submittedVia: string }).submittedVia === "sync",
				),
			).toBe(true);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "ACCEPTED",
			});
			expect(crm.state.orders.size).toBe(1);
			expect(alerts).toHaveLength(0);
		});

		it("CRM refused it but the answer was lost → the resend gets that refusal back, no order at another price", async () => {
			const q = await quote();
			setPrice(480_000);
			crm.script("webCreateOrder", { kind: "lose-answer" });
			const first = await checkout(q);
			expect(first.status).toBe("PROCESSING");
			const t0 = Date.now();
			await api().recoverStuck(t0 + 31_000);
			expect(created()).toHaveLength(2);
			expect(sent(1)).toEqual(sent(0));
			expect(crm.state.orders.size).toBe(0);
			await expect(api().intent(OWNER, first.intentRef)).rejects.toMatchObject({
				code: "REQUOTE_REQUIRED",
			});
			expect(alerts).toHaveLength(1);
			expect(alerts[0]).toContain("quote_changed");
		});

		it("the shop paused web orders before the queue's resend → no order slipped in as queued, staff told", async () => {
			crm.script("webCreateOrder", { kind: "drop" });
			const q = await quote();
			const first = await checkout(q);
			crm.script("webCreateOrder", {
				kind: "error",
				status: 503,
				error: "web_orders_paused",
			});
			const t0 = Date.now();
			await api().recoverStuck(t0 + 31_000);
			await api().recoverStuck(t0 + 700_000);
			expect(created()).toHaveLength(2);
			expect(
				created().every(
					(r) => (r.body as { submittedVia: string }).submittedVia === "sync",
				),
			).toBe(true);
			expect(crm.state.orders.size).toBe(0);
			expect(alerts).toHaveLength(1);
			expect(alerts[0]).toContain("tạm dừng");
			await expect(api().intent(OWNER, first.intentRef)).rejects.toMatchObject({
				code: "ORDER_NOT_CREATED",
			});
		});

		it("a CRM error that says nothing about the order (key rejected) keeps it queued, never 'no order'", async () => {
			crm.script(
				"webCreateOrder",
				{ kind: "drop" },
				{ kind: "error", status: 401, error: "unauthenticated" },
			);
			const q = await quote();
			const first = await checkout(q);
			const t0 = Date.now();
			await api().recoverStuck(t0 + 31_000);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "PROCESSING",
			});
			expect(alerts).toEqual([]);
			// Key fixed: the next resend settles it, one order.
			await api().recoverStuck(t0 + 100_000);
			expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
				status: "ACCEPTED",
			});
			expect(crm.state.orders.size).toBe(1);
		});

		it("CRM down for three rounds, then back → exactly one order, sent as queued [WB14]", async () => {
			const q = await quote();
			crm.down();
			const t0 = Date.now();
			const first = await checkout(q);
			expect(first.status).toBe("PROCESSING");
			// Resends at +30 s, +60 s, +120 s: all fail while down.
			for (const at of [31_000, 92_000, 213_000])
				expect(await api().recoverStuck(t0 + at)).toBe(0);
			crm.up();
			expect(await api().recoverStuck(t0 + 360_000)).toBe(0); // next due at 213 s + 240 s
			expect(await api().recoverStuck(t0 + 460_000)).toBe(1);
			expect(crm.state.orders.size).toBe(1);
			const [order] = [...crm.state.orders.values()];
			expect(order.submittedVia).toBe("queued");
			expect(alerts).toEqual([]);
			const accepted = await api().intent(OWNER, first.intentRef);
			expect(accepted).toMatchObject({ status: "ACCEPTED" });
			// Hidden while it was on its way; the order page opens once the CRM has it.
			expect(
				await api().order(OWNER, accepted.orderRef as string),
			).toMatchObject({ source: "crm" });
		});

		it("price changed between quote and order → no order, 'confirm again' [WB10]", async () => {
			const q = await quote();
			setPrice(480_000);
			await expect(checkout(q)).rejects.toMatchObject({
				code: "REQUOTE_REQUIRED",
				status: 409,
			});
			expect(crm.state.orders.size).toBe(0);
			// Same key again: the stored refusal, nothing sent (a new try needs a new quote → new appOrderId).
			await expect(checkout(q)).rejects.toMatchObject({
				code: "REQUOTE_REQUIRED",
			});
			expect(created()).toHaveLength(1);
			const again = await quote();
			expect(again.payableTotal).toBe(990_000);
			await checkout(again, key(2));
			expect(crm.state.orders.size).toBe(1);
			expect(sent(1).externalRef).not.toBe(sent(0).externalRef);
		});

		it("out of stock on the queue's resend → intent failed, exactly one staff alert", async () => {
			const q = await quote();
			crm.script("webCreateOrder", {
				kind: "error",
				status: 503,
				error: "retry_later",
				retryAfter: 5,
			});
			const first = await checkout(q);
			expect(first.status).toBe("PROCESSING");
			crm.state.products = [
				crmProduct(1, {
					variants: [crmVariant(1, 0, { available: false })],
				}),
			];
			const t0 = Date.now();
			expect(await api().recoverStuck(t0 + 31_000)).toBe(0);
			expect(alerts).toHaveLength(1);
			expect(alerts[0]).toContain(sent(0).externalRef);
			expect(alerts[0]).toContain("out_of_stock");
			expect(alerts[0]).not.toContain("0912345678");
			await expect(api().intent(OWNER, first.intentRef)).rejects.toMatchObject({
				code: "INSUFFICIENT_AVAILABLE",
			});
			for (const at of [70_000, 700_000, 90_000_000])
				await api().recoverStuck(t0 + at);
			expect(created()).toHaveLength(2);
			expect(alerts).toHaveLength(1);
		});

		it("the staff alert of a refused order did not get out (Telegram down or not set up) → sent again until it does, then once (29/12/2026)", async () => {
			let up = false;
			extra = {
				notify: (text) => {
					if (up) alerts.push(text);
					return Promise.resolve(up);
				},
			};
			const q = await quote();
			crm.script("webCreateOrder", { kind: "drop" });
			await checkout(q);
			crm.state.products = [
				crmProduct(1, {
					variants: [crmVariant(1, 0, { available: false })],
				}),
			];
			const t0 = Date.now();
			await api().recoverStuck(t0 + 31_000);
			await api().recoverStuck(t0 + 200_000);
			expect(alerts).toHaveLength(0);
			up = true;
			await api().recoverStuck(t0 + 400_000);
			expect(alerts).toHaveLength(1);
			expect(alerts[0]).toContain("out_of_stock");
			await api().recoverStuck(t0 + 600_000);
			expect(alerts).toHaveLength(1);
			// The refused order is never sent again by any of these rounds.
			expect(created()).toHaveLength(2);
		});

		it("the 10-minute alert did not get out → sent again until it does, then once", async () => {
			let up = false;
			extra = {
				notify: (text) => {
					if (up) alerts.push(text);
					return Promise.resolve(up);
				},
			};
			const q = await quote();
			crm.down();
			const t0 = Date.now();
			await checkout(q);
			await api().recoverStuck(t0 + 700_000);
			expect(alerts).toHaveLength(0);
			up = true;
			await api().recoverStuck(t0 + 900_000);
			await api().recoverStuck(t0 + 1_100_000);
			expect(alerts).toHaveLength(1);
			expect(alerts[0]).toContain("10 phút");
		});

		it("busy for a second while the shopper waits → one retry with the same key", async () => {
			crm.script("webCreateOrder", {
				kind: "error",
				status: 503,
				error: "retry_later",
				retryAfter: 1,
			});
			const q = await quote();
			const result = await checkout(q);
			expect(result.status).toBe("ACCEPTED");
			expect(created()).toHaveLength(2);
			expect(created()[1].headers["idempotency-key"]).toBe(
				created()[0].headers["idempotency-key"],
			);
			expect(sent(1)).toEqual(sent(0));
		});

		it("shop paused web orders → CHECKOUT_PAUSED, nothing kept; same key works once reopened", async () => {
			crm.script("webCreateOrder", {
				kind: "error",
				status: 503,
				error: "web_orders_paused",
			});
			const q = await quote();
			await expect(checkout(q)).rejects.toMatchObject({
				code: "CHECKOUT_PAUSED",
				status: 503,
			});
			// Not queued: a paused shop is not bypassed by the queue.
			await api().recoverStuck(Date.now() + 3600_000);
			expect(created()).toHaveLength(1);
			const again = await checkout(q);
			expect(again.status).toBe("ACCEPTED");
			expect(crm.state.orders.size).toBe(1);
		});

		it("too many orders from one phone (429 too_fast) → RATE_LIMITED, nothing kept", async () => {
			crm.script("webCreateOrder", {
				kind: "error",
				status: 429,
				error: "too_fast",
				retryAfter: 60,
			});
			const q = await quote();
			await expect(checkout(q)).rejects.toMatchObject({
				code: "RATE_LIMITED",
				status: 429,
			});
			await api().recoverStuck(Date.now() + 3600_000);
			expect(created()).toHaveLength(1);
			expect(crm.state.orders.size).toBe(0);
		});

		it("a coupon order carries the shopper's Cloudflare IP, unchanged on resend", async () => {
			crm.state.coupons.set("GIAM50", { amount: 50_000 });
			const q = await quote({ couponCode: "GIAM50", clientIp: "203.0.113.7" });
			crm.script("webCreateOrder", { kind: "drop" });
			await checkout(q, key(1), { clientIp: "203.0.113.7" });
			await api().recoverStuck(Date.now() + 31_000);
			expect(sent(0).clientIp).toBe("203.0.113.7");
			expect(sent(1).clientIp).toBe("203.0.113.7");
			expect(sent(0).couponCode).toBe("GIAM50");
			expect(crm.state.orders.size).toBe(1);
		});

		it("CRM down at quote time: the copy prices it, the order goes queued; CRM marks it for a price check", async () => {
			const q = await quote({ couponCode: "GIAM50", downAfterShipping: true });
			expect(q.payableTotal).toBe(930_000);
			expect(q.promotion?.couponError).toBe("UNAVAILABLE");
			crm.up();
			setPrice(480_000);
			const result = await checkout(q);
			expect(result.status).toBe("ACCEPTED");
			expect(sent(0)).toMatchObject({
				submittedVia: "queued",
				quoted: { fingerprint: "", grandTotal: 930_000 },
			});
			expect(sent(0).couponCode).toBeUndefined();
			expect([...crm.state.orders.values()][0].priceReview).toBe(true);
		});

		it("not in the CRM after 10 minutes → one alert; after a day → given up, one more alert", async () => {
			const q = await quote();
			crm.down();
			const t0 = Date.now();
			const first = await checkout(q);
			for (let at = 31_000; at < 700_000; at += 31_000)
				await api().recoverStuck(t0 + at);
			expect(alerts).toHaveLength(1);
			expect(alerts[0]).toContain("10 phút");
			expect(alerts[0]).not.toContain("0912345678");
			await api().recoverStuck(t0 + 86_500_000);
			expect(alerts).toHaveLength(2);
			// Never answered in a day: the website cannot say the order does not exist (staff check the CRM).
			await expect(api().intent(OWNER, first.intentRef)).rejects.toMatchObject({
				code: "ORDER_UNCONFIRMED",
			});
			crm.up();
			await api().recoverStuck(t0 + 90_000_000);
			expect(created().length).toBe(0);
		});

		it("a stored quote whose total no longer matches what the CRM priced is priced again", async () => {
			const q = await quote();
			const db = new Database(join(dir, "commerce.sqlite"));
			db.prepare(
				"UPDATE quotes SET payload=json_set(payload,'$.quote.payableTotal',1000) WHERE id=?",
			).run(q.id);
			db.close();
			await expect(checkout(q)).rejects.toMatchObject({
				code: "REQUOTE_REQUIRED",
			});
			expect(created()).toHaveLength(0);
		});

		it("two queue rounds overlapping never send the same order twice", async () => {
			const busy = {
				kind: "error" as const,
				status: 503,
				error: "retry_later",
				retryAfter: 5,
			};
			crm.script("webCreateOrder", busy, busy);
			const x = await quote();
			await checkout(x, key(1));
			const y = await quote({ lines: [{ variantId: W2, quantity: 1 }] });
			await checkout(y, key(2));
			const [refX, refY] = [sent(0).externalRef, sent(1).externalRef];
			// Round A sends X and waits on it; round B (30 s later) starts meanwhile and takes Y, still in flight when A
			// gets to Y: A must leave it (as a second process would).
			crm.script(
				"webCreateOrder",
				{ kind: "hang", ms: 150 },
				{ kind: "hang", ms: 300 },
			);
			const t0 = Date.now();
			await Promise.all([
				api().recoverStuck(t0 + 31_000),
				new Promise((r) => setTimeout(r, 50)).then(() =>
					api().recoverStuck(t0 + 62_000),
				),
			]);
			const count = (ref: string) =>
				created().filter(
					(r) => (r.body as { externalRef: string }).externalRef === ref,
				).length;
			expect(count(refX)).toBe(2);
			expect(count(refY)).toBe(2);
			expect(crm.state.orders.size).toBe(2);
		});

		it("a quote made before the switch (no CRM pricing) must be priced again", async () => {
			const q = await quote();
			const db = new Database(join(dir, "commerce.sqlite"));
			db.prepare(
				"UPDATE quotes SET payload=json_remove(payload,'$.crm') WHERE id=?",
			).run(q.id);
			db.close();
			await expect(checkout(q)).rejects.toMatchObject({
				code: "REQUOTE_REQUIRED",
				status: 409,
			});
			// A quote id this owner does not have.
			await expect(
				checkout({ id: "00000000-0000-4000-8000-000000000001", version: 1 }),
			).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
			expect(created()).toHaveLength(0);
		});
	});

	describe("status feed, order page, cancel", () => {
		async function placed() {
			const q = await quote();
			const r = await checkout(q);
			return r.orderRef as string;
		}
		const change = (
			ref: string,
			o: Partial<import("./client").CrmSchemas["WebOrderChange"]>,
		) => ({
			id: "11111111-1111-4111-8111-111111111111",
			externalRef: ref,
			status: "confirmed" as const,
			displayStatus: "packing" as const,
			changedAt: "2026-11-25T03:00:00Z",
			...o,
		});

		/** The status feed read right away, as a queue round does. */
		const readFeed = (at: string) =>
			syncOrderChanges(client(), createCrmStore(dir), Date.parse(at));

		it("the feed moves the order page status; a later change wins", async () => {
			const ref = await placed();
			crm.state.orderChanges = [
				change(ref, {
					displayStatus: "shipping",
					status: "confirmed",
					changedAt: "2026-11-25T03:00:00Z",
				}),
			];
			await api().recoverStuck(Date.now() + 31_000);
			expect(await api().order(OWNER, ref)).toMatchObject({
				status: "InTransit",
				shipmentStatus: "WITH_CARRIER",
				statusUpdatedAt: "2026-11-25T03:00:00.000Z",
			});
			crm.state.orderChanges = [
				change(ref, {
					status: "delivered",
					displayStatus: "delivered",
					deliveredAt: "2026-11-26T09:30:00+07:00",
					changedAt: "2026-11-26T02:31:00Z",
				}),
			];
			await api().recoverStuck(Date.now() + 62_000);
			const order = await api().order(OWNER, ref);
			expect(orderSchema.safeParse(order).success).toBe(true);
			expect(order).toMatchObject({
				status: "Delivered",
				shipmentStatus: "DELIVERED",
				deliveredAt: "2026-11-26T02:30:00.000Z",
			});
			// The order the support form reads (cancel window, exchange) has the same status.
			const authorized = await api().authorizedOrder(OWNER, ref);
			expect(authorized.order.status).toBe("Delivered");
		});

		it("feed paging: keyset with hasMore, then the last 30 s again", async () => {
			const store = createCrmStore(dir);
			crm.state.orderChanges = Array.from({ length: 250 }, (_, i) =>
				change(`ELIMAZ-${i}`, {
					id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
					changedAt: "2026-11-25T03:00:00Z",
				}),
			);
			expect(
				await syncOrderChanges(
					client(),
					store,
					Date.parse("2026-11-25T04:00:00Z"),
				),
			).toBe(250);
			const calls = requests("webOrderChanges");
			expect(calls).toHaveLength(3);
			expect(calls[1].query).toMatchObject({
				since: "2026-11-25T03:00:00Z",
				afterId: "00000000-0000-4000-8000-000000000099",
			});
			expect(store.getState("orders.since")).toBe("2026-11-25T02:59:30.000Z");
			expect(store.orderProjection("ELIMAZ-249")).toMatchObject({
				displayStatus: "packing",
			});
			// Nothing new after the mark: an empty page keeps it (it does not slide back 30 s a round).
			store.setState("orders.since", "2026-11-25T05:00:00.000Z");
			expect(await syncOrderChanges(client(), store)).toBe(0);
			await syncOrderChanges(client(), store);
			expect(store.getState("orders.since")).toBe("2026-11-25T05:00:00.000Z");
			crm.down();
			expect(await syncOrderChanges(client(), store)).toBeNull();
		});

		it("order page: the CRM's view (carrier, tracking code), remembered 30 s; CRM down → the feed", async () => {
			const ref = await placed();
			crm.state.orderViews.set(ref, {
				externalRef: ref,
				code: "W000001",
				status: "confirmed",
				displayStatus: "awaiting_pickup",
				shipment: {
					status: "awaiting_pickup",
					carrierKey: "ghn",
					carrierName: "Giao Hàng Nhanh",
					trackingCode: "GHN123",
				},
				lines: [],
				merchandise: 900_000,
				discount: 0,
				shippingFee: 30_000,
				grandTotal: 930_000,
				createdAt: "2026-11-25T03:00:00Z",
				cancellable: false,
				priceReview: false,
			});
			const order = await api().order(OWNER, ref);
			expect(order).toMatchObject({
				status: "AwaitingPickup",
				carrier: { name: "Giao Hàng Nhanh", code: "GHN123" },
				// The website's own copy of the amounts the shopper confirmed.
				payableTotal: 930_000,
			});
			expect(orderSchema.safeParse(order).success).toBe(true);
			await api().order(OWNER, ref);
			expect(requests("webGetOrder")).toHaveLength(1);
			forgetOrderViews();
			crm.down();
			expect(await api().order(OWNER, ref)).toMatchObject({
				status: "AwaitingConfirmation",
			});
		});

		/** The order after staff worked on it, or as the CRM priced a queued one: the CRM's lines and money. */
		const editedView = (
			ref: string,
			o: Partial<import("./client").CrmSchemas["WebOrderView"]> = {},
		) => ({
			externalRef: ref,
			code: "W000001",
			status: "confirmed" as const,
			displayStatus: "confirmed" as const,
			lines: [
				{
					variantId: V1,
					sku: "A-1",
					name: "Váy",
					qty: 1,
					unitPrice: 450_000,
					net: 400_000,
					exchangeableQty: 0,
				},
				{
					variantId: V2,
					sku: "A-2",
					name: "Áo",
					qty: 3,
					unitPrice: 450_000,
					net: 1_350_000,
					exchangeableQty: 0,
				},
			],
			merchandise: 1_800_000,
			discount: 50_000,
			shippingFee: 45_000,
			grandTotal: 1_795_000,
			createdAt: "2026-11-25T03:00:00Z",
			cancellable: true,
			priceReview: false,
			...o,
		});

		it("staff changed the order in the CRM → the order page shows the CRM's lines and money, kept while the CRM is down (29/12/2026)", async () => {
			const ref = await placed();
			crm.state.orderViews.set(ref, editedView(ref));
			const now = {
				lines: [
					{
						variantId: W1,
						quantity: 1,
						unitPrice: 400_000,
						lineTotal: 400_000,
						listPrice: 450_000,
					},
					{
						variantId: W2,
						quantity: 3,
						unitPrice: 450_000,
						lineTotal: 1_350_000,
					},
				],
				merchandiseTotal: 1_750_000,
				shippingFee: { state: "QUOTED", amount: 45_000 },
				payableTotal: 1_795_000,
			};
			const order = await api().order(OWNER, ref);
			expect(order).toMatchObject(now);
			expect(orderSchema.safeParse(order).success).toBe(true);
			forgetOrderViews();
			crm.down();
			expect(await api().order(OWNER, ref)).toMatchObject(now);
			// What the support forms read.
			expect((await api().authorizedOrder(OWNER, ref)).order).toMatchObject(
				now,
			);
		});

		describe("the account's order list (owner 30/12/2026)", () => {
			const ME = "customer-a";
			async function buy(k: string, beforeSending = () => {}) {
				const q = await quote();
				beforeSending();
				return api().checkout(
					OWNER,
					{ quoteId: q.id, quoteVersion: q.version, idempotencyKey: k },
					ME,
				);
			}
			const list = async () =>
				(await accountOrders(api(), ME)).orders.map(
					({ name, label, open, tone }) => ({ name, label, open, tone }),
				);

			it("shows each order's real status, as its page does", async () => {
				const { orderRef } = await buy(key(1));
				const [first] = (await accountOrders(api(), ME)).orders;
				expect(first).toMatchObject({
					publicRef: orderRef,
					label: "Chờ xác nhận",
					open: true,
					pieces: 2,
					others: 0,
				});
				expect(first.name).toMatch(/^(DH|W)\d+$/);
				for (const [displayStatus, label, tone, at] of [
					["shipping", "Đang giao", "", "2026-11-25T03:00:00Z"],
					["delivered", "Đã giao", "ok", "2026-11-26T03:00:00Z"],
					["returned", "Đã hoàn", "bad", "2026-11-27T03:00:00Z"],
				] as const) {
					crm.state.orderChanges = [
						change(orderRef!, { displayStatus, changedAt: at }),
					];
					await readFeed(at);
					expect(await list()).toMatchObject([{ label, tone, open: true }]);
				}
				expect(await accountOrders(api(), "customer-b")).toEqual({
					orders: [],
					count: 0,
				});
			});

			it("an order still on its way: 'Đang tiếp nhận', not openable; refused by the CRM: gone from the list", async () => {
				crm.script("webCreateOrder", { kind: "drop" });
				const first = await buy(key(1));
				expect(first.status).toBe("PROCESSING");
				expect(await list()).toEqual([
					{
						name: "Đơn vừa đặt",
						label: "Đang tiếp nhận",
						open: false,
						tone: "",
					},
				]);
				crm.script("webCreateOrder", {
					kind: "error",
					status: 409,
					error: "quote_changed",
				});
				await api().recoverStuck(Date.now() + 31_000);
				expect(alerts).toHaveLength(1);
				expect(await list()).toEqual([]);
				expect(api().customerOrders(ME)).toEqual([]);
			});

			it("a day without an answer: nobody knows yet, so 'Đang đối chiếu' and still listed", async () => {
				await buy(key(1), () => crm.down());
				await api().recoverStuck(Date.now() + 25 * 3_600_000);
				expect(await list()).toEqual([
					{
						name: "Đơn vừa đặt",
						label: "Đang đối chiếu",
						open: false,
						tone: "",
					},
				]);
			});

			it("staff changed the order: the list has the CRM's total without the shopper opening it, asked once per change", async () => {
				const { orderRef: ref } = await buy(key(1));
				// Remembered before the change: must not pass for the change.
				await api().order(OWNER, ref!, ME);
				crm.state.orderViews.set(ref!, editedView(ref!));
				crm.state.orderChanges = [change(ref!, {})];
				await readFeed("2026-11-25T03:00:00Z");
				const before = requests("webGetOrder").length;
				for (let i = 0; i < 2; i++)
					expect((await accountOrders(api(), ME)).orders[0]).toMatchObject({
						total: 1_795_000,
						pieces: 4,
						others: 3,
					});
				expect(requests("webGetOrder").length - before).toBe(1);
			});

			it("a deleted order keeps its label only", async () => {
				const { orderRef: ref } = await buy(key(1));
				crm.state.orderChanges = [change(ref!, { displayStatus: "deleted" })];
				await readFeed("2026-11-25T03:00:00Z");
				expect((await accountOrders(api(), ME)).orders[0]).toMatchObject({
					deleted: true,
					label: "Không còn hiệu lực",
					open: true,
				});
			});
		});

		it("the CRM's order is the one the shopper confirmed → the website's own lines stay as they were (voucher share)", async () => {
			crm.state.coupons.set("GIAM50", { amount: 50_000 });
			const q = await quote({ couponCode: "GIAM50" });
			const ref = (await checkout(q)).orderRef as string;
			crm.state.orderViews.set(
				ref,
				editedView(ref, {
					lines: [
						{
							variantId: V1,
							sku: "A-1",
							name: "Váy",
							qty: 2,
							unitPrice: 450_000,
							net: 850_000,
							exchangeableQty: 0,
						},
					],
					merchandise: 900_000,
					discount: 50_000,
					shippingFee: 30_000,
					grandTotal: 880_000,
				}),
			);
			expect(q.lines[0].discount).toBe(50_000);
			const order = await api().order(OWNER, ref);
			expect(order.lines).toEqual(q.lines);
			expect(order.merchandiseTotal).toBe(q.merchandiseTotal);
			expect(order.payableTotal).toBe(q.payableTotal);
		});

		it("the same variant on two CRM lines is one line on the website", async () => {
			const ref = await placed();
			const [line] = editedView(ref).lines;
			crm.state.orderViews.set(
				ref,
				editedView(ref, {
					lines: [
						{ ...line, qty: 1, net: 450_000 },
						{ ...line, qty: 2, net: 900_000 },
					],
					merchandise: 1_350_000,
					discount: 0,
					grandTotal: 1_395_000,
				}),
			);
			const order = await api().order(OWNER, ref);
			expect(order.lines).toEqual([
				{
					variantId: W1,
					quantity: 3,
					unitPrice: 450_000,
					lineTotal: 1_350_000,
				},
			]);
		});

		it("a queued order the CRM took at another price → the website's copy follows as soon as it is in the CRM", async () => {
			const q = await quote({ downAfterShipping: true });
			expect(q.payableTotal).toBe(930_000);
			const first = await checkout(q);
			crm.up();
			setPrice(480_000);
			const ref = [
				...new Database(join(dir, "commerce.sqlite"), { readonly: true })
					.prepare("SELECT id FROM orders")
					.all(),
			].map((r) => (r as { id: string }).id)[0];
			crm.state.orderViews.set(
				ref,
				editedView(ref, {
					lines: [
						{
							variantId: V1,
							sku: "A-1",
							name: "Váy",
							qty: 2,
							unitPrice: 480_000,
							net: 960_000,
							exchangeableQty: 0,
						},
					],
					merchandise: 960_000,
					discount: 0,
					shippingFee: 30_000,
					grandTotal: 990_000,
				}),
			);
			expect(await api().recoverStuck(Date.now() + 31_000)).toBe(1);
			expect((await api().intent(OWNER, first.intentRef)).status).toBe(
				"ACCEPTED",
			);
			crm.down();
			forgetOrderViews();
			expect(await api().order(OWNER, ref)).toMatchObject({
				payableTotal: 990_000,
				merchandiseTotal: 960_000,
			});
		});

		/** webGetOrder of an order the shop deleted: code and status only (contract 24/12/2026). */
		const deletedView = (ref: string) => ({
			externalRef: ref,
			code: "DH00000001",
			status: "deleted" as const,
			displayStatus: "deleted" as const,
			lines: [],
			merchandise: 0,
			discount: 0,
			shippingFee: 0,
			grandTotal: 0,
			createdAt: "2026-11-25T03:00:00Z",
			cancellable: false,
			priceReview: false,
		});

		it("the feed reports an order the shop deleted → its own status, nothing left of the delivery", async () => {
			const ref = await placed();
			crm.state.orderChanges = [
				change(ref, {
					status: "delivered",
					displayStatus: "delivered",
					shipmentStatus: "delivered",
					deliveredAt: "2026-11-26T02:30:00Z",
					changedAt: "2026-11-26T02:31:00Z",
				}),
			];
			await api().recoverStuck(Date.now() + 31_000);
			expect(deliveredPhones(["0912345678"], dir).size).toBe(1);
			crm.state.orderChanges = [
				change(ref, {
					status: "deleted",
					displayStatus: "deleted",
					changedAt: "2026-11-27T03:00:00Z",
				}),
			];
			await api().recoverStuck(Date.now() + 62_000);
			expect(createCrmStore(dir).orderProjection(ref)).toEqual({
				externalRef: ref,
				status: "deleted",
				displayStatus: "deleted",
				changedAt: "2026-11-27T03:00:00.000Z",
			});
			// The CRM does not answer webGetOrder here (404): the page goes by the feed.
			const order = await api().order(OWNER, ref);
			expect(order).toMatchObject({
				status: "Deleted",
				shipmentStatus: "NOT_SENT",
				statusUpdatedAt: "2026-11-27T03:00:00.000Z",
			});
			expect(order.deliveredAt).toBeUndefined();
			expect(orderSchema.safeParse(order).success).toBe(true);
			expect((await api().authorizedOrder(OWNER, ref)).order.status).toBe(
				"Deleted",
			);
			expect(deliveredPhones(["0912345678"], dir).size).toBe(0);
		});

		it("webGetOrder says deleted before the feed does → deleted, no delivery date from the older feed row, no 0đ order", async () => {
			const ref = await placed();
			const before = await api().order(OWNER, ref);
			createCrmStore(dir).putOrders([
				{
					externalRef: ref,
					status: "delivered",
					displayStatus: "delivered",
					deliveredAt: "2026-11-26T02:30:00.000Z",
					changedAt: "2026-11-26T02:31:00.000Z",
				},
			]);
			forgetOrderViews();
			crm.state.orderViews.set(ref, deletedView(ref));
			const order = await api().order(OWNER, ref);
			expect(order).toMatchObject({
				status: "Deleted",
				shipmentStatus: "NOT_SENT",
			});
			expect(order.deliveredAt).toBeUndefined();
			expect(order.carrier).toBeUndefined();
			// The CRM's empty lines and zero amounts never replace the website's own copy.
			expect(order.lines).toEqual(before.lines);
			expect(order.lines).not.toHaveLength(0);
			expect(order.merchandiseTotal).toBe(before.merchandiseTotal);
			expect(order.payableTotal).toBe(before.payableTotal);
			expect(order.shippingFee).toEqual(before.shippingFee);
			expect(orderSchema.safeParse(order).success).toBe(true);
		});

		it("cancel: at once, or a request for staff; refusals in the website's words", async () => {
			const ref = await placed();
			const cancel = (k: string) =>
				api().cancelOrder(OWNER, ref, {
					idempotencyKey: k,
					note: "Đặt nhầm size",
				});
			expect(await cancel(key(1))).toEqual({ cancelled: true });
			const call = requests("webCancelOrder")[0];
			expect(call.body).toEqual({ note: "Đặt nhầm size" });
			expect(call.headers["idempotency-key"]).toMatch(/^[a-f0-9]{64}$/);
			crm.state.cancelOutcomes.set(ref, {
				cancelled: false,
				requestRef: "YC-0001",
			});
			expect(await cancel(key(2))).toEqual({
				cancelled: false,
				requestRef: "YC-0001",
			});
			crm.state.cancelOutcomes.set(ref, {
				status: 422,
				error: "cannot_cancel",
			});
			await expect(cancel(key(3))).rejects.toMatchObject({
				code: "NOT_ELIGIBLE",
				status: 409,
			});
			crm.down();
			await expect(cancel(key(4))).rejects.toMatchObject({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
			// Another browser cannot cancel this order.
			await expect(
				api().cancelOrder("b".repeat(64), ref, { idempotencyKey: key(5) }),
			).rejects.toMatchObject({ code: "NOT_FOUND" });
		});

		it("cancel: 409 request_in_progress → waits Retry-After and resends under the same key, then the answer (Task 534)", async () => {
			const ref = await placed();
			crm.script("webCancelOrder", {
				kind: "error",
				status: 409,
				error: "request_in_progress",
				retryAfter: 1,
			});
			expect(
				await api().cancelOrder(OWNER, ref, { idempotencyKey: key(6) }),
			).toEqual({ cancelled: true });
			const calls = requests("webCancelOrder");
			expect(calls).toHaveLength(2);
			expect(calls[1].headers["idempotency-key"]).toBe(
				calls[0].headers["idempotency-key"],
			);
		});

		it("cancel: 409 request_in_progress with Retry-After 5 s → no wait, one send, «try later» 503 (Task 534)", async () => {
			const ref = await placed();
			crm.script("webCancelOrder", {
				kind: "error",
				status: 409,
				error: "request_in_progress",
				retryAfter: 5,
			});
			const t0 = Date.now();
			await expect(
				api().cancelOrder(OWNER, ref, { idempotencyKey: key(7) }),
			).rejects.toMatchObject({ code: "CRM_UNAVAILABLE", status: 503 });
			expect(Date.now() - t0).toBeLessThan(2000);
			expect(requests("webCancelOrder")).toHaveLength(1);
		});

		it("deliveredPhones counts a CRM order once the feed reports it delivered (not returned)", async () => {
			const ref = await placed();
			expect(deliveredPhones(["0912345678"], dir).size).toBe(0);
			const store = createCrmStore(dir);
			store.putOrders([
				{
					externalRef: ref,
					status: "confirmed",
					displayStatus: "shipping",
					changedAt: "2026-11-25T03:00:00.000Z",
				},
			]);
			expect(deliveredPhones(["0912345678"], dir).size).toBe(0);
			store.putOrders([
				{
					externalRef: ref,
					status: "delivered",
					displayStatus: "delivered",
					deliveredAt: "2026-11-26T02:30:00.000Z",
					changedAt: "2026-11-26T02:31:00.000Z",
				},
			]);
			expect([...deliveredPhones(["0912345678", "0900000000"], dir)]).toEqual([
				"0912345678",
			]);
			store.putOrders([
				{
					externalRef: ref,
					status: "returned",
					displayStatus: "returned",
					deliveredAt: "2026-11-26T02:30:00.000Z",
					changedAt: "2026-11-28T02:31:00.000Z",
				},
			]);
			expect(deliveredPhones(["0912345678"], dir).size).toBe(0);
			// An older feed row never overwrites a newer one.
			store.putOrders([
				{
					externalRef: ref,
					status: "delivered",
					displayStatus: "delivered",
					deliveredAt: "2026-11-26T02:30:00.000Z",
					changedAt: "2026-11-26T02:31:00.000Z",
				},
			]);
			expect(deliveredPhones(["0912345678"], dir).size).toBe(0);
		});
	});
});

describe("crm/orders pieces", () => {
	it("resend delays: 30 s doubling to 10 minutes, never shorter than Retry-After (capped)", () => {
		expect([1, 2, 3, 4, 5, 6, 7, 20].map((n) => nextDelay(n) / 1000)).toEqual([
			30, 60, 120, 240, 480, 600, 600, 600,
		]);
		expect(nextDelay(1, 90_000)).toBe(90_000);
		expect(nextDelay(1, 86_400_000)).toBe(600_000);
	});

	it("classifies every CRM answer to an order once", () => {
		const created = {
			orderId: "o",
			code: "W1",
			status: "new" as const,
			grandTotal: 1,
			priceReview: false,
		};
		expect(
			classifyCreate({ ok: true, status: 201, data: created, replayed: true }),
		).toEqual({
			kind: "created",
			created,
			replayed: true,
		});
		const final = (status: number, error: string) =>
			classifyCreate({ ok: false, kind: "final", status, error, body: {} });
		const retry = (error: string, retryAfterMs = 1000) =>
			classifyCreate({ ok: false, kind: "retry", error, retryAfterMs });
		for (const e of [
			"quote_changed",
			"item_unavailable",
			"coupon_invalid",
			"mixed_sellers",
			"invalid_phone",
		])
			expect(final(422, e)).toEqual({ kind: "refused", error: e });
		// Says nothing about the order (it may exist from an earlier send): never a refusal.
		expect(final(401, "unauthenticated")).toMatchObject({
			kind: "later",
			cause: "final:401:unauthenticated",
		});
		expect(final(422, "idempotency_key_reused")).toMatchObject({
			kind: "later",
		});
		expect(final(404, "not_found")).toMatchObject({ kind: "later" });
		expect(final(409, "out_of_stock")).toEqual({
			kind: "refused",
			error: "out_of_stock",
		});
		expect(retry("request_in_progress")).toEqual({
			kind: "later",
			cause: "request_in_progress",
			retryAfterMs: 1000,
		});
		expect(retry("retry_later", 2000)).toMatchObject({
			kind: "later",
			retryAfterMs: 2000,
		});
		expect(retry("web_orders_paused")).toMatchObject({
			kind: "not_taken",
			error: "web_orders_paused",
		});
		expect(retry("too_fast", 60_000)).toMatchObject({
			kind: "not_taken",
			error: "too_fast",
			retryAfterMs: 60_000,
		});
		expect(retry("coupon_attempts_exceeded")).toMatchObject({
			kind: "not_taken",
		});
		expect(
			classifyCreate({ ok: false, kind: "unreachable", cause: "timeout" }),
		).toMatchObject({
			kind: "later",
			cause: "timeout",
		});
		// A 201 without a usable body is not an order the website can show: ask again later.
		expect(
			classifyCreate({
				ok: true,
				status: 201,
				data: {} as never,
				replayed: false,
			}),
		).toMatchObject({
			kind: "later",
		});
	});

	it("CRM labels → public statuses; internal and unknown never guessed", () => {
		expect(publicStatusOf("awaiting_discount_approval")).toBe(
			"AwaitingConfirmation",
		);
		expect(publicStatusOf("out_of_stock")).toBe("AwaitingConfirmation");
		expect(publicStatusOf("packed")).toBe("Preparing");
		expect(publicStatusOf("sending")).toBe("AwaitingPickup");
		expect(publicStatusOf("returned")).toBe("ReturnReview");
		expect(publicStatusOf("cancel_requested")).toBe("ProcessingReview");
		expect(publicStatusOf("cancelled")).toBe("Cancelled");
		expect(publicStatusOf("deleted")).toBe("Deleted");
		expect(publicStatusOf("something_new")).toBe("ProcessingReview");
	});

	it("coupon reasons in the website's words", () => {
		expect(couponErrorOf("exhausted")).toBe("USED_UP");
		expect(couponErrorOf("customer_limit")).toBe("USED_UP");
		expect(couponErrorOf("min_subtotal")).toBe("MIN_ORDER");
		expect(couponErrorOf("bound_other")).toBe("OTHER_PHONE");
		expect(couponErrorOf("zero_discount")).toBe("NO_DISCOUNT");
		expect(couponErrorOf("channel")).toBe("NOT_FOUND");
		expect(couponErrorOf(undefined)).toBe("NOT_FOUND");
	});

	it("a CRM quote must add up to the last đồng", () => {
		const basis = {
			lines: [{ variantId: "v", qty: 2, quotedUnitPrice: 100 }],
			shippingFee: 10,
		};
		const good = {
			lines: [
				{
					variantId: "v",
					qty: 2,
					unitPrice: 100,
					campaignDiscount: 40,
					couponDiscount: 10,
					net: 150,
				},
			],
			merchandise: 200,
			campaignDiscount: 40,
			couponDiscount: 10,
			shippingFee: 10,
			grandTotal: 160,
			fingerprint: "f",
			changed: false,
		};
		const id = (v: string) => `w-${v}`;
		expect(mapCrmQuote(good, basis, id)).toMatchObject({
			lines: [
				{
					variantId: "w-v",
					unitPrice: 80,
					lineTotal: 160,
					listPrice: 100,
					discount: 10,
				},
			],
			merchandiseTotal: 150,
			merchandiseBeforeDiscounts: 160,
			grandTotal: 160,
		});
		const bad: [string, object][] = [
			["grand total", { grandTotal: 161 }],
			["shipping fee", { shippingFee: 0, grandTotal: 150 }],
			[
				"campaign per unit",
				{
					lines: [{ ...good.lines[0], campaignDiscount: 41, net: 149 }],
					campaignDiscount: 41,
					grandTotal: 159,
				},
			],
			["line net", { lines: [{ ...good.lines[0], net: 151 }] }],
			["amount", { merchandise: 200.5 }],
			["line", { lines: [{ ...good.lines[0], variantId: "x" }] }],
			["line count", { lines: [] }],
			["coupon total", { couponDiscount: 0 }],
		];
		for (const [reason, patch] of bad)
			expect(
				() => mapCrmQuote({ ...good, ...patch }, basis, id),
				reason,
			).toThrow(CrmQuoteMismatch);
	});
});

describe("web campaign rounding: the website engine, the committed table, the CRM's table", () => {
	const fixture = join(
		__dirname,
		"../../../tests/fixtures/web-campaign-rounding.json",
	);
	const crmFile = join(
		__dirname,
		"../../../../crm/testdata/contracts/web-campaign-rounding.json",
	);
	// Same grid as apps/crm/testdata/contracts/web-campaign.gen.mjs (Task 452).
	const prices = [
		1, 2, 3, 49, 50, 51, 99, 101, 149, 150, 151, 1005, 9999, 33333, 99999,
		149500, 199000, 249999, 1234567, 9007199254,
	];
	const percents = [1, 5, 9, 15, 33, 49, 50, 51, 66, 99];
	const table = prices.flatMap((listPrice) =>
		percents.map((percent) => {
			const salePrice = campaignPrice(listPrice, percent);
			return {
				listPrice,
				percent,
				salePrice,
				applies: salePrice > 0 && salePrice < listPrice,
			};
		}),
	);

	it("tests/fixtures/web-campaign-rounding.json is the engine's own table", () => {
		if (process.env.UPDATE_FIXTURES === "1")
			writeFileSync(fixture, `${JSON.stringify(table, null, 1)}\n`);
		expect(JSON.parse(readFileSync(fixture, "utf8"))).toEqual(table);
	});

	it.runIf(existsSync(crmFile))(
		"the CRM rounds web campaigns exactly like the website (its contract test data)",
		() => {
			expect(JSON.parse(readFileSync(crmFile, "utf8"))).toEqual(
				JSON.parse(readFileSync(fixture, "utf8")),
			);
		},
	);
});
