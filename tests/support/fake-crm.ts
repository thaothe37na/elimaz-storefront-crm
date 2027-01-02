// Fake CRM for storefront tests (Task 210, M5-27): a real HTTP server on 127.0.0.1 (random port) answering the
// /api/v1/web/* operations of contracts/crm-openapi.yaml. Every operation in the contract is routed by its
// operationId; a few have built-in behaviour (catalogue pages with ETag, one order per externalRef), the others
// answer 501 until a test (or a later task) registers a handler with `handle()`.
// Scripted scenarios per operation, consumed one per request: right answer, N × 503, answer lost after the write,
// CRM down, hang, quote_changed, out_of_stock, any reply. The idempotency store mirrors ADR-41: the same
// Idempotency-Key gets the stored answer back with Idempotent-Replayed: true.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { join } from "node:path";
import type { CrmSchemas } from "../../src/server/crm/client";
import type { CrmPaymentLink } from "../../src/server/crm/payments";

export type FakeReply = {
	status: number;
	body?: unknown;
	headers?: Record<string, string>;
};
export type FakeStep =
	/** The operation's normal behaviour. */
	| { kind: "ok" }
	| { kind: "reply"; reply: FakeReply }
	/** An Error body {error, request_id} with this status (Retry-After seconds when given). */
	| {
			kind: "error";
			status: number;
			error: string;
			retryAfter?: number;
			extra?: Record<string, unknown>;
	  }
	/** Never answer (the client must time out); `ms` answers normally after that long. */
	| { kind: "hang"; ms?: number }
	/** Do the write (and store it under the key) but cut the connection before the answer. */
	| { kind: "lose-answer" }
	/** Send 200 headers and the start of a body, then nothing (the client must time out while reading). */
	| { kind: "stall-body" }
	/** Reset the connection without doing anything. */
	| { kind: "drop" }
	| { kind: "quote_changed"; quote?: unknown }
	| { kind: "out_of_stock"; variantId: string; available?: number };

/** Affiliate (CTV) state of the fake: the programme settings, live codes, the clicks it took, the CTVs by web account. */
export type FakeAffiliate = {
	config: CrmSchemas["WebAffiliateConfig"];
	/** Live codes (upper case) */
	codes: Set<string>;
	clicks: CrmSchemas["WebAffiliateClickRequest"][];
	terms: CrmSchemas["AffiliateTerms"] | null;
	/** webAffiliateMe answers by X-Web-Account-Id (absent → 404 not_affiliate). */
	accounts: Map<string, CrmSchemas["WebAffiliateMe"]>;
	links: Map<string, CrmSchemas["WebAffiliateLink"][]>;
	orders: CrmSchemas["WebAffiliateOrder"][];
	payouts: CrmSchemas["WebAffiliatePayout"][];
	phones: Set<string>;
	/** Closed programme: webAffiliateApply answers 422 program_closed. */
	closed: boolean;
};

export type FakeRequest = {
	operation: string;
	method: string;
	path: string;
	params: Record<string, string>;
	query: Record<string, string>;
	headers: Record<string, string | undefined>;
	body: unknown;
};
export type FakeHandler = (
	req: FakeRequest,
	crm: FakeCrm,
) => FakeReply | Promise<FakeReply>;

export type FakeCrm = {
	url: string;
	serviceKey: string;
	/** Every request that reached a handler or a scripted step (not the ones refused while down). */
	requests: FakeRequest[];
	state: {
		products: CrmSchemas["WebProduct"][];
		changedProductIds: string[];
		taxonomy: CrmSchemas["WebTaxonomy"];
		sold: CrmSchemas["WebSoldItem"][];
		locations: CrmSchemas["WebLocations"];
		/** Variant ids with 1–3 sellable units (webAvailability `low`); `available` follows the product state. */
		lowStock: Set<string>;
		/** The count webAvailability gives for a low variant (lowStockQuantity, CRM Task 676); absent = no count sent. */
		lowStockQuantity: Map<string, number>;
		/** Orders by externalRef (one per externalRef, as the CRM does). */
		orders: Map<
			string,
			CrmSchemas["WebOrderCreated"] & { request: unknown; submittedVia: string }
		>;
		/** Added to the order number: a second fake CRM behind the same website must not give the first one's codes. */
		orderCodeOffset?: number;
		/** Task 212: webCreateOrder prices the order like webQuote and refuses as the CRM does (quote_changed,
		 * item_unavailable, out_of_stock, coupon_invalid); off by default (Task 210 tests send free-form orders). */
		priceOrders: boolean;
		/** Running web campaigns by CRM variant id (webQuote applies them). */
		campaigns: Map<string, { id: string; percent: number; revision: number }>;
		/** Task 463: the shop's web campaigns as the CRM keeps them (any status). webCampaigns lists scheduled/active
		 * (ETag), webCampaign finds one by link key (draft → 404), webQuote applies the running ones like the CRM
		 * (scope, lowest price, tie → smaller id, allowCoupon). `status` is what the CRM computed; tests set it. */
		webCampaigns: CrmSchemas["WebCampaignPublic"][];
		/** Task 464: home banners as the CRM keeps them. webHomeBanners lists the switched-on ones inside their hours
		 * (the CRM's other hiding rules are the tests' business: leave such a banner out or switch it off). */
		webBanners: (CrmSchemas["WebHomeBanner"] & { enabled: boolean })[];
		/** Task 464: looks as the CRM keeps them. `hidden` = why the CRM hides it now (product-missing, sold-out,
		 * photo-missing; set by tests). webHomeLooks home=true: on-home looks shown (≤ 6, in order) and on-home looks
		 * hidden for a watched reason; home=false: every look shown by its link; webLook: one of those by link key. */
		webLooks: (CrmSchemas["WebLook"] & {
			hidden?: CrmSchemas["LookHidden"];
			productName?: string;
			hiddenProductId?: string;
		})[];
		/** Coupons by upper-case code: an amount off the lines without a campaign, or a refusal reason. */
		coupons: Map<
			string,
			| { amount: number; phone?: string }
			| { reason: CrmSchemas["CouponRejectReason"] }
		>;
		/** webOrderChanges feed (keyset by changedAt, id). */
		orderChanges: CrmSchemas["WebOrderChange"][];
		/** webGetOrder answers by externalRef (absent → 404). */
		orderViews: Map<string, CrmSchemas["WebOrderView"]>;
		/** Bank transfers (CRM TT-4): the latest attempt of a bank_qr order by externalRef. A bank_qr order also gets
		 * its view; fakePayOrder and fakeExpireOrder move both as the CRM does. */
		payments: Map<string, CrmSchemas["WebOrderPayment"]>;
		/** Links staff send (CRM TT-8) by token; a cancelled link is not here (404). */
		paymentLinks: Map<string, CrmPaymentLink>;
		/** webCancelOrder answers by externalRef (absent: 200 cancelled when the order exists, else 404). */
		cancelOutcomes: Map<
			string,
			CrmSchemas["WebCancelOutcome"] | { status: number; error: string }
		>;
		/** Task 214: carriers shown on the web, in the shop's order (webShippingCarriers), and how webShippingQuote
		 * answers like the CRM: one option per row (repeat an accountId for each service of a carrier; every service of
		 * the preferred carrier is `preferred`), preferred first, then cheapest; carriers that fail are left out; none
		 * → the fallback fee as one `estimated` option, or 503 retry_later when the shop has none (QĐ19). */
		shipping: {
			carriers: (CrmSchemas["WebShippingCarrier"] & {
				service: string;
				fee: number;
				fails?: boolean;
			})[];
			fallbackFee: number | null;
			estimates: CrmSchemas["WebDeliveryEstimate"][];
		};
		/** Task 213: customer photos (webUploadRequestFile); `rejected` as the imager would mark a non-image. */
		files: Map<
			string,
			{
				bytes: number;
				contentType: string;
				rejected?: boolean;
				requestRef?: string;
			}
		>;
		/** Task 213: order requests by externalRef, newest first (webCreateRequest/webListRequests); staff messages and
		 * status changes are made by tests on these objects. */
		requests: Map<
			string,
			(CrmSchemas["WebCustomerRequest"] & { fileIds: string[] })[]
		>;
		/** Task 213: birthday profiles by phone (webRegisterBirthday; first registration wins) and stop codes. */
		birthdays: Map<
			string,
			CrmSchemas["WebBirthdayRequest"] & {
				stopToken: string;
				stoppedAt?: string;
			}
		>;
		/** Task 213: gifts the website must send (webBirthdayOutbox); given ones leave the list. */
		outbox: CrmSchemas["WebBirthdayOutboxItem"][];
		/** Task 213: code → first givenAt (webMarkCouponGiven). */
		given: Map<string, string>;
		/** Task 213: imported codes (webImportCoupons) by upper-case code. */
		imported: Map<string, CrmSchemas["WebCouponImportItem"]>;
		/** Task 213b (CRM Task 491): failures the website reported per code (webBirthdayGiftFailed). Rounds 1–2 hide
		 * the gift from the outbox until retryAt; the 3rd keeps it out (staff's "Cần nhắn"). */
		giftFailures: Map<string, { failures: number; retryAt?: string }>;
		/** Task 213b: birthday profiles imported (webImportBirthdays) by phone, with the website's own stop code. */
		importedBirthdays: Map<string, CrmSchemas["WebBirthdayImportItem"]>;
		/** Task 465: the shop paused web orders (webIntakeStatus; webCreateOrder refuses a sync order with 503
		 * web_orders_paused and still takes a queued one, as the CRM does). */
		webOrdersPaused: boolean;
		/** Website settings (webSite, plan WS-4). */
		webSite: CrmSchemas["WebSiteInfo"];
		/** Task 465: feedback kept by the CRM (webSubmitFeedback), one per Idempotency-Key. */
		feedback: (CrmSchemas["WebFeedbackRequest"] & { id: string })[];
		/** Task 213d (CRM Task 512): webBirthdaySettings answers this body with its ETag. Starts as the CRM's default
		 * when staff never saved (enabled false); tests may add fields the staff screen shares (the website ignores them). */
		birthdaySettings: CrmSchemas["BirthdaySettingsFields"] &
			Record<string, unknown>;
		affiliate: FakeAffiliate;
		/** Task 217 (CRM Task 203/204): flash sales as webFlashCurrent answers them (remaining counts down on each
		 * bought), and the draft orders of bought slots by externalRef. serverTime: the CRM clock (default now). */
		flash: {
			serverTime?: string;
			sales: CrmSchemas["WebFlashSaleState"][];
			holds: Map<
				string,
				{
					phone: string;
					saleId: string;
					itemId: string;
					code: string;
					expiresAt: string;
					completed?: CrmSchemas["WebFlashCompleted"];
					/** The shop deleted the order: webFlashComplete answers 200 with status deleted. */
					deleted?: boolean;
					request?: unknown;
				}
			>;
		};
	};
	/** Queue steps for an operation; each request consumes one. */
	script(operation: string, ...steps: FakeStep[]): void;
	handle(operation: string, handler: FakeHandler): void;
	/** CRM stopped: every connection is reset until up(). */
	down(): void;
	up(): void;
	close(): Promise<void>;
};

export const times = (n: number, step: FakeStep): FakeStep[] =>
	Array.from({ length: n }, () => step);

/** A valid-looking service key for tests (shape of identity.GenerateServiceKey). */
export const TEST_SERVICE_KEY = `ek_${"a".repeat(12)}_${"b2c3d4e5".repeat(6)}abcd`;

/** A pending bank transfer as the CRM answers it (made-up account; the QR text is only drawn). */
export function fakePayment(
	o: { amount?: number; minutes?: number } = {},
): CrmSchemas["WebOrderPayment"] {
	const amount = o.amount ?? 480_000;
	const transferCode = `ELZ${randomUUID().slice(0, 8).toUpperCase()}`;
	return {
		status: "pending",
		amount,
		transferCode,
		qrPayload: `00020101021238THU-${amount}-${transferCode}6304ABCD`,
		bankBin: "970400",
		bankName: "Ngân hàng Thử",
		accountNumber: "000111222333",
		accountName: "SHOP THU",
		expiresAt: new Date(Date.now() + (o.minutes ?? 30) * 60_000).toISOString(),
	};
}
/** Money arrived for a bank_qr order: short → the attempt stays pending and the order is partial; enough → paid. */
export function fakePayOrder(crm: FakeCrm, ref: string, amount: number) {
	const payment = crm.state.payments.get(ref);
	const view = crm.state.orderViews.get(ref);
	if (!payment || !view) throw new Error("no transfer for " + ref);
	const prepaidTotal = (view.prepaidTotal ?? 0) + amount;
	const paid = prepaidTotal >= payment.amount;
	crm.state.orderViews.set(ref, {
		...view,
		prepaidTotal,
		paymentStatus: paid ? "paid" : "partial",
	});
	if (paid && payment.status === "pending")
		crm.state.payments.set(ref, {
			...payment,
			status: "paid",
			paidAt: new Date().toISOString(),
		});
}
/** The deadline passed without enough money: the CRM cancels the order and closes the attempt. */
export function fakeExpireOrder(crm: FakeCrm, ref: string) {
	const payment = crm.state.payments.get(ref);
	const view = crm.state.orderViews.get(ref);
	if (!payment || !view) throw new Error("no transfer for " + ref);
	crm.state.payments.set(ref, { ...payment, status: "expired" });
	crm.state.orderViews.set(ref, {
		...view,
		status: "cancelled",
		displayStatus: "cancelled",
		cancellable: false,
	});
}

/** A link that is over, as the CRM answers it: no QR and no bank details (they are empty, not absent). */
export function fakeClosedLink(
	status: "cancelled" | "expired",
	closedReason?: CrmPaymentLink["closedReason"],
): CrmPaymentLink {
	return {
		orderCode: "DH000777",
		...(closedReason ? { closedReason } : {}),
		payment: {
			...fakePayment(),
			status,
			qrPayload: "",
			bankBin: "",
			bankName: "",
			accountNumber: "",
			accountName: "",
		},
	};
}

/**
 * Staff end a transfer by hand: its money attached without the code (attempt cancelled), or a late one on a restored
 * order (attempt stays expired). `received` 0: staff only let the order go on, to be paid on delivery.
 */
export function fakeKeepOrder(
	crm: FakeCrm,
	ref: string,
	o: { received: number; attempt: "cancelled" | "expired" },
) {
	const payment = crm.state.payments.get(ref);
	const view = crm.state.orderViews.get(ref);
	if (!payment || !view) throw new Error("no transfer for " + ref);
	crm.state.payments.set(ref, { ...payment, status: o.attempt });
	crm.state.orderViews.set(ref, {
		...view,
		status: "confirmed",
		displayStatus: "confirmed",
		prepaidTotal: o.received,
		paymentStatus:
			o.received >= view.grandTotal
				? "paid"
				: o.received
					? "partial"
					: "unpaid",
	});
}

type Route = {
	method: string;
	pattern: RegExp;
	names: string[];
	operation: string;
	/** The operation declares the IdempotencyKey parameter (required by the CRM). */
	needsKey: boolean;
};

/** Routes from the committed contract: path line, then method line, then operationId. */
export function contractRoutes(
	file = join(__dirname, "../../contracts/crm-openapi.yaml"),
): Route[] {
	const routes: Route[] = [];
	let path = "";
	let method = "";
	let current: Route | undefined;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		const p = /^ {2}(\/api\/v1\/web\/[^:]+):\s*$/.exec(line);
		if (p) {
			path = p[1];
			current = undefined;
		}
		const m = /^ {4}(get|post|put|patch|delete):\s*$/.exec(line);
		if (m && path) {
			method = m[1].toUpperCase();
			current = undefined;
		}
		if (current && line.includes('"#/components/parameters/IdempotencyKey"'))
			current.needsKey = true;
		const o = /^ {6}operationId:\s*(\w+)/.exec(line);
		if (o && path && method) {
			const names: string[] = [];
			const source = path.replace(/\{(\w+)\}/g, (_, n: string) => {
				names.push(n);
				return "([^/]+)";
			});
			current = {
				method,
				pattern: new RegExp(`^${source}$`),
				names,
				operation: o[1],
				needsKey: false,
			};
			routes.push(current);
			method = "";
		}
		if (/^components:/.test(line)) break;
	}
	return routes;
}

const errorReply = (
	status: number,
	error: string,
	extra: Record<string, unknown> = {},
	retryAfter?: number,
): FakeReply => ({
	status,
	body: { error, request_id: randomUUID(), ...extra },
	headers:
		retryAfter === undefined ? {} : { "Retry-After": String(retryAfter) },
});

const etagOf = (body: unknown) =>
	`"${createHash("sha256").update(JSON.stringify(body)).digest("hex")}"`;

const withEtag = (req: FakeRequest, body: unknown): FakeReply => {
	const etag = etagOf(body);
	if (req.headers["if-none-match"] === etag)
		return { status: 304, headers: { ETag: etag } };
	return { status: 200, body, headers: { ETag: etag } };
};

/** webHomeLooks as the CRM builds it (content.LookStatuses): times and the test-set `hidden` reason decide. */
function fakeLookList(crm: FakeCrm, home: boolean): CrmSchemas["WebLookList"] {
	const now = Date.now();
	const out: CrmSchemas["WebLookList"] = { items: [], hidden: [] };
	for (const { hidden, productName, hiddenProductId, ...l } of crm.state
		.webLooks) {
		if (home && !l.onHome) continue;
		const timed =
			(!l.startsAt || Date.parse(l.startsAt) <= now) &&
			(!l.endsAt || now < Date.parse(l.endsAt));
		if (timed && !hidden) {
			if (!home || out.items.length < 6) out.items.push(l);
		} else if (home && timed && hidden)
			out.hidden.push({
				id: l.id,
				name: l.name,
				reason: hidden,
				...(hiddenProductId ? { productId: hiddenProductId } : {}),
				...(productName ? { productName } : {}),
			});
	}
	return out;
}

/** The running campaign the CRM applies to one variant (promotion.ActiveForVariants): scope covers the product or
 * its category, 0 < round(list × (100 − %) / 100) < list, lowest price, tie → smaller id. */
function bestWebCampaign(crm: FakeCrm, variantId: string, list: number) {
	const product = crm.state.products.find((p) =>
		p.variants.some((v) => v.id === variantId),
	);
	if (!product) return undefined;
	let best:
		| {
				id: string;
				percent: number;
				revision: number;
				allowCoupon: boolean;
				price: number;
		  }
		| undefined;
	for (const c of crm.state.webCampaigns) {
		if (c.status !== "active") continue;
		const covers =
			c.scope === "all" ||
			(c.scope === "products" && c.targetIds.includes(product.id)) ||
			(c.scope === "categories" &&
				!!product.categoryIds[0] &&
				c.targetIds.includes(product.categoryIds[0]));
		if (!covers) continue;
		const price = Math.round((list * (100 - c.percent)) / 100);
		if (!(price > 0 && price < list)) continue;
		if (!best || price < best.price || (price === best.price && c.id < best.id))
			best = {
				id: c.id,
				percent: c.percent,
				revision: c.revision,
				allowCoupon: c.allowCoupon,
				price,
			};
	}
	return best;
}

/** Task 490 (CRM): the shopper's shipping pick against the CRM's own quote for the same body. The carrier must still
 * be shown on the web (else shipping_carrier_unavailable; no fallback fee set when the pick is the fallback, too);
 * one of its quoted services must have this fee (and this service, when given), the fallback fee must be the one
 * set, the order's shippingFee may not exceed the pick's fee, and on an order the quote's province and ward must be
 * the ship address (else shipping_fee_mismatch). Nothing quotable at all (every carrier failing, no fallback fee) →
 * retry_later (not checked); only the picked carrier failing → shipping_fee_mismatch (it is not in the quote). */
export function fakeCheckShipChoice(
	crm: FakeCrm,
	choice: CrmSchemas["WebShippingChoice"],
	shippingFee: number,
	shipAddress?: { provinceCode?: string; wardCode?: string },
): "shipping_carrier_unavailable" | "shipping_fee_mismatch" | "retry" | null {
	const ship = crm.state.shipping;
	if (choice.accountId) {
		const rows = ship.carriers.filter((c) => c.accountId === choice.accountId);
		if (!rows.length) return "shipping_carrier_unavailable";
		// As CheckChoice reads the CRM's own quote: unverifiable only when nothing can be quoted at all (every carrier
		// failing, no fallback fee); a picked carrier that fails is simply not in the quote → fee mismatch.
		if (ship.carriers.every((c) => c.fails) && ship.fallbackFee === null)
			return "retry";
		const live = rows.filter((c) => !c.fails);
		if (
			!live.some(
				(c) =>
					c.fee === choice.fee &&
					(!choice.service || c.service === choice.service),
			)
		)
			return "shipping_fee_mismatch";
	} else {
		if (ship.fallbackFee === null) return "shipping_carrier_unavailable";
		if (ship.fallbackFee !== choice.fee) return "shipping_fee_mismatch";
	}
	if (shippingFee > choice.fee) return "shipping_fee_mismatch";
	if (
		shipAddress &&
		(shipAddress.provinceCode !== choice.quote.provinceCode ||
			shipAddress.wardCode !== choice.quote.wardCode)
	)
		return "shipping_fee_mismatch";
	return null;
}

/** webQuote as the CRM computes it (Task 192), for the fake: list prices from the product state, campaign per unit
 * with the website rounding, coupon spread over the lines without a campaign, fingerprint over the CRM numbers. */
export function fakeQuote(
	crm: FakeCrm,
	body: {
		lines: CrmSchemas["WebQuoteLineInput"][];
		couponCode?: string;
		customerPhone?: string;
		shippingFee: number;
		shippingChoice?: CrmSchemas["WebShippingChoice"];
	},
): CrmSchemas["WebQuote"] {
	const variants = new Map(
		crm.state.products.flatMap((p) =>
			p.status === "active" ? p.variants.map((v) => [v.id, v] as const) : [],
		),
	);
	let changed = false;
	const lines: CrmSchemas["WebQuotedLine"][] = body.lines.map((l) => {
		const v = variants.get(l.variantId);
		if (!v || v.status !== "active" || !v.sellable)
			return {
				variantId: l.variantId,
				qty: l.qty,
				unitPrice: 0,
				campaignDiscount: 0,
				couponDiscount: 0,
				net: 0,
				problem: "unavailable" as const,
			};
		const c:
			| { id: string; percent: number; revision: number; allowCoupon?: boolean }
			| undefined =
			crm.state.campaigns.get(l.variantId) ??
			bestWebCampaign(crm, v.id, v.price);
		const sale = c ? Math.round((v.price * (100 - c.percent)) / 100) : v.price;
		const perUnit = c && sale > 0 && sale < v.price ? v.price - sale : 0;
		const problem = !v.available
			? ("out_of_stock" as const)
			: l.quotedUnitPrice !== v.price
				? ("price_changed" as const)
				: undefined;
		if (l.quotedUnitPrice !== v.price) changed = true;
		return {
			variantId: l.variantId,
			qty: l.qty,
			unitPrice: v.price,
			campaignDiscount: perUnit * l.qty,
			couponDiscount: 0,
			net: v.price * l.qty - perUnit * l.qty,
			...(perUnit
				? {
						campaign: {
							id: c!.id,
							revision: c!.revision,
							percent: c!.percent,
							allowCoupon: c!.allowCoupon === true,
						},
					}
				: {}),
			...(problem ? { problem } : {}),
		};
	});
	let coupon: CrmSchemas["WebQuoteCoupon"] | undefined;
	const code = body.couponCode?.trim().toUpperCase();
	if (code) {
		const found = crm.state.coupons.get(code);
		const eligible = lines.filter(
			(l) =>
				l.problem !== "unavailable" && (!l.campaign || l.campaign.allowCoupon),
		);
		if (!found) coupon = { code, applied: false, reason: "not_found" };
		else if ("reason" in found)
			coupon = { code, applied: false, reason: found.reason };
		else if (found.phone && found.phone !== body.customerPhone)
			coupon = { code, applied: false, reason: "bound_other" };
		else if (!eligible.length)
			coupon = { code, applied: false, reason: "min_subtotal" };
		else {
			const base = eligible.reduce((n, l) => n + l.net, 0);
			const amount = Math.min(found.amount, base);
			let left = amount;
			eligible.forEach((l, i) => {
				const share =
					i === eligible.length - 1
						? left
						: Math.floor((amount * l.net) / base);
				l.couponDiscount = share;
				l.net -= share;
				left -= share;
			});
			coupon = { code, applied: true };
		}
	}
	const counted = lines.filter((l) => l.problem !== "unavailable");
	const merchandise = counted.reduce((n, l) => n + l.unitPrice * l.qty, 0);
	const campaignDiscount = counted.reduce((n, l) => n + l.campaignDiscount, 0);
	const couponDiscount = counted.reduce((n, l) => n + l.couponDiscount, 0);
	const grandTotal =
		merchandise - campaignDiscount - couponDiscount + body.shippingFee;
	const fingerprint = createHash("sha256")
		.update(
			JSON.stringify([
				lines.map((l) => [
					l.variantId,
					l.qty,
					l.unitPrice,
					l.campaignDiscount,
					l.couponDiscount,
					l.net,
				]),
				body.shippingFee,
				grandTotal,
				coupon?.applied ? coupon.code : null,
				// Task 490: with a pick the fingerprint covers it (without one it stays as before).
				...(body.shippingChoice ? [body.shippingChoice] : []),
			]),
		)
		.digest("hex");
	return {
		lines,
		merchandise,
		campaignDiscount,
		couponDiscount,
		shippingFee: body.shippingFee,
		grandTotal,
		...(coupon ? { coupon } : {}),
		fingerprint,
		changed,
	};
}

const emptyProfile = (): CrmSchemas["MaskedPayoutProfile"] => ({
	exists: false,
	verified: false,
	holderMatches: false,
	taxCommitment: false,
	idLast4: "",
	taxCodeLast4: "",
	bankLast4: "",
	bankBin: "",
	bankName: "",
	accountHolder: "",
	version: 0,
});
const accountOf = (req: FakeRequest) => req.headers["x-web-account-id"] ?? "";

/** The CTV module of the web contract (CRM affiliate worktree): settings, code lookup, clicks, portal. */
const affiliateDefaults: Record<string, FakeHandler> = {
	webAffiliateConfig: (_req, crm) => ({
		status: 200,
		body: crm.state.affiliate.config,
	}),
	webAffiliateResolveCode(req, crm) {
		const code = req.params.code.toUpperCase();
		return {
			status: 200,
			body: {
				valid: crm.state.affiliate.codes.has(code),
				code: crm.state.affiliate.codes.has(code) ? code : "",
			},
		};
	},
	webAffiliateRecordClick(req, crm) {
		const b = req.body as CrmSchemas["WebAffiliateClickRequest"];
		const a = crm.state.affiliate;
		const valid = a.codes.has(b.code.toUpperCase());
		const counted = valid && !a.clicks.some((c) => c.clickId === b.clickId);
		if (counted) a.clicks.push(b);
		return {
			status: 201,
			body: {
				valid,
				counted,
				code: valid ? b.code.toUpperCase() : "",
				windowDays: a.config.windowDays,
			},
		};
	},
	webAffiliateCurrentTerms: (_req, crm) =>
		crm.state.affiliate.terms
			? { status: 200, body: crm.state.affiliate.terms }
			: errorReply(404, "not_found"),
	webAffiliateMe(req, crm) {
		const me = crm.state.affiliate.accounts.get(accountOf(req));
		return me ? { status: 200, body: me } : errorReply(404, "not_affiliate");
	},
	webAffiliateApply(req, crm) {
		const a = crm.state.affiliate;
		const b = req.body as CrmSchemas["WebAffiliateApplyRequest"];
		if (a.closed) return errorReply(422, "program_closed");
		if (a.phones.has(b.phone)) return errorReply(409, "affiliate_phone_taken");
		a.phones.add(b.phone);
		const me: CrmSchemas["WebAffiliateMe"] = {
			status: "pending",
			code: "",
			tier: "ctv",
			nextPayoutThreshold: 200_000,
			profile: emptyProfile(),
			balances: {
				estimated: 0,
				pending: 0,
				approved: 0,
				paid: 0,
				taxWithheld: 0,
			},
		};
		a.accounts.set(accountOf(req), me);
		return { status: 201, body: me };
	},
	webAffiliateAcceptTerms(req, crm) {
		const me = crm.state.affiliate.accounts.get(accountOf(req));
		if (!me) return errorReply(404, "not_affiliate");
		delete me.termsRequired;
		return { status: 200, body: me };
	},
	webAffiliatePutPayoutProfile(req, crm) {
		const me = crm.state.affiliate.accounts.get(accountOf(req));
		if (!me) return errorReply(404, "not_affiliate");
		const b = req.body as CrmSchemas["PayoutProfileInput"];
		me.profile = {
			exists: true,
			verified: false,
			holderMatches: false,
			taxCommitment: !!b.taxCommitment,
			idLast4: b.idNumber.slice(-4),
			taxCodeLast4: (b.taxCode ?? "").slice(-4),
			bankLast4: b.bankAccount.slice(-4),
			bankBin: b.bankBin,
			bankName: b.bankName,
			accountHolder: b.accountHolder,
			version: me.profile.version + 1,
		};
		return { status: 200, body: me.profile };
	},
	webAffiliateListLinks: (req, crm) => ({
		status: 200,
		body: { items: crm.state.affiliate.links.get(accountOf(req)) ?? [] },
	}),
	webAffiliateCreateLink(req, crm) {
		const b = req.body as CrmSchemas["WebCreateLinkRequest"];
		const link: CrmSchemas["WebAffiliateLink"] = {
			id: randomUUID(),
			landingPath: b.landingPath,
			label: b.label ?? "",
			clicks30d: 0,
			createdAt: new Date().toISOString(),
		};
		const list = crm.state.affiliate.links.get(accountOf(req)) ?? [];
		crm.state.affiliate.links.set(accountOf(req), [...list, link]);
		return { status: 201, body: link };
	},
	webAffiliateArchiveLink(req, crm) {
		const list = crm.state.affiliate.links.get(accountOf(req)) ?? [];
		crm.state.affiliate.links.set(
			accountOf(req),
			list.filter((l) => l.id !== req.params.id),
		);
		return { status: 204 };
	},
	webAffiliateOrders: (_req, crm) => ({
		status: 200,
		body: { items: crm.state.affiliate.orders },
	}),
	webAffiliatePayouts: (_req, crm) => ({
		status: 200,
		body: { items: crm.state.affiliate.payouts },
	}),
	webAffiliateStats: (_req, crm) => ({
		status: 200,
		body: {
			clicks: crm.state.affiliate.clicks.length,
			orders: crm.state.affiliate.orders.length,
			byDay: [],
		},
	}),
};

const defaults: Record<string, FakeHandler> = {
	...affiliateDefaults,
	webCatalogProducts(req, crm) {
		const all = crm.state.products;
		let body: CrmSchemas["WebProductPage"];
		if (req.query.ids) {
			const ids = new Set(req.query.ids.split(","));
			body = { items: all.filter((p) => ids.has(p.id)) };
		} else {
			const start = Number(req.query.cursor ?? 0) || 0;
			const limit = Math.min(Number(req.query.limit ?? 200) || 200, 200);
			const items = all.slice(start, start + limit);
			body =
				start + limit < all.length
					? { items, nextCursor: String(start + limit) }
					: { items };
		}
		const etag = etagOf(body);
		if (req.headers["if-none-match"] === etag)
			return { status: 304, headers: { ETag: etag } };
		return { status: 200, body, headers: { ETag: etag } };
	},
	webCampaigns(req, crm) {
		const body: CrmSchemas["WebCampaignList"] = {
			items: crm.state.webCampaigns.filter(
				(c) => c.status === "scheduled" || c.status === "active",
			),
		};
		return withEtag(req, body);
	},
	webCampaign(req, crm) {
		const c = crm.state.webCampaigns.find(
			(x) => x.linkKey === req.params.linkKey && x.status !== "draft",
		);
		return c ? { status: 200, body: c } : errorReply(404, "not_found");
	},
	webHomeBanners(req, crm) {
		const now = Date.now();
		const body: CrmSchemas["WebHomeBannerList"] = {
			items: crm.state.webBanners
				.filter(
					(b) =>
						b.enabled &&
						(!b.startsAt || Date.parse(b.startsAt) <= now) &&
						(!b.endsAt || now < Date.parse(b.endsAt)),
				)
				.map(({ enabled: _e, ...b }) => b),
		};
		return withEtag(req, body);
	},
	webHomeLooks(req, crm) {
		return withEtag(req, fakeLookList(crm, req.query.home === "true"));
	},
	webLook(req, crm) {
		// Task 678: a saved look the CRM hides is 200 with its reason (out of its hours, or the tests' `hidden`); only an
		// unknown key is 404.
		const key = req.params.linkKey.toLowerCase();
		const shown = fakeLookList(crm, false).items.find((x) => x.linkKey === key);
		if (shown) return { status: 200, body: shown };
		const saved = crm.state.webLooks.find((x) => x.linkKey === key);
		if (!saved) return errorReply(404, "not_found");
		const { hidden, productName: _p, hiddenProductId: _h, ...l } = saved;
		const now = Date.now();
		const reason: CrmSchemas["LookHidden"] =
			l.startsAt && now < Date.parse(l.startsAt)
				? "scheduled"
				: l.endsAt && now >= Date.parse(l.endsAt)
					? "expired"
					: (hidden ?? "disabled");
		return { status: 200, body: { ...l, hidden: reason } };
	},
	webCatalogTaxonomy(req, crm) {
		return withEtag(req, crm.state.taxonomy);
	},
	webLocations(req, crm) {
		return withEtag(req, crm.state.locations);
	},
	webSold30d(_req, crm) {
		const body: CrmSchemas["WebSold30"] = {
			items: crm.state.sold,
			asOf: new Date().toISOString(),
		};
		return { status: 200, body };
	},
	webAvailability(req, crm) {
		const ids = (req.query.variantIds ?? "").split(",").filter(Boolean);
		if (!ids.length || ids.length > 100)
			return errorReply(400, "invalid_variant_ids");
		const variants = new Map(
			crm.state.products.flatMap((p) => p.variants.map((v) => [v.id, v])),
		);
		const body: CrmSchemas["WebAvailability"] = {
			items: ids
				.filter((id) => variants.has(id))
				.sort()
				.map((id) => ({
					variantId: id,
					available: variants.get(id)!.available,
					low: crm.state.lowStock.has(id),
					...(crm.state.lowStockQuantity.has(id)
						? { lowStockQuantity: crm.state.lowStockQuantity.get(id) }
						: {}),
				})),
			ttlS: 5,
		};
		return { status: 200, body };
	},
	webCatalogChanges(_req, crm) {
		const body: CrmSchemas["WebCatalogChanges"] = {
			productIds: crm.state.changedProductIds,
			until: new Date().toISOString(),
			hasMore: false,
			serverTime: new Date().toISOString(),
		};
		return { status: 200, body };
	},
	webQuote(req, crm) {
		const body = req.body as CrmSchemas["WebQuoteRequest"];
		if (body.shippingChoice) {
			const bad = fakeCheckShipChoice(
				crm,
				body.shippingChoice,
				body.shippingFee,
			);
			if (bad === "retry") return errorReply(503, "retry_later", {}, 1);
			if (bad) return errorReply(422, bad);
		}
		return { status: 200, body: fakeQuote(crm, body) };
	},
	webCreateOrder(req, crm) {
		const order = req.body as CrmSchemas["WebOrderRequest"];
		const known = crm.state.orders.get(order.externalRef);
		if (known) {
			const { request: _r, submittedVia: _s, ...created } = known;
			return { status: 201, body: created };
		}
		// Task 465 (CRM Task 456): no Retry-After, nothing stored; a queued order is still taken.
		if (crm.state.webOrdersPaused && order.submittedVia === "sync")
			return errorReply(503, "web_orders_paused");
		// CRM TT-4: nothing stored, the shopper may send the same order again as cod.
		const bankQr = order.paymentMethod === "bank_qr";
		if (bankQr && !crm.state.webSite.payment?.bankQrEnabled)
			return errorReply(409, "payment_method_unavailable");
		let grandTotal = order.quoted?.grandTotal ?? 0;
		let priceReview = false;
		// Task 490: checked before the order is written; a direct order is refused (stored under the key), a queued one
		// is created for staff to look at (priceReview).
		if (order.shippingChoice) {
			const bad = fakeCheckShipChoice(
				crm,
				order.shippingChoice,
				order.shippingFee,
				order.shipAddress,
			);
			const sync = order.submittedVia === "sync";
			if (bad === "retry" && sync) return errorReply(503, "retry_later", {}, 1);
			if (bad && sync) return errorReply(422, bad);
			if (bad) priceReview = true;
		}
		if (crm.state.priceOrders) {
			const q = fakeQuote(crm, {
				lines: order.lines,
				couponCode: order.couponCode,
				customerPhone: order.customer.phone,
				shippingFee: order.shippingFee,
				shippingChoice: order.shippingChoice,
			});
			const unavailable = q.lines.filter((l) => l.problem === "unavailable");
			if (unavailable.length)
				return errorReply(422, "item_unavailable", {
					variantIds: unavailable.map((l) => l.variantId),
				});
			const short = q.lines.find((l) => l.problem === "out_of_stock");
			if (short)
				return errorReply(409, "out_of_stock", {
					variantId: short.variantId,
					available: 0,
				});
			const sync = order.submittedVia === "sync";
			if (sync && order.couponCode && !q.coupon?.applied)
				return errorReply(422, "coupon_invalid", { reason: q.coupon?.reason });
			if (sync && q.fingerprint !== order.quoted.fingerprint)
				return errorReply(422, "quote_changed", { quote: q });
			priceReview ||= !sync && q.fingerprint !== order.quoted.fingerprint;
			grandTotal = q.grandTotal;
		}
		const created: CrmSchemas["WebOrderCreated"] = {
			orderId: randomUUID(),
			code: `W${String((crm.state.orderCodeOffset ?? 0) + crm.state.orders.size + 1).padStart(6, "0")}`,
			status: "new",
			grandTotal,
			priceReview,
		};
		if (bankQr && grandTotal > 0) {
			created.payment = fakePayment({
				amount: grandTotal,
				minutes: crm.state.webSite.payment?.expiresMinutes,
			});
			crm.state.payments.set(order.externalRef, created.payment);
			crm.state.orderViews.set(order.externalRef, {
				externalRef: order.externalRef,
				code: created.code,
				status: "new",
				// The real CRM shows a shopper "new" while it waits for the money (its internal label stays inside);
				// only the attempt says that a transfer is awaited.
				displayStatus: "new",
				lines: [],
				merchandise: grandTotal - order.shippingFee,
				discount: 0,
				shippingFee: order.shippingFee,
				grandTotal,
				createdAt: new Date().toISOString(),
				cancellable: true,
				priceReview,
				paymentStatus: "unpaid",
				prepaidTotal: 0,
			});
		}
		crm.state.orders.set(order.externalRef, {
			...created,
			request: order,
			submittedVia: order.submittedVia,
		});
		return { status: 201, body: created };
	},
	webOrderChanges(req, crm) {
		const since = Date.parse(req.query.since ?? "");
		if (Number.isNaN(since)) return errorReply(400, "bad_request");
		const afterId = req.query.afterId;
		const limit = Number(req.query.limit ?? 100) || 100;
		const key = (c: CrmSchemas["WebOrderChange"]) =>
			[Date.parse(c.changedAt), c.id] as const;
		const rows = [...crm.state.orderChanges]
			.sort((a, b) => {
				const [ta, ia] = key(a);
				const [tb, ib] = key(b);
				return ta - tb || ia.localeCompare(ib);
			})
			.filter((c) => {
				const [t, id] = key(c);
				return t > since || (t === since && (!afterId || id > afterId));
			});
		const items = rows.slice(0, limit);
		const last = items.at(-1);
		const body: CrmSchemas["WebOrderChanges"] = {
			items,
			nextSince: last ? last.changedAt : new Date(since).toISOString(),
			...(last ? { nextAfterId: last.id } : {}),
			hasMore: rows.length > limit,
		};
		return { status: 200, body };
	},
	webGetOrder(req, crm) {
		const view = crm.state.orderViews.get(req.params.externalRef);
		return view ? { status: 200, body: view } : errorReply(404, "not_found");
	},
	getWebOrderPayment(req, crm) {
		const payment = crm.state.payments.get(req.params.externalRef);
		return payment
			? { status: 200, body: payment }
			: errorReply(404, "not_found");
	},
	getWebPaymentLink(req, crm) {
		const link = crm.state.paymentLinks.get(req.params.token);
		return link ? { status: 200, body: link } : errorReply(404, "not_found");
	},
	webShippingCarriers(_req, crm) {
		const seen = new Set<string>();
		const body: CrmSchemas["WebShippingCarriers"] = {
			carriers: crm.state.shipping.carriers
				.filter((c) => !seen.has(c.accountId) && !!seen.add(c.accountId))
				.map(({ accountId, carrierKey, name, preferred }) => ({
					accountId,
					carrierKey,
					name,
					preferred,
				})),
		};
		return { status: 200, body };
	},
	webShippingQuote(req, crm) {
		const b = req.body as Partial<CrmSchemas["WebShippingQuoteRequest"]>;
		const within = (n: unknown, min: number, max: number) =>
			Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
		// The contract's limits, as the CRM's generated decoder enforces them.
		if (
			!b?.provinceCode ||
			!b.wardCode ||
			!within(b.weightGrams, 1, 100_000) ||
			!within(b.value, 0, 1_000_000_000) ||
			!within(b.cod, 0, 1_000_000_000)
		)
			return errorReply(400, "bad_request");
		const options: CrmSchemas["WebShipOption"][] = crm.state.shipping.carriers
			.filter((c) => !c.fails)
			.map((c) => ({
				accountId: c.accountId,
				carrierKey: c.carrierKey,
				carrierName: c.name,
				service: c.service,
				fee: c.fee,
				preferred: c.preferred,
				estimated: false,
			}))
			.sort(
				(x, y) => Number(y.preferred) - Number(x.preferred) || x.fee - y.fee,
			);
		if (!options.length) {
			const fee = crm.state.shipping.fallbackFee;
			if (fee === null) return errorReply(503, "retry_later", {}, 1);
			options.push({ fee, preferred: false, estimated: true });
		}
		const body: CrmSchemas["WebShippingQuote"] = { options };
		return { status: 200, body };
	},
	webDeliveryEstimates(_req, crm) {
		const body: CrmSchemas["WebDeliveryEstimates"] = {
			provinces: crm.state.shipping.estimates,
		};
		return { status: 200, body };
	},
	webSite: (req, crm) => withEtag(req, crm.state.webSite),
	webIntakeStatus(_req, crm) {
		return { status: 200, body: { paused: crm.state.webOrdersPaused } };
	},
	webSubmitFeedback(req, crm) {
		// Same checks as the CRM's (Task 455); one row per key (the key store above).
		const b = req.body as CrmSchemas["WebFeedbackRequest"];
		const topics = ["product", "delivery", "website", "service", "other"];
		// Every limit of WebFeedbackRequest (contract), plus no unknown field.
		const max: Record<string, number> = {
			body: 2000,
			name: 80,
			contact: 120,
			orderRef: 60,
			page: 300,
			device: 120,
			clientHash: 128,
		};
		const known = new Set(["topic", "mood", ...Object.keys(max)]);
		if (
			!b ||
			typeof b !== "object" ||
			Object.keys(b).some((k) => !known.has(k)) ||
			!topics.includes(b.topic) ||
			typeof b.body !== "string" ||
			b.body.trim().length < 1 ||
			Object.entries(max).some(([k, n]) => {
				const v = (b as Record<string, unknown>)[k];
				return v !== undefined && (typeof v !== "string" || v.length > n);
			}) ||
			(b.mood !== undefined && (b.mood < 1 || b.mood > 5))
		)
			return errorReply(400, "invalid_input");
		const id = randomUUID();
		crm.state.feedback.push({ ...b, id });
		return { status: 201, body: { id } };
	},
	webCancelOrder(req, crm) {
		const ref = req.params.externalRef;
		const outcome = crm.state.cancelOutcomes.get(ref);
		if (outcome && "error" in outcome)
			return errorReply(outcome.status, outcome.error);
		if (outcome) return { status: 200, body: outcome };
		return crm.state.orders.has(ref)
			? { status: 200, body: { cancelled: true } }
			: errorReply(404, "not_found");
	},
	...requestHandlers(),
	...birthdayHandlers(),
	...flashHandlers(),
};

// Task 217: flash sale as the CRM answers it (Task 203/204 contract): bought / sold_out / over_limit / not_open,
// 400 phone_required, 404 for an unknown item; complete → new order, 422 hold_expired, 404 for another phone.
function flashHandlers(): Record<string, FakeHandler> {
	const nowOf = (crm: FakeCrm) =>
		crm.state.flash.serverTime
			? Date.parse(crm.state.flash.serverTime)
			: Date.now();
	const phoneOf = (raw: unknown) => {
		const d = typeof raw === "string" ? raw.replace(/[\s.-]/g, "") : "";
		if (/^0\d{9}$/.test(d)) return "+84" + d.slice(1);
		if (/^\+84\d{9}$/.test(d)) return d;
		return null;
	};
	let n = 0;
	return {
		webFlashCurrent(_req, crm) {
			return {
				status: 200,
				body: {
					serverTime: new Date(nowOf(crm)).toISOString(),
					sales: crm.state.flash.sales,
				},
			};
		},
		webFlashBuy(req, crm) {
			const b = req.body as CrmSchemas["WebFlashBuyRequest"];
			const phone = phoneOf(b?.phone);
			if (!phone) return errorReply(400, "phone_required");
			if (!b.externalRef || b.qty < 1 || !b.clientIp)
				return errorReply(400, "bad_request");
			const sale = crm.state.flash.sales.find(
				(s) => s.id === req.params.saleId,
			);
			const item = sale?.items.find((i) => i.id === req.params.itemId);
			if (!sale || !item) return errorReply(404, "not_found");
			if (sale.status !== "open")
				return { status: 200, body: { result: "not_open" } };
			const mine = [...crm.state.flash.holds.values()].filter(
				(h) => h.itemId === item.id && h.phone === phone,
			).length;
			if (mine + b.qty > item.perCustomerLimit)
				return { status: 200, body: { result: "over_limit" } };
			if (item.remaining < b.qty)
				return { status: 200, body: { result: "sold_out" } };
			item.remaining -= b.qty;
			item.soldOut = item.remaining === 0;
			const code = `DH${String(++n).padStart(6, "0")}`;
			const expiresAt = new Date(
				nowOf(crm) + item.holdMinutes * 60_000,
			).toISOString();
			crm.state.flash.holds.set(b.externalRef, {
				phone,
				saleId: sale.id,
				itemId: item.id,
				code,
				expiresAt,
			});
			return {
				status: 200,
				body: { result: "bought", code, externalRef: b.externalRef, expiresAt },
			};
		},
		webFlashComplete(req, crm) {
			const b = req.body as CrmSchemas["WebFlashCompleteRequest"];
			const hold = crm.state.flash.holds.get(req.params.externalRef);
			if (!hold || phoneOf(b?.phone) !== hold.phone)
				return errorReply(404, "not_found");
			// The shop deleted the order (24/12/2026): code and status only, after the phone check.
			if (hold.deleted)
				return {
					status: 200,
					body: {
						code: hold.code,
						status: "deleted",
						grandTotal: 0,
					} satisfies CrmSchemas["WebFlashCompleted"],
				};
			if (hold.completed) return { status: 200, body: hold.completed };
			if (Date.parse(hold.expiresAt) <= nowOf(crm))
				return errorReply(422, "hold_expired");
			const item = crm.state.flash.sales
				.flatMap((s) => s.items)
				.find((i) => i.id === hold.itemId);
			hold.completed = {
				code: hold.code,
				status: "new",
				grandTotal: (item?.salePrice ?? 0) + b.shippingFee,
			};
			hold.request = b;
			return { status: 200, body: hold.completed };
		},
	};
}

// Task 213: order requests as the CRM answers them (Task 195/486 rules the website relies on).
function requestHandlers(): Record<string, FakeHandler> {
	const known = (crm: FakeCrm, ref: string) =>
		crm.state.orders.has(ref) || crm.state.orderViews.has(ref);
	const view = (
		r: CrmSchemas["WebCustomerRequest"] & { fileIds: string[] },
	) => {
		const { fileIds: _f, ...out } = r;
		return out;
	};
	return {
		webUploadRequestFile(req, crm) {
			const type = req.headers["content-type"] ?? "";
			if (!/^image\//.test(type))
				return errorReply(415, "unsupported_media_type");
			if (!/^image\/(jpeg|png|webp)$/.test(type))
				return errorReply(422, "file_type_not_allowed");
			const bytes = Buffer.isBuffer(req.body) ? req.body.length : 0;
			if (bytes > 6291456) return errorReply(413, "body_too_large");
			const fileId = randomUUID();
			crm.state.files.set(fileId, { bytes, contentType: type });
			return { status: 201, body: { fileId } };
		},
		webListRequests(req, crm) {
			const ref = req.params.externalRef;
			if (!known(crm, ref)) return errorReply(404, "not_found");
			const body: CrmSchemas["WebCustomerRequestList"] = {
				items: (crm.state.requests.get(ref) ?? []).map(view),
				exchangeWindowDays: 7,
			};
			return { status: 200, body };
		},
		webCreateRequest(req, crm) {
			const ref = req.params.externalRef;
			if (!known(crm, ref)) return errorReply(404, "not_found");
			const b = req.body as CrmSchemas["WebCreateRequestBody"];
			const message = (b?.message ?? "").trim();
			if (message.length < 5 || message.length > 1000)
				return errorReply(400, "invalid_input");
			const list = crm.state.requests.get(ref) ?? [];
			const files = b.fileIds ?? [];
			if (files.length > 5) return errorReply(422, "too_many_files");
			for (const id of files) {
				const f = crm.state.files.get(id);
				if (!f || f.requestRef) return errorReply(422, "file_not_found");
				if (f.rejected) return errorReply(422, "file_rejected");
			}
			if (b.kind === "exchange" || b.kind === "return") {
				const order = crm.state.orderViews.get(ref);
				if (!order?.deliveredAt) return errorReply(422, "request_not_allowed");
				if (
					!order.exchangeUntil ||
					Date.parse(order.exchangeUntil) < Date.now()
				)
					return errorReply(422, "window_closed");
				for (const l of b.lines ?? []) {
					const line = order.lines.find((x) => x.variantId === l.variantId);
					if (!line || l.qty > line.exchangeableQty)
						return errorReply(422, "qty_exceeded");
				}
				if (
					(b.lines ?? []).some((l) =>
						["DEFECT", "WRONG_ITEM"].includes(l.reason),
					) &&
					!files.length
				)
					return errorReply(422, "photo_required");
			}
			if (
				b.kind === "cancel" &&
				list.some((r) => r.kind === "cancel" && r.status === "received")
			)
				return errorReply(422, "duplicate_open");
			if (
				list.filter((r) => Date.parse(r.createdAt) > Date.now() - 86_400_000)
					.length >= 5
			)
				return errorReply(429, "too_fast");
			const now = new Date().toISOString();
			const created = {
				ref: `YC-${String([...crm.state.requests.values()].flat().length + 1).padStart(4, "0")}`,
				kind: b.kind,
				reason: b.reason,
				message,
				status: "received" as const,
				lines: (b.lines ?? []).map((l) => ({
					variantId: l.variantId,
					qty: l.qty,
					reason: l.reason,
					...(l.wantVariantId ? { wantVariantId: l.wantVariantId } : {}),
					...(l.note ? { note: l.note } : {}),
				})),
				fileCount: files.length,
				messages: [],
				createdAt: now,
				updatedAt: now,
				fileIds: files,
			};
			for (const id of files) {
				const f = crm.state.files.get(id);
				if (f) f.requestRef = created.ref;
			}
			crm.state.requests.set(ref, [created, ...list]);
			return {
				status: 201,
				body: { ref: created.ref, status: created.status },
			};
		},
		webReplyRequest(req, crm) {
			const r = crm.state.requests
				.get(req.params.externalRef)
				?.find((x) => x.ref === req.params.ref);
			if (!r) return errorReply(404, "not_found");
			if (r.status !== "needs_info")
				return errorReply(422, "request_not_allowed");
			const body = String(
				(req.body as { message?: unknown })?.message ?? "",
			).trim();
			if (body.length < 5) return errorReply(400, "invalid_input");
			r.messages.push({
				id: randomUUID(),
				from: "customer",
				body,
				createdAt: new Date().toISOString(),
			});
			r.status = "in_review";
			r.updatedAt = new Date().toISOString();
			return { status: 200, body: { ref: r.ref, status: r.status } };
		},
		webCancelRequest(req, crm) {
			const r = crm.state.requests
				.get(req.params.externalRef)
				?.find((x) => x.ref === req.params.ref);
			if (!r) return errorReply(404, "not_found");
			if (r.status !== "received" && r.status !== "cancelled")
				return errorReply(422, "request_not_allowed");
			r.status = "cancelled";
			r.updatedAt = new Date().toISOString();
			return { status: 200, body: { ref: r.ref, status: r.status } };
		},
	};
}

/** As the CRM's customer.NormalizePhone: "+84…" for 0/84/+84 then 9–10 digits not starting with 0; else null. */
function crmPhone(raw: string): string | null {
	const m = /^(?:\+84|84|0)([1-9]\d{8,9})$/.exec(raw.replace(/[ \t.-]/g, ""));
	return m ? `+84${m[1]}` : null;
}

// Task 213: birthdays (Task 468) and website coupons (Task 197) as the CRM answers them.
function birthdayHandlers(): Record<string, FakeHandler> {
	return {
		webBirthdaySettings: (req, crm) =>
			withEtag(req, crm.state.birthdaySettings),
		webRegisterBirthday(req, crm) {
			const b = req.body as CrmSchemas["WebBirthdayRequest"];
			if (
				!/^(0|\+?84)\d{9}$/.test(String(b?.phone ?? "").replace(/[\s.-]/g, ""))
			)
				return errorReply(422, "invalid_phone");
			if (b.mail && !b.email) return errorReply(400, "invalid_input");
			const had = crm.state.birthdays.get(b.phone);
			if (had)
				return {
					status: 200,
					body: { created: false, day: had.day, month: had.month },
				};
			crm.state.birthdays.set(b.phone, {
				...b,
				stopToken: randomUUID().replace(/-/g, ""),
			});
			return {
				status: 200,
				body: { created: true, day: b.day, month: b.month },
			};
		},
		webBirthdayStop(req, crm) {
			const token = (req.body as { token?: string })?.token;
			const p = [...crm.state.birthdays.values()].find(
				(x) => x.stopToken === token,
			);
			// Task 491: an imported profile keeps the website's stop code (old links still work).
			const imported = [...crm.state.importedBirthdays.values()].find(
				(x) => x.stopToken === token,
			);
			if (imported) {
				imported.stoppedAt ??= new Date().toISOString();
				return { status: 200, body: { stoppedAt: imported.stoppedAt } };
			}
			if (!p) return errorReply(404, "not_found");
			p.stoppedAt ??= new Date().toISOString();
			return { status: 200, body: { stoppedAt: p.stoppedAt } };
		},
		webBirthdayOutbox(req, crm) {
			const limit = Number(req.query.limit ?? 100);
			const now = Date.now();
			const listed = (g: CrmSchemas["WebBirthdayOutboxItem"]) => {
				if (crm.state.given.has(g.code)) return false;
				const f = crm.state.giftFailures.get(g.code);
				return !f || (!!f.retryAt && Date.parse(f.retryAt) <= now);
			};
			// Keyset like the CRM: the cursor is the last code of the previous page (an unknown one → invalid_input).
			let from = 0;
			if (req.query.cursor !== undefined) {
				const at = crm.state.outbox.findIndex(
					(g) => `c:${g.code}` === req.query.cursor,
				);
				if (at < 0) return errorReply(400, "invalid_input");
				from = at + 1;
			}
			const rest = crm.state.outbox.slice(from).filter(listed);
			const items = rest.slice(0, limit);
			const body: CrmSchemas["WebBirthdayOutbox"] = {
				items,
				...(rest.length > limit
					? { nextCursor: `c:${items[items.length - 1].code}` }
					: {}),
			};
			return { status: 200, body };
		},
		webBirthdayGiftFailed(req, crm) {
			const code = req.params.code.toUpperCase();
			if (!crm.state.outbox.some((g) => g.code === code))
				return errorReply(404, "not_found");
			const given = crm.state.given.has(code);
			const f = crm.state.giftFailures.get(code) ?? { failures: 0 };
			if (!given && f.failures < 3) {
				f.failures++;
				f.retryAt =
					f.failures < 3
						? new Date(Date.now() + 6 * 3_600_000).toISOString()
						: undefined;
				crm.state.giftFailures.set(code, f);
			}
			const body: CrmSchemas["WebBirthdayGiftFailure"] = {
				code,
				failures: f.failures,
				given,
				...(!given && f.retryAt ? { retryAt: f.retryAt } : {}),
			};
			return { status: 200, body };
		},
		webImportBirthdays(req, crm) {
			const items = (req.body as CrmSchemas["WebBirthdayImportRequest"])?.items;
			if (!Array.isArray(items) || !items.length || items.length > 500)
				return errorReply(400, "invalid_input");
			const tokens = new Set(items.map((i) => i.stopToken));
			const phones = new Set(items.map((i) => i.phone));
			if (tokens.size !== items.length || phones.size !== items.length)
				return errorReply(400, "invalid_input");
			if (new Set(items.map((i) => crmPhone(i.phone))).size !== items.length)
				return errorReply(400, "invalid_input");
			for (const i of items) {
				if (!crmPhone(i.phone)) return errorReply(422, "invalid_phone");
				if (
					!/^[A-Za-z0-9_-]{16,100}$/.test(i.stopToken) ||
					(i.mail && !i.email) ||
					Number.isNaN(Date.parse(i.savedAt)) ||
					(i.stoppedAt !== undefined && Number.isNaN(Date.parse(i.stoppedAt)))
				)
					return errorReply(400, "invalid_input");
			}
			const report: CrmSchemas["WebBirthdayImportReport"] = {
				inserted: 0,
				skipped: 0,
				stopped: 0,
				conflicts: [],
				rejected: [],
			};
			items.forEach((item, i) => {
				const phone = crmPhone(item.phone);
				const had = [...crm.state.importedBirthdays.values()].find(
					(x) => crmPhone(x.phone) === phone,
				);
				// A profile registered through webRegisterBirthday (CRM stop code) wins: conflict, stop still applies.
				const registered = [...crm.state.birthdays.values()].find(
					(x) => crmPhone(x.phone) === phone,
				);
				// As CRM Task 510: the stop code already on another customer's profile (imported or registered).
				const owner =
					[...crm.state.importedBirthdays.values()].find(
						(x) => x.stopToken === item.stopToken,
					) ??
					[...crm.state.birthdays.values()].find(
						(x) => x.stopToken === item.stopToken,
					);
				if (registered) {
					report.conflicts.push(i);
					if (item.stoppedAt && !registered.stoppedAt) {
						registered.stoppedAt = item.stoppedAt;
						report.stopped++;
					}
				} else if (!had && !owner) {
					crm.state.importedBirthdays.set(item.phone, item);
					report.inserted++;
					if (item.stoppedAt) report.stopped++;
				} else if (!had) {
					// No profile for this phone and the code is someone else's: nothing written, no customer.
					report.rejected.push({ index: i, reason: "stop_token_taken" });
				} else if (had.stopToken === item.stopToken) report.skipped++;
				else {
					report.conflicts.push(i);
					if (item.stoppedAt && !had.stoppedAt) {
						had.stoppedAt = item.stoppedAt;
						report.stopped++;
					}
				}
			});
			return { status: 200, body: report };
		},
		webMarkCouponGiven(req, crm) {
			const code = req.params.code.toUpperCase();
			const known =
				crm.state.outbox.some((g) => g.code === code) ||
				crm.state.imported.has(code);
			if (!known) return errorReply(404, "not_found");
			if (!crm.state.given.has(code))
				crm.state.given.set(code, new Date().toISOString());
			return {
				status: 200,
				body: { code, givenAt: crm.state.given.get(code) as string },
			};
		},
		webImportCoupons(req, crm) {
			const items = (req.body as CrmSchemas["WebCouponImportRequest"])?.items;
			if (!Array.isArray(items) || !items.length || items.length > 500)
				return errorReply(400, "invalid_input");
			const codes = new Set(items.map((i) => i.code.toUpperCase()));
			if (codes.size !== items.length) return errorReply(400, "invalid_input");
			if (
				items.some((i) => i.boundPhone !== undefined && !crmPhone(i.boundPhone))
			)
				return errorReply(422, "invalid_phone");
			const report: CrmSchemas["WebCouponImportReport"] = {
				inserted: 0,
				skipped: 0,
				conflicts: [],
			};
			const terms = (i: CrmSchemas["WebCouponImportItem"]) =>
				JSON.stringify([
					i.discountKind,
					i.value,
					i.minSubtotal ?? 0,
					i.validFrom,
					i.validTo,
					// Task 491: the phone a code is bound to is part of its terms (compared normalised, as the CRM).
					i.boundPhone ? crmPhone(i.boundPhone) : null,
				]);
			for (const item of items) {
				const code = item.code.toUpperCase();
				const had = crm.state.imported.get(code);
				if (!had) {
					crm.state.imported.set(code, item);
					report.inserted++;
				} else if (terms(had) === terms(item)) report.skipped++;
				else report.conflicts.push(code);
			}
			return { status: 200, body: report };
		},
	};
}

async function readBody(req: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	for await (const c of req) chunks.push(c as Buffer);
	// Task 213: a photo upload stays bytes.
	if (/^image\//.test(req.headers["content-type"] ?? ""))
		return Buffer.concat(chunks);
	const text = Buffer.concat(chunks).toString("utf8");
	if (!text) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

export async function startFakeCrm(
	options: { serviceKey?: string; port?: number } = {},
): Promise<FakeCrm> {
	const serviceKey = options.serviceKey ?? TEST_SERVICE_KEY;
	const routes = contractRoutes();
	const scripts = new Map<string, FakeStep[]>();
	const handlers = new Map<string, FakeHandler>(Object.entries(defaults));
	// `${operation} ${key}` -> stored answer and the body it answered (ADR-41: same key, other body → refused).
	const stored = new Map<string, { reply: FakeReply; body: string }>();
	const sockets = new Set<Socket>();
	const timers = new Set<NodeJS.Timeout>();
	let isDown = false;

	const crm: FakeCrm = {
		url: "",
		serviceKey,
		requests: [],
		state: {
			products: [],
			changedProductIds: [],
			taxonomy: { categories: [], attributes: [], tags: [] },
			sold: [],
			locations: { provinces: [] },
			lowStock: new Set(),
			lowStockQuantity: new Map(),
			orders: new Map(),
			priceOrders: false,
			campaigns: new Map(),
			webCampaigns: [],
			webBanners: [],
			webLooks: [],
			coupons: new Map(),
			orderChanges: [],
			orderViews: new Map(),
			payments: new Map(),
			paymentLinks: new Map(),
			cancelOutcomes: new Map(),
			shipping: { carriers: [], fallbackFee: null, estimates: [] },
			files: new Map(),
			requests: new Map(),
			birthdays: new Map(),
			outbox: [],
			given: new Map(),
			imported: new Map(),
			giftFailures: new Map(),
			importedBirthdays: new Map(),
			webOrdersPaused: false,
			webSite: { household: false },
			feedback: [],
			birthdaySettings: {
				enabled: false,
				amount: 50000,
				minOrder: 0,
				daysBefore: 7,
				validDays: 14,
				minLeadDays: 30,
			},
			flash: { sales: [], holds: new Map() },
			affiliate: {
				config: {
					enabled: true,
					mode: "live",
					model: "last_click",
					windowDays: 30,
					cookieName: "elz_ref",
				},
				codes: new Set(),
				clicks: [],
				terms: null,
				accounts: new Map(),
				links: new Map(),
				orders: [],
				payouts: [],
				phones: new Set(),
				closed: false,
			},
		},
		script(operation, ...steps) {
			scripts.set(operation, [...(scripts.get(operation) ?? []), ...steps]);
		},
		handle(operation, handler) {
			handlers.set(operation, handler);
		},
		down() {
			isDown = true;
			for (const s of sockets) s.destroy();
		},
		up() {
			isDown = false;
		},
		close: () =>
			new Promise<void>((resolve) => {
				for (const t of timers) clearTimeout(t);
				for (const s of sockets) s.destroy();
				server.close(() => resolve());
			}),
	};

	const send = (res: ServerResponse, reply: FakeReply, replayed = false) => {
		const headers: Record<string, string> = { ...reply.headers };
		if (replayed) headers["Idempotent-Replayed"] = "true";
		if (reply.body !== undefined && reply.status !== 304) {
			headers["Content-Type"] = "application/json";
			res.writeHead(reply.status, headers).end(JSON.stringify(reply.body));
		} else res.writeHead(reply.status, headers).end();
	};

	const storable = (r: FakeReply) =>
		r.status < 500 &&
		r.status !== 429 &&
		(r.body as { error?: string } | undefined)?.error !== "request_in_progress";

	async function handle(req: IncomingMessage, res: ServerResponse) {
		if (isDown) {
			req.socket.destroy();
			return;
		}
		const url = new URL(req.url ?? "/", "http://fake-crm");
		if (req.headers.authorization !== `Bearer ${serviceKey}`) {
			send(res, errorReply(401, "unauthenticated"));
			return;
		}
		const route = routes.find(
			(r) => r.method === req.method && r.pattern.test(url.pathname),
		);
		if (!route) {
			send(res, errorReply(404, "not_found"));
			return;
		}
		const match = route.pattern.exec(url.pathname)!;
		const fake: FakeRequest = {
			operation: route.operation,
			method: req.method ?? "GET",
			path: url.pathname,
			params: Object.fromEntries(
				route.names.map((n, i) => [n, decodeURIComponent(match[i + 1])]),
			),
			query: Object.fromEntries(url.searchParams),
			headers: Object.fromEntries(
				Object.entries(req.headers).map(([k, v]) => [
					k,
					Array.isArray(v) ? v.join(",") : v,
				]),
			),
			body: await readBody(req),
		};
		crm.requests.push(fake);
		const step = scripts.get(route.operation)?.shift() ?? { kind: "ok" };
		const key = fake.headers["idempotency-key"];
		if (route.needsKey && !key) {
			send(res, errorReply(400, "idempotency_key_required"));
			return;
		}
		const storeKey = key ? `${route.operation} ${key}` : undefined;
		const bodyText = JSON.stringify(fake.body ?? null);
		const previous = storeKey ? stored.get(storeKey) : undefined;
		if (previous && previous.body !== bodyText) {
			send(res, errorReply(422, "idempotency_key_reused"));
			return;
		}
		const keep = (reply: FakeReply) => {
			if (storeKey && storable(reply))
				stored.set(storeKey, { reply, body: bodyText });
			return reply;
		};

		const run = async (): Promise<FakeReply> => {
			if (previous) return previous.reply;
			const handler = handlers.get(route.operation);
			return keep(
				handler
					? await handler(fake, crm)
					: errorReply(501, "not_implemented_in_fake"),
			);
		};
		const respond = async () => send(res, await run(), !!previous);

		switch (step.kind) {
			case "ok":
				return respond();
			case "reply":
				return send(res, step.reply);
			case "error":
				return send(
					res,
					errorReply(step.status, step.error, step.extra, step.retryAfter),
				);
			case "quote_changed": {
				// QĐ15: only a direct (sync) order is refused; a queued one is created at the CRM price, priceReview.
				if (
					(fake.body as { submittedVia?: string })?.submittedVia === "queued"
				) {
					const reply = await run();
					const body = reply.body as { priceReview?: boolean } | undefined;
					if (body && reply.status === 201) {
						body.priceReview = true;
						const ref = (fake.body as { externalRef?: string }).externalRef;
						const order = ref ? crm.state.orders.get(ref) : undefined;
						if (order) order.priceReview = true;
					}
					return send(res, reply, !!previous);
				}
				if (previous) return send(res, previous.reply, true);
				return send(
					res,
					keep(errorReply(422, "quote_changed", { quote: step.quote ?? {} })),
				);
			}
			case "out_of_stock": {
				if (previous) return send(res, previous.reply, true);
				return send(
					res,
					keep(
						errorReply(409, "out_of_stock", {
							variantId: step.variantId,
							available: step.available ?? 0,
						}),
					),
				);
			}
			case "hang":
				if (step.ms !== undefined) {
					const t = setTimeout(() => {
						timers.delete(t);
						if (!res.destroyed) void respond();
					}, step.ms);
					timers.add(t);
				}
				return;
			case "lose-answer":
				await run();
				req.socket.destroy();
				return;
			case "drop":
				req.socket.destroy();
				return;
			case "stall-body":
				res.writeHead(200, { "Content-Type": "application/json" });
				res.write('{"items":[');
				return;
		}
	}

	const server = createServer((req, res) => {
		handle(req, res).catch(() => {
			if (!res.headersSent) send(res, errorReply(500, "internal"));
		});
	});
	server.on("connection", (s) => {
		sockets.add(s);
		s.on("close", () => sockets.delete(s));
		if (isDown) s.destroy();
	});
	await new Promise<void>((resolve) =>
		server.listen(options.port ?? 0, "127.0.0.1", resolve),
	);
	crm.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return crm;
}
