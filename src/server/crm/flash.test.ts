import { forgetOrderViews } from "./orders";
// Flash sale through the CRM (Task 217, M5-34) [FS02][FS04][FS11][FS15][FS18]: state from webFlashCurrent (paused
// when the CRM does not answer), one Idempotency-Key per shopper and item resent with X-Attempt rising, a lost
// "bought" coming back as the stored answer, no CRM call without a valid phone, the hold completed with the fee of
// webShippingQuote. The fake CRM is a real HTTP server (tests/support/fake-crm.ts).
import { orderSchema } from "../../features/checkout/contracts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	crmProduct,
	productId,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import {
	type FakeCrm,
	startFakeCrm,
	times,
} from "../../../tests/support/fake-crm";
import { createHandler } from "../commerce/http";
import {
	type Config,
	createCommerce,
	stopCrmOrderTimers,
} from "../commerce/service";
import { resetRateLimits } from "../security/rate-limit";
import { createCatalogSync } from "./catalog-sync";
import { type CrmSchemas, createCrmClient } from "./client";
import {
	FLASH_MAX_TRIES,
	flashBuy,
	mapFlashState,
	normalizePhone,
	resetFlashState,
} from "./flash";
import { CRM_MODEL_PREFIX, CRM_VARIANT_PREFIX } from "./mapping";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

const OWNER = "c".repeat(64);
const OTHER = "d".repeat(64);
const SALE = "5a1e0000-0000-4000-8000-000000000001";
const ITEM = "17e30000-0000-4000-8000-000000000001";
const ITEM2 = "17e30000-0000-4000-8000-000000000002";
const PHONE = "0912345678";
const IP = "203.0.113.7";
const recipient = {
	name: "Nguyễn Thị Minh Anh",
	mobile: PHONE,
	address: "12 Phố Huế, tầng 3",
	cityId: 1,
	wardId: 4,
	locationVersion: "v2" as const,
};

const item = (
	o: Partial<CrmSchemas["WebFlashItemState"]> = {},
): CrmSchemas["WebFlashItemState"] => ({
	id: ITEM,
	variantId: variantId(1, 0),
	productId: productId(1),
	salePrice: 299_000,
	regularPrice: 450_000,
	quantity: 30,
	perCustomerLimit: 1,
	holdMinutes: 10,
	remaining: 12,
	soldOut: false,
	...o,
});
const sale = (
	o: Partial<CrmSchemas["WebFlashSaleState"]> = {},
): CrmSchemas["WebFlashSaleState"] => ({
	id: SALE,
	name: "Flash sale 11.11",
	startsAt: new Date(Date.now() - 3600_000).toISOString(),
	endsAt: new Date(Date.now() + 3600_000).toISOString(),
	status: "open",
	items: [
		item(),
		item({
			id: ITEM2,
			variantId: variantId(2, 0),
			productId: productId(2),
			remaining: 0,
			soldOut: true,
		}),
	],
	...o,
});

describe("flash sale through the CRM (createCommerce, crm mode)", () => {
	let crm: FakeCrm;
	let dir: string;
	let extra: Partial<Config>;
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-flash-"));
		extra = {};
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [crmProduct(1), crmProduct(2)];
		crm.state.shipping.carriers = [
			{
				accountId: "7e57ca11-0000-4000-8000-000000000001",
				carrierKey: "spx",
				name: "SPX Express",
				preferred: true,
				service: "Tiêu chuẩn",
				fee: 25_000,
			},
		];
		crm.state.flash.sales = [sale()];
		await createCatalogSync({
			client: createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey }),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		stopCrmOrderTimers();
		resetCrmRuntimes();
		resetFlashState();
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
		notify: () => undefined,
		flashSale: true,
		...extra,
	});
	const api = () => createCommerce(config());
	const buys = () => crm.requests.filter((r) => r.operation === "webFlashBuy");
	const buy = (owner = OWNER, phone = PHONE, itemId = ITEM) =>
		api().flashBuy(owner, { saleId: SALE, itemId, phone }, { clientIp: IP });
	const errorOf = async (p: Promise<unknown>) => {
		const e = (await p.then(
			() => null,
			(x: unknown) => x,
		)) as { code?: string; status?: number } | null;
		return e && { code: e.code, status: e.status };
	};

	it("shows the CRM's sale with website ids, prices, slots, limit and hold minutes", async () => {
		const s = await api().flashState();
		expect(s.paused).toBe(false);
		if (s.paused) return;
		expect(s.sales).toHaveLength(1);
		expect(s.sales[0].items[0]).toEqual({
			id: ITEM,
			variantId: CRM_VARIANT_PREFIX + variantId(1, 0),
			productId: CRM_MODEL_PREFIX + productId(1),
			salePrice: 299_000,
			regularPrice: 450_000,
			quantity: 30,
			remaining: 12,
			soldOut: false,
			perCustomerLimit: 1,
			holdMinutes: 10,
		});
		expect(s.sales[0].items[1].soldOut).toBe(true);
	});

	it("buys: bought with expiresAt; the CRM gets the key, X-Attempt 1, phone, qty 1 and the shopper's IP [FS02]", async () => {
		const r = await buy();
		expect(r).toMatchObject({
			result: "bought",
			ref: expect.stringMatching(/^WF-/),
		});
		expect(r.result === "bought" && Date.parse(r.expiresAt)).toBeGreaterThan(
			Date.now(),
		);
		expect(buys()).toHaveLength(1);
		const sent = buys()[0];
		expect(sent.headers["idempotency-key"]).toMatch(/^fb_[0-9a-f]{32}$/);
		expect(sent.headers["x-attempt"]).toBe("1");
		expect(sent.body).toEqual({
			externalRef: (r as { ref: string }).ref,
			phone: PHONE,
			qty: 1,
			clientIp: IP,
		});
		// The same click again while the hold runs: the same hold, no second call.
		expect(await buy()).toEqual(r);
		expect(buys()).toHaveLength(1);
	});

	it("sold out and over the limit are the CRM's final answers", async () => {
		expect(await buy(OWNER, PHONE, ITEM2)).toEqual({ result: "sold_out" });
		await buy(OWNER);
		// Another browser, same phone: the CRM's per-customer limit.
		expect(await buy(OTHER)).toEqual({ result: "over_limit" });
	});

	it("503 three times then bought: 4 sends with one key, X-Attempt 1→4 [FS04]", async () => {
		crm.script(
			"webFlashBuy",
			...times(3, {
				kind: "error",
				status: 503,
				error: "retry_later",
				retryAfter: 2,
			}),
		);
		const answers = [];
		for (let i = 0; i < 4; i++) answers.push(await buy());
		expect(answers.slice(0, 3)).toEqual(
			times(3, { result: "busy", retryAfterMs: 2000 } as never),
		);
		expect(answers[3].result).toBe("bought");
		expect(new Set(buys().map((r) => r.headers["idempotency-key"])).size).toBe(
			1,
		);
		expect(buys().map((r) => r.headers["x-attempt"])).toEqual([
			"1",
			"2",
			"3",
			"4",
		]);
		expect(
			new Set(
				buys().map((r) => (r.body as { externalRef: string }).externalRef),
			).size,
		).toBe(1);
		expect(FLASH_MAX_TRIES).toBe(5);
	});

	it("409 request_in_progress (a stopped CRM still holds the key) → «busy» after Retry-After, same key, then bought; never failed (Task 533)", async () => {
		crm.script(
			"webFlashBuy",
			...times(2, {
				kind: "error",
				status: 409,
				error: "request_in_progress",
				retryAfter: 2,
			}),
		);
		const answers = [await buy(), await buy(), await buy()];
		expect(answers.slice(0, 2)).toEqual(
			times(2, { result: "busy", retryAfterMs: 2000 } as never),
		);
		expect(answers[2].result).toBe("bought");
		expect(new Set(buys().map((r) => r.headers["idempotency-key"])).size).toBe(
			1,
		);
		expect(buys().map((r) => r.headers["x-attempt"])).toEqual(["1", "2", "3"]);
		expect(crm.state.flash.holds.size).toBe(1);
	});

	it("409 request_in_progress without Retry-After waits the 1 s default, not an error", async () => {
		crm.script("webFlashBuy", {
			kind: "error",
			status: 409,
			error: "request_in_progress",
		});
		expect(await buy()).toEqual({ result: "busy", retryAfterMs: 1000 });
		expect((await buy()).result).toBe("bought");
	});

	it("answer lost after the CRM wrote it: the resend gets the stored bought, one hold only [FS04]", async () => {
		crm.script("webFlashBuy", { kind: "lose-answer" });
		expect((await buy()).result).toBe("busy");
		const r = await buy();
		expect(r.result).toBe("bought");
		expect(crm.state.flash.holds.size).toBe(1);
		expect(buys().map((x) => x.headers["x-attempt"])).toEqual(["1", "2"]);
		expect(crm.state.flash.holds.has((r as { ref: string }).ref)).toBe(true);
	});

	it("429 too_fast → «Thao tác quá nhanh» answer, the key kept", async () => {
		crm.script("webFlashBuy", {
			kind: "error",
			status: 429,
			error: "too_fast",
			retryAfter: 3,
		});
		expect(await buy()).toEqual({ result: "too_fast", retryAfterMs: 3000 });
		expect((await buy()).result).toBe("bought");
		expect(buys()[1].headers["x-attempt"]).toBe("2");
	});

	it("a missing or wrong phone never reaches the CRM [FS18]", async () => {
		for (const p of ["", "091234", "abc", "+1 555 0100", "0912 345 67"])
			expect(await buy(OWNER, p)).toEqual({ result: "phone_invalid" });
		expect(buys()).toHaveLength(0);
		// Ways people type a right number.
		expect(normalizePhone("0912 345 678")).toBe(PHONE);
		expect(normalizePhone("+84 912.345.678")).toBe(PHONE);
		expect(normalizePhone("84912345678")).toBe(PHONE);
	});

	it("a new phone or a final answer starts a new key; a busy key goes on with the same phone", async () => {
		crm.script("webFlashBuy", {
			kind: "error",
			status: 503,
			error: "retry_later",
		});
		await buy();
		await buy(OWNER, "0987654321");
		const keys = buys().map((r) => r.headers["idempotency-key"]);
		expect(keys[0]).not.toBe(keys[1]);
		expect(buys()[1].headers["x-attempt"]).toBe("1");
	});

	it("a hold still running is kept when another phone is typed: no second slot, its page still opens", async () => {
		const first = await buy();
		expect(first.result).toBe("bought");
		const again = await buy(OWNER, "0987654321");
		expect(again).toEqual(first);
		expect(buys()).toHaveLength(1);
		const ref = (first as { ref: string }).ref;
		expect(await api().flashHold(OWNER, ref)).toMatchObject({
			ref,
			phone: PHONE,
			status: "holding",
		});
	});

	it("CRM down: state paused, a click answers paused, and ordinary shopping still works [FS11]", async () => {
		crm.down();
		expect(await api().flashState()).toMatchObject({ paused: true });
		resetFlashState();
		expect(await buy()).toEqual({ result: "paused" });
		expect(buys()).toHaveLength(0);
		// The catalogue copy answers as before: the regular piece is still on sale at its regular price.
		const product = api().product(api().catalog({}).items[0].slug);
		expect(product.variants[0].unitPrice).toBe(450_000);
		crm.up();
	});

	it("keeps the state 2 s (one CRM call for many shoppers)", async () => {
		await Promise.all([
			api().flashState(),
			api().flashState(),
			api().flashState(),
		]);
		await api().flashState();
		expect(
			crm.requests.filter((r) => r.operation === "webFlashCurrent"),
		).toHaveLength(1);
	});

	it("FLASH_SALE_ENABLED off: every flash path is 404 and the CRM is not asked", async () => {
		extra = { flashSale: false };
		expect(await errorOf(api().flashState())).toEqual({
			code: "NOT_FOUND",
			status: 404,
		});
		expect(await errorOf(buy())).toEqual({ code: "NOT_FOUND", status: 404 });
		expect(
			crm.requests.filter((r) => r.operation.startsWith("webFlash")),
		).toHaveLength(0);
	});

	it("hold page → shipping from webShippingQuote → complete: order new, fee and choice sent, COD [FS15]", async () => {
		const b = await buy();
		const ref = (b as { ref: string }).ref;
		const hold = await api().flashHold(OWNER, ref);
		expect(hold).toMatchObject({
			ref,
			status: "holding",
			salePrice: 299_000,
			phone: PHONE,
		});
		// Another browser cannot open the hold.
		await expect(api().flashHold(OTHER, ref)).rejects.toThrow("NOT_FOUND");
		const options = await api().flashShipping(OWNER, { ref, recipient });
		expect(options.options.map((o) => [o.carrierName, o.customerFee])).toEqual([
			["SPX Express", 25_000],
		]);
		const quote = crm.requests.find((r) => r.operation === "webShippingQuote");
		expect(quote?.body).toEqual({
			provinceCode: "01",
			wardCode: "00004",
			weightGrams: 500,
			value: 299_000,
			cod: 299_000,
		});
		const done = await api().flashComplete(OWNER, {
			ref,
			recipient,
			shippingOptionRef: options.options[0].ref,
			note: "Giao giờ hành chính",
		});
		expect(done).toEqual({
			result: "completed",
			code: crm.state.flash.holds.get(ref)?.code,
			grandTotal: 324_000,
		});
		const sent = crm.requests.find((r) => r.operation === "webFlashComplete");
		expect(sent?.body).toEqual({
			phone: PHONE,
			shipAddress: {
				name: recipient.name,
				phone: PHONE,
				line: recipient.address,
				provinceCode: "01",
				wardCode: "00004",
			},
			shippingFee: 25_000,
			shippingChoice: {
				accountId: "7e57ca11-0000-4000-8000-000000000001",
				service: "Tiêu chuẩn",
				fee: 25_000,
				quote: {
					provinceCode: "01",
					wardCode: "00004",
					weightGrams: 500,
					value: 299_000,
					cod: 299_000,
				},
			},
			note: "Giao giờ hành chính",
		});
		expect(sent?.headers["idempotency-key"]).toMatch(/^fc_[0-9a-f]{48}$/);
		expect((await api().flashHold(OWNER, ref)).status).toBe("completed");
		// Sending again answers the same order without a second call.
		expect(
			await api().flashComplete(OWNER, {
				ref,
				recipient,
				shippingOptionRef: options.options[0].ref,
			}),
		).toEqual(done);
		expect(
			crm.requests.filter((r) => r.operation === "webFlashComplete"),
		).toHaveLength(1);
	});

	describe("the CRM closed the order but its answer was lost (29/12/2026)", () => {
		const past = () => {
			const at = Date.now() + 11 * 60_000;
			vi.spyOn(Date, "now").mockReturnValue(at);
			crm.state.flash.serverTime = new Date(at).toISOString();
		};
		async function lost(step: "lose-answer" | "drop") {
			const ref = ((await buy()) as { ref: string }).ref;
			const options = await api().flashShipping(OWNER, { ref, recipient });
			const complete = () =>
				api().flashComplete(OWNER, {
					ref,
					recipient,
					shippingOptionRef: options.options[0].ref,
				});
			crm.script("webFlashComplete", { kind: step });
			expect(await errorOf(complete())).toEqual({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
			return { ref, complete };
		}
		const sends = () =>
			crm.requests.filter((r) => r.operation === "webFlashComplete");

		it("the hold's time is up → the page asks the CRM again with the same request and shows the order, never 'expired'", async () => {
			const { ref } = await lost("lose-answer");
			past();
			expect(await api().flashHold(OWNER, ref)).toMatchObject({
				status: "completed",
				code: crm.state.flash.holds.get(ref)?.code,
				grandTotal: 324_000,
			});
			expect(sends()).toHaveLength(2);
			expect(sends()[1].body).toEqual(sends()[0].body);
			expect(sends()[1].headers["idempotency-key"]).toBe(
				sends()[0].headers["idempotency-key"],
			);
			await api().flashHold(OWNER, ref);
			expect(sends()).toHaveLength(2);
		});

		it("'Hoàn tất' pressed again after the time is up → the order, not 'expired'", async () => {
			const { ref, complete } = await lost("lose-answer");
			past();
			expect(await complete()).toEqual({
				result: "completed",
				code: crm.state.flash.holds.get(ref)?.code,
				grandTotal: 324_000,
			});
		});

		it("the CRM still does not answer → 'try again' (503), not 'expired'; then its answer", async () => {
			const { ref } = await lost("lose-answer");
			past();
			crm.down();
			expect(await errorOf(api().flashHold(OWNER, ref))).toEqual({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
			crm.up();
			expect((await api().flashHold(OWNER, ref)).status).toBe("completed");
		});

		it("the CRM never got it and the time is up → expired, and no order", async () => {
			const { ref } = await lost("drop");
			past();
			expect((await api().flashHold(OWNER, ref)).status).toBe("expired");
			expect(crm.state.flash.holds.get(ref)?.completed).toBeUndefined();
		});

		it("while the hold still runs, opening the page orders nothing on its own", async () => {
			const { ref } = await lost("drop");
			expect((await api().flashHold(OWNER, ref)).status).toBe("holding");
			expect(sends()).toHaveLength(1);
		});

		it("a new click on the same item after the time is up → the order already made, no second slot", async () => {
			const { ref } = await lost("lose-answer");
			past();
			crm.state.flash.sales = [
				sale({ endsAt: new Date(Date.now() + 3_600_000).toISOString() }),
			];
			resetFlashState();
			expect(await buy()).toMatchObject({ result: "bought", ref });
			expect(buys()).toHaveLength(1);
		});
	});

	it("a completed flash order can be looked up by its code and phone, and opens as an order (29/12/2026)", async () => {
		const ref = ((await buy()) as { ref: string }).ref;
		const options = await api().flashShipping(OWNER, { ref, recipient });
		const done = await api().flashComplete(OWNER, {
			ref,
			recipient,
			shippingOptionRef: options.options[0].ref,
			note: "Giao giờ hành chính",
		});
		const code = (done as { code: string }).code;
		const other = "c".repeat(64);
		expect(() =>
			api().lookupOrder(other, { orderRef: code, mobile: "0987654321" }),
		).toThrow("NOT_FOUND");
		expect(api().lookupOrder(other, { orderRef: code, mobile: PHONE })).toEqual(
			{ publicRef: ref },
		);
		const order = await api().order(other, ref);
		expect(orderSchema.safeParse(order).success).toBe(true);
		expect(order).toMatchObject({
			publicRef: ref,
			code,
			source: "crm",
			status: "AwaitingConfirmation",
			lines: [
				{
					variantId: CRM_VARIANT_PREFIX + variantId(1, 0),
					quantity: 1,
					unitPrice: 299_000,
					lineTotal: 299_000,
					listPrice: 450_000,
				},
			],
			shippingFee: { state: "QUOTED", amount: 25_000 },
			merchandiseTotal: 299_000,
			payableTotal: 324_000,
			note: "Giao giờ hành chính",
			recipient: { name: recipient.name, mobile: PHONE },
		});
		// The CRM's view of a flash line has the sale price as its unit price: the regular price stays on the page.
		crm.state.orderViews.set(ref, {
			externalRef: ref,
			code,
			status: "confirmed",
			displayStatus: "confirmed",
			lines: [
				{
					variantId: variantId(1, 0),
					sku: "A-1",
					name: "Váy",
					qty: 1,
					unitPrice: 299_000,
					net: 299_000,
					exchangeableQty: 0,
				},
			],
			merchandise: 299_000,
			discount: 0,
			shippingFee: 25_000,
			grandTotal: 324_000,
			createdAt: "2026-12-29T03:00:00Z",
			cancellable: true,
			priceReview: false,
		});
		forgetOrderViews();
		expect((await api().order(other, ref)).lines).toEqual(order.lines);
	});

	it("complete after the hold ran out → expired (CRM 422 hold_expired); the phone cannot change", async () => {
		const ref = ((await buy()) as { ref: string }).ref;
		const options = await api().flashShipping(OWNER, { ref, recipient });
		expect(
			await errorOf(
				api().flashComplete(OWNER, {
					ref,
					recipient: { ...recipient, mobile: "0987654321" },
					shippingOptionRef: options.options[0].ref,
				}),
			),
		).toEqual({ code: "INVALID_INPUT", status: 400 });
		crm.state.flash.serverTime = new Date(
			Date.now() + 11 * 60_000,
		).toISOString();
		expect(
			await api().flashComplete(OWNER, {
				ref,
				recipient,
				shippingOptionRef: options.options[0].ref,
			}),
		).toEqual({ result: "expired" });
		expect((await api().flashHold(OWNER, ref)).status).toBe("expired");
	});

	it("complete of an order the shop deleted (200 deleted, 0đ) → not an order: NOT_FOUND, nothing stored as completed", async () => {
		const ref = ((await buy()) as { ref: string }).ref;
		const options = await api().flashShipping(OWNER, { ref, recipient });
		const complete = () =>
			api().flashComplete(OWNER, {
				ref,
				recipient,
				shippingOptionRef: options.options[0].ref,
			});
		const held = crm.state.flash.holds.get(ref);
		if (!held) throw new Error("no hold");
		held.deleted = true;
		expect(await errorOf(complete())).toEqual({
			code: "NOT_FOUND",
			status: 404,
		});
		const hold = await api().flashHold(OWNER, ref);
		expect(hold.status).toBe("holding");
		expect(hold).not.toHaveProperty("code");
		expect(hold).not.toHaveProperty("grandTotal");
		// Nothing was remembered as the answer: a later try asks the CRM again.
		expect(await errorOf(complete())).toMatchObject({ code: "NOT_FOUND" });
		expect(
			crm.requests.filter((r) => r.operation === "webFlashComplete"),
		).toHaveLength(2);
	});

	it("complete with a shipping option of another parcel → SHIPPING_OPTION_INVALID, CRM not asked", async () => {
		const ref = ((await buy()) as { ref: string }).ref;
		const cart = await api().shippingOptions(OWNER, {
			lines: [{ variantId: CRM_VARIANT_PREFIX + variantId(1, 0), quantity: 1 }],
			recipient,
		});
		expect(
			await errorOf(
				api().flashComplete(OWNER, {
					ref,
					recipient,
					shippingOptionRef: cart.options[0].ref,
				}),
			),
		).toEqual({ code: "SHIPPING_OPTION_INVALID", status: 409 });
		expect(
			crm.requests.filter((r) => r.operation === "webFlashComplete"),
		).toHaveLength(0);
	});

	describe("HTTP (commerce/v1/flash/…)", () => {
		const handler = () => createHandler(config());
		const call = (
			path: string[],
			init: RequestInit & { headers?: Record<string, string> } = {},
		) =>
			handler()(
				new Request(`https://elimaz.com.vn/commerce/v1/${path.join("/")}`, {
					...init,
					headers: {
						...(init.method === "POST"
							? {
									origin: "https://elimaz.com.vn",
									"content-type": "application/json",
								}
							: {}),
						...init.headers,
					},
				}),
				path,
			);

		it("flash/state: public for 2 s at Cloudflare, no session cookie", async () => {
			const res = await call(["flash", "state"]);
			expect(res.status).toBe(200);
			expect(res.headers.get("cache-control")).toBe(
				"public, max-age=0, s-maxage=2",
			);
			expect(res.headers.get("set-cookie")).toBeNull();
			const body = (await res.json()) as { data: { sales: unknown[] } };
			expect(body.data.sales).toHaveLength(1);
			expect(JSON.stringify(body)).not.toContain(crm.serviceKey);
		});

		it("flash/buy sends the address Cloudflare saw (cf-connecting-ip), never x-forwarded-for", async () => {
			const res = await call(["flash", "buy"], {
				method: "POST",
				headers: {
					"cf-connecting-ip": "198.51.100.4",
					"x-forwarded-for": "10.0.0.1",
				},
				body: JSON.stringify({ saleId: SALE, itemId: ITEM, phone: PHONE }),
			});
			expect(res.status).toBe(200);
			expect(
				((await res.json()) as { data: { result: string } }).data.result,
			).toBe("bought");
			expect((buys()[0].body as { clientIp: string }).clientIp).toBe(
				"198.51.100.4",
			);
			expect(res.headers.get("cache-control")).toBe("private, no-store");
		});

		it("flash/buy from another site is refused (origin check)", async () => {
			const res = await call(["flash", "buy"], {
				method: "POST",
				headers: { origin: "https://evil.example" },
				body: JSON.stringify({ saleId: SALE, itemId: ITEM, phone: PHONE }),
			});
			expect(res.status).toBe(403);
			expect(buys()).toHaveLength(0);
		});
	});
});

describe("mapFlashState", () => {
	const known = (id: string) => id === CRM_VARIANT_PREFIX + variantId(1, 0);
	const raw = (
		items: CrmSchemas["WebFlashItemState"][],
	): CrmSchemas["WebFlashCurrent"] => ({
		serverTime: new Date().toISOString(),
		sales: [sale({ items })],
	});
	it("leaves out items that do not make sense or are not in the catalogue copy", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const s = mapFlashState(
			raw([
				item(),
				item({ id: ITEM2, salePrice: 450_000 }), // not a discount
				item({ id: ITEM2, remaining: 31 }),
				item({ id: ITEM2, perCustomerLimit: 0 }),
				item({ id: ITEM2, variantId: variantId(9, 0) }), // not in the copy
				item({ id: "x" }),
			]),
			known,
		);
		expect(s && !s.paused && s.sales[0].items.map((i) => i.id)).toEqual([ITEM]);
		// No usable item: no sale.
		const empty = mapFlashState(raw([item({ salePrice: 0 })]), known);
		expect(empty && !empty.paused && empty.sales).toEqual([]);
		expect(mapFlashState(undefined, known)).toBeNull();
	});
});

describe("flashBuy without a CRM answer at all", () => {
	it("a client that throws counts as failed, nothing stored as final", async () => {
		const puts: unknown[] = [];
		const r = await flashBuy(
			{
				client: { post: () => Promise.reject(new Error("boom")) },
				store: {
					flashGet: () => null,
					flashPut: (_o, rec) => void puts.push(rec),
					flashByRef: () => null,
				},
			},
			{
				owner: OWNER,
				phone: PHONE,
				clientIp: IP,
				item: {
					id: ITEM,
					saleId: SALE,
					saleName: "x",
					variantId: "crm-v",
					productId: "crm-model-p",
					salePrice: 1,
					regularPrice: 2,
					quantity: 1,
					remaining: 1,
					soldOut: false,
					perCustomerLimit: 1,
					holdMinutes: 10,
				},
			},
		);
		expect(r).toEqual({ result: "failed" });
		expect(puts).toHaveLength(1);
		expect((puts[0] as { result?: string }).result).toBeUndefined();
	});
});
