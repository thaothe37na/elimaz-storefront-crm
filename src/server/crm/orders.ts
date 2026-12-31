// Orders through the CRM (Task 212, M5-29). What the commerce service needs to send a website order to the CRM and
// read it back, kept apart from service.ts so every money and order decision here has its own test:
//   quote      webQuote with the website's copy price as quotedUnitPrice; the CRM's numbers are what the shopper sees
//              and confirms. No answer from the CRM → the service prices from the local copy and sends the order
//              "queued" (QĐ15).
//   create     webCreateOrder, Idempotency-Key = appOrderId (contract: Idempotency-Key = externalRef). One order per
//              externalRef on the CRM side. Outcome classified once, here: created, refused for good, not taken
//              (nothing stored on the CRM: same order may be tried again), or later (send again from the queue).
//   queue      resend every 30 s doubling to 10 minutes, same appOrderId; alert after 10 minutes; give up after a day.
//   status     webOrderChanges feed → projection in crm.sqlite; webGetOrder for the order page (30 s memory).
//   cancel     webCancelOrder (cancelled at once, or a cancel request for staff).
// Nothing here logs or returns a phone, a name, an address or the service key; log lines carry codes only.
import type { PublicOrderStatus } from "../commerce/service";
import { resendWhileBusy } from "./busy";
import type { CrmClient, CrmResult, CrmSchemas } from "./client";
import type { CrmStore } from "./store";

export type CrmQuoteLineInput = CrmSchemas["WebQuoteLineInput"];
/** paymentMethod is sent only for a bank transfer (absent = cod, the CRM's default). */
export type CrmOrderRequest = Omit<
	CrmSchemas["WebOrderRequest"],
	"paymentMethod"
> & { paymentMethod?: "bank_qr" };
export type CrmOrderCreated = CrmSchemas["WebOrderCreated"];

/** What one CRM quote was asked for: the order must send exactly this again so the fingerprint matches. */
export type CrmQuoteBasis = {
	lines: CrmQuoteLineInput[];
	couponCode?: string;
	shippingFee: number;
	/** Task 490: the shopper's shipping pick; the CRM's fingerprint covers it, so the order sends it again. */
	shippingChoice?: CrmSchemas["WebShippingChoice"];
};

export type QuoteAnswer =
	| { kind: "ok"; quote: CrmSchemas["WebQuote"] }
	/** The CRM did not answer (down, busy, timeout): price from the local copy, send the order queued. */
	| { kind: "unanswered"; cause: string }
	/** 429 coupon_attempts_exceeded: too many wrong codes from this phone or IP (Task 482). */
	| { kind: "rate_limited"; retryAfterMs: number }
	/** Any other refusal (total_overflow, bad input): no quote. */
	| { kind: "refused"; error: string };

export async function requestQuote(
	client: CrmClient,
	basis: CrmQuoteBasis,
	who: { customerPhone?: string; clientIp?: string },
): Promise<QuoteAnswer> {
	const body: CrmSchemas["WebQuoteRequest"] = {
		lines: basis.lines,
		shippingFee: basis.shippingFee,
		...(basis.couponCode ? { couponCode: basis.couponCode } : {}),
		...(basis.couponCode && who.customerPhone
			? { customerPhone: who.customerPhone }
			: {}),
		...(who.clientIp ? { clientIp: who.clientIp } : {}),
		...(basis.shippingChoice ? { shippingChoice: basis.shippingChoice } : {}),
	};
	const r = await client.post<CrmSchemas["WebQuote"]>(
		"/api/v1/web/quote",
		body,
	);
	if (r.ok) {
		if (!r.data) return { kind: "unanswered", cause: "empty" };
		return { kind: "ok", quote: r.data };
	}
	if (r.kind === "unreachable") return { kind: "unanswered", cause: r.cause };
	if (r.error === "coupon_attempts_exceeded")
		return {
			kind: "rate_limited",
			retryAfterMs: r.kind === "retry" ? r.retryAfterMs : 0,
		};
	if (r.kind === "retry") return { kind: "unanswered", cause: r.error };
	return { kind: "refused", error: r.error };
}

export class CrmQuoteMismatch extends Error {
	constructor(public reason: string) {
		super(`CRM quote does not add up: ${reason}`);
	}
}

/** A CRM quote as the website's quote lines (same shape the engine gives), after checking that it adds up. */
export type MappedQuote = {
	lines: {
		variantId: string;
		quantity: number;
		/** Price after the CRM campaign. */
		unitPrice: number;
		lineTotal: number;
		/** CRM list price, only when a campaign lowered it. */
		listPrice?: number;
		/** Coupon share of the line. */
		discount?: number;
	}[];
	/** After campaign and coupon (what the engine calls merchandiseTotal). */
	merchandiseTotal: number;
	/** After campaign, before coupon. */
	merchandiseBeforeDiscounts: number;
	couponDiscount: number;
	shippingFee: number;
	grandTotal: number;
	/** First line the CRM cannot sell, if any. */
	problem?: { variantId: string; problem: "unavailable" | "out_of_stock" };
};

const safe = (n: unknown): n is number =>
	typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/**
 * CRM quote → website lines. `websiteId` turns a CRM variant uuid into the website's variant id; `asked` is what was
 * sent (same order). Every amount is checked (integers, per-unit campaign discount, line and order sums, fee as sent):
 * a quote that does not add up is never shown or used for an order.
 */
export function mapCrmQuote(
	quote: CrmSchemas["WebQuote"],
	asked: CrmQuoteBasis,
	websiteId: (crmVariantId: string) => string,
): MappedQuote {
	const fail = (reason: string): never => {
		throw new CrmQuoteMismatch(reason);
	};
	if (quote.lines.length !== asked.lines.length) fail("line count");
	for (const n of [
		quote.merchandise,
		quote.campaignDiscount,
		quote.couponDiscount,
		quote.shippingFee,
		quote.grandTotal,
	])
		if (!safe(n)) fail("amount");
	if (quote.shippingFee !== asked.shippingFee) fail("shipping fee");
	let problem: MappedQuote["problem"];
	let merchandise = 0,
		campaign = 0,
		coupon = 0,
		net = 0;
	const lines = quote.lines.map((l, i) => {
		const want = asked.lines[i];
		if (l.variantId !== want.variantId || l.qty !== want.qty) fail("line");
		for (const n of [l.unitPrice, l.campaignDiscount, l.couponDiscount, l.net])
			if (!safe(n)) fail("line amount");
		if (
			!problem &&
			(l.problem === "unavailable" || l.problem === "out_of_stock")
		)
			problem = { variantId: websiteId(l.variantId), problem: l.problem };
		if (l.problem === "unavailable") {
			// Not counted in the totals (contract): nothing to map.
			return null;
		}
		if (l.campaignDiscount % l.qty !== 0) fail("campaign per unit");
		const perUnit = l.campaignDiscount / l.qty;
		const sale = l.unitPrice - perUnit;
		if (sale < 0) fail("campaign above price");
		if (l.net !== l.unitPrice * l.qty - l.campaignDiscount - l.couponDiscount)
			fail("line net");
		merchandise += l.unitPrice * l.qty;
		campaign += l.campaignDiscount;
		coupon += l.couponDiscount;
		net += l.net;
		return {
			variantId: websiteId(l.variantId),
			quantity: l.qty,
			unitPrice: sale,
			lineTotal: sale * l.qty,
			...(perUnit > 0 ? { listPrice: l.unitPrice } : {}),
			...(l.couponDiscount > 0 ? { discount: l.couponDiscount } : {}),
		};
	});
	if (problem) return { ...emptyTotals(quote), lines: [], problem };
	if (merchandise !== quote.merchandise) fail("merchandise");
	if (campaign !== quote.campaignDiscount) fail("campaign total");
	if (coupon !== quote.couponDiscount) fail("coupon total");
	const merchandiseTotal =
		quote.merchandise - quote.campaignDiscount - quote.couponDiscount;
	if (merchandiseTotal < 0 || net !== merchandiseTotal) fail("net total");
	if (quote.grandTotal !== merchandiseTotal + quote.shippingFee)
		fail("grand total");
	return {
		lines: lines.filter((l) => l !== null),
		merchandiseTotal,
		merchandiseBeforeDiscounts: quote.merchandise - quote.campaignDiscount,
		couponDiscount: quote.couponDiscount,
		shippingFee: quote.shippingFee,
		grandTotal: quote.grandTotal,
	};
}
const emptyTotals = (q: CrmSchemas["WebQuote"]) => ({
	merchandiseTotal: 0,
	merchandiseBeforeDiscounts: 0,
	couponDiscount: 0,
	shippingFee: q.shippingFee,
	grandTotal: 0,
});

/** CRM coupon refusal → the website's coupon error words (src/features/commerce/coupon-messages.ts). */
export function couponErrorOf(
	reason: CrmSchemas["WebQuoteCoupon"]["reason"],
): string {
	switch (reason) {
		case "expired":
			return "EXPIRED";
		case "not_started":
			return "NOT_STARTED";
		case "exhausted":
		case "customer_limit":
			return "USED_UP";
		case "min_subtotal":
			return "MIN_ORDER";
		case "bound_other":
			return "OTHER_PHONE";
		case "disabled":
			return "INACTIVE";
		case "zero_discount":
			return "NO_DISCOUNT";
		default:
			// not_found, channel, seller, unknown: "Mã ưu đãi không đúng hoặc không còn áp dụng."
			return "NOT_FOUND";
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Create

export type CreateOutcome =
	| { kind: "created"; created: CrmOrderCreated; replayed: boolean }
	/** The CRM decided: no order under this externalRef, now or later (a new try needs a new appOrderId). */
	| {
			kind: "refused";
			error:
				| "quote_changed"
				| "out_of_stock"
				| "item_unavailable"
				| "coupon_invalid"
				| "shipping_carrier_unavailable"
				| "shipping_fee_mismatch"
				| string;
			/** Why the code was refused (coupon_invalid only), as in webQuote. */
			reason?: CrmSchemas["WebQuoteCoupon"]["reason"];
	  }
	/** Refused without storing anything (paused intake, too many orders from one phone, too many wrong codes). */
	| {
			kind: "not_taken";
			error:
				| "web_orders_paused"
				| "too_fast"
				| "coupon_attempts_exceeded"
				// 409: the shop switched bank transfers off; the same order may be sent again as cod.
				| "payment_method_unavailable";
			retryAfterMs: number;
	  }
	/** No decision yet (busy, same key still running, no answer): send again later, same externalRef. */
	| { kind: "later"; cause: string; retryAfterMs: number };

/** The CRM's business refusals of an order (Task 194 and the validation behind it): no order under this externalRef,
 * ever. Any other 4xx (key rotated or wrong, route missing, idempotency_key_reused, bad_request) says nothing about
 * the order — it may exist from an earlier send — so it is "later" and staff hear of it if it lasts. */
export const FINAL_REFUSALS = new Set([
	"quote_changed",
	"out_of_stock",
	"item_unavailable",
	"coupon_invalid",
	"mixed_sellers",
	"invalid_phone",
	"total_overflow",
	"address_incomplete",
	"unknown_admin_unit",
	"ward_not_in_province",
	// Task 490: stored under the key like quote_changed (sync only; a queued order is created with priceReview).
	"shipping_carrier_unavailable",
	"shipping_fee_mismatch",
]);
const NOT_TAKEN = new Set([
	"web_orders_paused",
	"too_fast",
	"coupon_attempts_exceeded",
	"payment_method_unavailable",
]);

export function classifyCreate(r: CrmResult<CrmOrderCreated>): CreateOutcome {
	if (r.ok) {
		const c = r.data;
		if (
			c &&
			typeof c.orderId === "string" &&
			typeof c.code === "string" &&
			safe(c.grandTotal)
		)
			return { kind: "created", created: c, replayed: r.replayed };
		return { kind: "later", cause: "bad_response", retryAfterMs: 0 };
	}
	if (r.kind === "unreachable")
		return { kind: "later", cause: r.cause, retryAfterMs: 0 };
	if (NOT_TAKEN.has(r.error))
		return {
			kind: "not_taken",
			error: r.error as "web_orders_paused" | "too_fast",
			retryAfterMs: r.kind === "retry" ? r.retryAfterMs : 0,
		};
	if (r.kind === "retry")
		return { kind: "later", cause: r.error, retryAfterMs: r.retryAfterMs };
	if (FINAL_REFUSALS.has(r.error)) {
		const reason = (r.body as { reason?: unknown } | undefined)?.reason;
		return {
			kind: "refused",
			error: r.error,
			...(r.error === "coupon_invalid" && typeof reason === "string"
				? { reason: reason as CrmSchemas["WebQuoteCoupon"]["reason"] }
				: {}),
		};
	}
	return {
		kind: "later",
		cause: `final:${r.status}:${r.error}`,
		retryAfterMs: 0,
	};
}

/** Idempotency-Key of an order: the appOrderId itself for the direct send; the queue's resends use their own key
 * (the body differs: submittedVia queued, and the CRM refuses a key reused with another body). Both name the same
 * externalRef, and the CRM keeps one order per externalRef, so the two keys can never make two orders. */
export const orderKey = (appOrderId: string, via: "sync" | "queued") =>
	via === "sync" ? appOrderId : `${appOrderId}-q`;

export async function createOrder(
	client: CrmClient,
	request: CrmOrderRequest,
	attempt = 1,
): Promise<CreateOutcome> {
	const r = await client.post<CrmOrderCreated>("/api/v1/web/orders", request, {
		idempotencyKey: orderKey(request.externalRef, request.submittedVia),
		attempt,
	});
	return classifyCreate(r);
}

// ---------------------------------------------------------------------------------------------------------------
// Queue

export const QUEUE_FIRST_MS = 30_000;
export const QUEUE_MAX_MS = 600_000;
/** An order not in the CRM after this long is told to staff once (the queue keeps trying). */
export const QUEUE_ALERT_MS = 600_000;
/** After a day the queue stops and staff are told: a price or stock decision a day late is not the shopper's. */
export const QUEUE_GIVE_UP_MS = 86_400_000;

/** Wait before resend number `attempts + 1`: 30 s, 60 s, 120 s … capped at 10 minutes; never shorter than the CRM's
 * Retry-After (also capped, so one bad header cannot park an order for hours). */
export function nextDelay(attempts: number, retryAfterMs = 0) {
	const backoff = Math.min(
		QUEUE_FIRST_MS * 2 ** Math.max(0, attempts - 1),
		QUEUE_MAX_MS,
	);
	return Math.max(backoff, Math.min(retryAfterMs, QUEUE_MAX_MS));
}

// ---------------------------------------------------------------------------------------------------------------
// Status

/** CRM order label (OrderLabel) → the website's public order status. Internal labels read as "awaiting
 * confirmation" (as webGetOrder does); unknown labels go to review, never guessed. */
export function publicStatusOf(label: string | undefined): PublicOrderStatus {
	switch (label) {
		case "draft":
		case "new":
		case "awaiting_discount_approval":
		case "awaiting_customer":
		case "out_of_stock":
			return "AwaitingConfirmation";
		case "awaiting_payment":
			return "AwaitingPayment";
		case "confirmed":
		case "packing":
		case "packed":
			return "Preparing";
		case "sending":
		case "awaiting_pickup":
			return "AwaitingPickup";
		case "shipping":
			return "InTransit";
		case "delivery_failed":
			return "DeliveryIssue";
		case "returning":
			return "ReturnInProgress";
		case "returned":
			return "ReturnReview";
		case "cancelled":
			return "Cancelled";
		case "deleted":
			// The shop deleted the order: its own status, neither cancelled nor under review (owner 24/12/2026).
			return "Deleted";
		case "delivered":
			return "Delivered";
		default:
			// cancel_requested and anything new: "Đơn đang được đối chiếu".
			return "ProcessingReview";
	}
}

export type CrmOrderProjection = {
	externalRef: string;
	status: string;
	displayStatus: string;
	shipmentStatus?: string;
	deliveredAt?: string;
	changedAt: string;
	carrierName?: string;
	trackingCode?: string;
};

const FEED_STATE = {
	since: "orders.since",
	afterId: "orders.afterId",
	at: "orders.syncedAt",
} as const;
export const ORDER_FEED_FIRST_DAYS = 60;
const ORDER_FEED_PAGES = 20;

/**
 * One round of the order status feed: pages of webOrderChanges from the stored mark, written over by externalRef.
 * Returns the number of orders written, or null when the CRM did not answer (the projection stays as it was).
 */
export async function syncOrderChanges(
	client: CrmClient,
	store: CrmStore,
	now = Date.now(),
): Promise<number | null> {
	let since =
		store.getState(FEED_STATE.since) ??
		new Date(now - ORDER_FEED_FIRST_DAYS * 86_400_000).toISOString();
	let afterId = store.getState(FEED_STATE.afterId) ?? undefined;
	let written = 0;
	for (let page = 0; page < ORDER_FEED_PAGES; page++) {
		const r = await client.get<CrmSchemas["WebOrderChanges"]>(
			"/api/v1/web/orders/changes",
			{
				since,
				limit: "100",
				...(afterId ? { afterId } : {}),
			},
		);
		if (!r.ok || !r.data) return page === 0 ? null : written;
		// Dates normalised to UTC milliseconds: stored rows compare as text (a later change wins).
		const iso = (s?: string) => {
			const t = s ? Date.parse(s) : NaN;
			return Number.isNaN(t) ? undefined : new Date(t).toISOString();
		};
		const rows: CrmOrderProjection[] = r.data.items.flatMap((c) => {
			const changedAt = iso(c.changedAt);
			if (!changedAt || !c.externalRef) return [];
			const deliveredAt = iso(c.deliveredAt);
			return [
				{
					externalRef: c.externalRef,
					status: c.status,
					displayStatus: c.displayStatus,
					...(c.shipmentStatus ? { shipmentStatus: c.shipmentStatus } : {}),
					...(deliveredAt ? { deliveredAt } : {}),
					changedAt,
				},
			];
		});
		const done = !r.data.hasMore;
		// Caught up: next round re-reads the last 30 s after the last change (orders written late); rows may repeat,
		// written over. An empty page keeps the mark where it was (the CRM hands the same mark back).
		const nextSince = !done
			? r.data.nextSince
			: rows.length
				? new Date(Date.parse(r.data.nextSince) - 30_000).toISOString()
				: since;
		const nextAfter = done ? null : (r.data.nextAfterId ?? null);
		if (Number.isNaN(Date.parse(nextSince))) return written;
		store.putOrders(rows, {
			[FEED_STATE.since]: nextSince,
			[FEED_STATE.afterId]: nextAfter ?? "",
			[FEED_STATE.at]: new Date(now).toISOString(),
		});
		written += rows.length;
		if (done) break;
		since = nextSince;
		afterId = nextAfter ?? undefined;
	}
	return written;
}

const viewCache = new Map<
	string,
	{ at: number; view: CrmSchemas["WebOrderView"] | null }
>();
export const ORDER_VIEW_TTL_MS = 30_000;
/** Forget cached order views (tests; after a cancel). */
export function forgetOrderViews(externalRef?: string) {
	if (externalRef) viewCache.delete(externalRef);
	else viewCache.clear();
}

/** The order as the CRM shows it to the shopper (no address, phone, name), remembered 30 s; null = unknown or no
 * answer (the page then shows the feed projection or the website's own copy). */
export async function orderView(
	client: CrmClient,
	externalRef: string,
	now = Date.now(),
): Promise<CrmSchemas["WebOrderView"] | null> {
	const hit = viewCache.get(externalRef);
	if (hit && now - hit.at < ORDER_VIEW_TTL_MS) return hit.view;
	const r = await client.get<CrmSchemas["WebOrderView"]>(
		`/api/v1/web/orders/${encodeURIComponent(externalRef)}`,
	);
	if (!r.ok) {
		// 404: not (yet) a CRM order; remembered like an answer. No answer: not remembered, ask again next time.
		if (r.kind === "final" && r.status === 404)
			viewCache.set(externalRef, { at: now, view: null });
		return null;
	}
	const view = r.data ?? null;
	viewCache.set(externalRef, { at: now, view });
	if (viewCache.size > 5000) viewCache.clear();
	return view;
}

/** The money and lines of a website order, in the website's shape. */
type OrderMoney = {
	lines: MappedLine[];
	merchandiseTotal: number;
	shippingFee:
		| { state: "PENDING_CONFIRMATION" }
		| { state: "QUOTED"; amount: number };
	payableTotal: number | null;
};
type MappedLine = {
	variantId: string;
	quantity: number;
	unitPrice: number;
	lineTotal: number;
	listPrice?: number;
	discount?: number;
};
/**
 * The lines and money of an order as the CRM has them now: staff may have edited it, or the CRM priced a queued order
 * itself (29/12/2026). Null when nothing differs from the website's copy, or the view has nothing usable (a deleted
 * order comes without lines and with zero amounts: the copy stays). A line equal to the copy keeps the copy's split
 * (sale price, voucher share), which the CRM's view does not give; another line shows what is paid for it.
 */
export function moneyFromView<L extends MappedLine>(
	order: Omit<OrderMoney, "lines"> & { lines: L[] },
	view: CrmSchemas["WebOrderView"],
	websiteId: (crmVariantId: string) => string,
): (Omit<OrderMoney, "lines"> & { lines: (L | MappedLine)[] }) | null {
	if (view.displayStatus === "deleted" || !view.lines?.length) return null;
	const amounts = [
		view.merchandise,
		view.discount,
		view.shippingFee,
		view.grandTotal,
		view.merchandise - view.discount,
	];
	if (
		!amounts.every(safe) ||
		!view.lines.every(
			(l) => safe(l.unitPrice) && safe(l.net) && safe(l.qty) && l.qty > 0,
		)
	) {
		console.error("[crm] order view", "bad_amounts");
		return null;
	}
	// One website line per variant (the CRM may keep a variant on two lines).
	const merged = new Map<string, { qty: number; gross: number; net: number }>();
	for (const l of view.lines) {
		const id = websiteId(l.variantId);
		const had = merged.get(id) ?? { qty: 0, gross: 0, net: 0 };
		merged.set(id, {
			qty: had.qty + l.qty,
			gross: had.gross + l.unitPrice * l.qty,
			net: had.net + l.net,
		});
	}
	const lines = [...merged].map(([variantId, l]) => {
		const copy = order.lines.find((x) => x.variantId === variantId);
		if (
			copy &&
			copy.quantity === l.qty &&
			// A flash line comes with the sale price as its unit price, any other line with the regular price.
			[copy.listPrice ?? copy.unitPrice, copy.unitPrice].some(
				(price) => price * copy.quantity === l.gross,
			) &&
			copy.lineTotal - (copy.discount ?? 0) === l.net
		)
			return copy;
		const list = Math.round(l.gross / l.qty);
		const unitPrice = Math.round(l.net / l.qty);
		return {
			variantId,
			quantity: l.qty,
			unitPrice,
			lineTotal: l.net,
			...(list > unitPrice ? { listPrice: list } : {}),
		};
	});
	const merchandiseTotal = view.merchandise - view.discount;
	const same =
		lines.length === order.lines.length &&
		lines.every((l) => order.lines.includes(l as L)) &&
		order.merchandiseTotal === merchandiseTotal &&
		order.shippingFee.state === "QUOTED" &&
		order.shippingFee.amount === view.shippingFee &&
		order.payableTotal === view.grandTotal;
	return same
		? null
		: {
				lines,
				merchandiseTotal,
				shippingFee: { state: "QUOTED", amount: view.shippingFee },
				payableTotal: view.grandTotal,
			};
}

export type CancelOutcome =
	| { kind: "done"; cancelled: true }
	| { kind: "done"; cancelled: false; requestRef: string }
	| { kind: "refused"; error: string; status: number }
	| { kind: "later" };

export async function cancelOrder(
	client: CrmClient,
	externalRef: string,
	idempotencyKey: string,
	note?: string,
): Promise<CancelOutcome> {
	const r = await resendWhileBusy(() =>
		client.post<CrmSchemas["WebCancelOutcome"]>(
			`/api/v1/web/orders/${encodeURIComponent(externalRef)}/cancel`,
			note ? { note } : {},
			{ idempotencyKey },
		),
	);
	forgetOrderViews(externalRef);
	if (r.ok) {
		if (r.data?.cancelled === true) return { kind: "done", cancelled: true };
		if (r.data?.cancelled === false && typeof r.data.requestRef === "string")
			return {
				kind: "done",
				cancelled: false,
				requestRef: r.data.requestRef,
			};
		return { kind: "later" };
	}
	if (r.kind === "final")
		return { kind: "refused", error: r.error, status: r.status };
	return { kind: "later" };
}
