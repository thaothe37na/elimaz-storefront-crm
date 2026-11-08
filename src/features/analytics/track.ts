"use client";
import { useEffect, useRef } from "react";

/**
 * Shop analytics (GA4 e-commerce events, Microsoft Clarity, Meta Pixel for Facebook/Instagram ads). Nothing loads or
 * leaves the browser until the shopper
 * chooses "Chấp nhận tất cả" in the cookie bar (Nghị định 13/2023), and no event ever carries a name, phone, address or email: only
 * product codes, prices, quantities and the order code.
 */
export const CONSENT_KEY = "elimaz-consent-v1";
export type Consent = "granted" | "denied";
export type AnalyticsItem = {
	item_id: string;
	item_name: string;
	price: number;
	quantity: number;
	item_variant?: string;
	item_category?: string;
};
type Gtag = (...args: unknown[]) => void;
type Fbq = ((...args: unknown[]) => void) & {
	queue?: unknown[];
	loaded?: boolean;
	version?: string;
	push?: Fbq;
	callMethod?: (...args: unknown[]) => void;
};
declare global {
	interface Window {
		dataLayer?: unknown[];
		gtag?: Gtag;
		clarity?: (...args: unknown[]) => void;
		fbq?: Fbq;
		_fbq?: Fbq;
	}
}

/** ANALYTICS_CONSENT=off on the server: the tools run without asking (see layout). */
export function consentAsked() {
	return document.documentElement.dataset.consent !== "off";
}
export function readConsent(): Consent | null {
	try {
		const v = localStorage.getItem(CONSENT_KEY);
		return v === "granted" || v === "denied" ? v : null;
	} catch {
		return null;
	}
}
export function saveConsent(value: Consent) {
	try {
		localStorage.setItem(CONSENT_KEY, value);
	} catch {
		/* Private mode: the choice holds for this page only. */
	}
	window.dispatchEvent(new Event("elimaz-consent"));
}

function ids() {
	const root = document.documentElement;
	const ga = root.dataset.ga ?? "";
	const clarity = root.dataset.clarity ?? "";
	const meta = root.dataset.meta ?? "";
	return {
		ga: /^G-[A-Z0-9]{4,20}$/.test(ga) ? ga : "",
		clarity: /^[a-z0-9]{6,20}$/.test(clarity) ? clarity : "",
		meta: /^\d{10,20}$/.test(meta) ? meta : "",
	};
}
function script(src: string) {
	const s = document.createElement("script");
	s.async = true;
	s.src = src;
	document.head.append(s);
}

let loaded = false;
/** Loads the configured tools once, only after consent. Safe to call any number of times. */
export function startAnalytics() {
	if (loaded || (consentAsked() && readConsent() !== "granted")) return;
	const { ga, clarity, meta } = ids();
	if (!ga && !clarity && !meta) return;
	loaded = true;
	if (ga) {
		window.dataLayer = window.dataLayer ?? [];
		window.gtag = function gtag() {
			// gtag.js expects the arguments object itself, not an array.
			window.dataLayer?.push(arguments);
		};
		window.gtag("js", new Date());
		window.gtag("config", ga, { allow_google_signals: false });
		script(`https://www.googletagmanager.com/gtag/js?id=${ga}`);
	}
	if (clarity) {
		window.clarity =
			window.clarity ??
			function clarity(...args: unknown[]) {
				const queued = window.clarity as unknown as { q?: unknown[] };
				queued.q = queued.q ?? [];
				queued.q.push(args);
			};
		script(`https://www.clarity.ms/tag/${clarity}`);
	}
	if (meta) {
		// Meta's own loader, written out: calls queue until fbevents.js arrives. Its PageView covers the first page;
		// later pages (client-side navigation) are sent by trackPageView.
		const fbq = ((...args: unknown[]) => {
			if (fbq.callMethod) fbq.callMethod(...args);
			else fbq.queue?.push(args);
		}) as Fbq;
		fbq.push = fbq;
		fbq.loaded = true;
		fbq.version = "2.0";
		fbq.queue = [];
		window.fbq = window.fbq ?? fbq;
		window._fbq = window._fbq ?? window.fbq;
		window.fbq("init", meta);
		window.fbq("track", "PageView");
		script("https://connect.facebook.net/en_US/fbevents.js");
	}
}

/** Meta Pixel names for the GA4 shop events; other events go to GA only. */
const META_EVENTS: Record<string, string> = {
	view_item: "ViewContent",
	add_to_cart: "AddToCart",
	begin_checkout: "InitiateCheckout",
	purchase: "Purchase",
};
function metaEvent(event: string, params: Record<string, unknown>) {
	const name = META_EVENTS[event];
	if (!name || !window.fbq) return;
	const items = (params.items as AnalyticsItem[] | undefined) ?? [];
	const value =
		typeof params.value === "number"
			? params.value
			: items.reduce((sum, i) => sum + i.price * i.quantity, 0);
	// Only product codes, quantities and amounts: never a name, phone, address or email.
	const data = {
		currency: "VND",
		value,
		content_type: "product",
		content_ids: items.map((i) => i.item_id),
		contents: items.map((i) => ({
			id: i.item_id,
			quantity: i.quantity,
			item_price: i.price,
		})),
		num_items: items.reduce((sum, i) => sum + i.quantity, 0),
	};
	// The order code as event id lets Meta drop a duplicate purchase.
	const id =
		typeof params.transaction_id === "string"
			? params.transaction_id
			: undefined;
	if (id) window.fbq("track", name, data, { eventID: id });
	else window.fbq("track", name, data);
}

let lastPage = "";
/** Meta counts page views itself only on full loads; client-side page changes are sent here (GA does its own). */
export function trackPageView(path: string) {
	if (typeof window === "undefined" || !loaded || !window.fbq) return;
	if (!lastPage) {
		lastPage = path; // The first page was counted when the pixel started.
		return;
	}
	if (path === lastPage) return;
	lastPage = path;
	window.fbq("track", "PageView");
}

/** One GA4 event; dropped silently when analytics is off, not configured or not accepted. */
export function track(event: string, params: Record<string, unknown> = {}) {
	if (typeof window === "undefined" || !loaded) return;
	window.gtag?.("event", event, { currency: "VND", ...params });
	metaEvent(event, params);
}

/**
 * Where checkout stops (owner 08/11/2026, after the GA review: 72 shoppers began checkout and 27 bought, with no way to
 * see where the others stopped). `checkout_stop` says why "Đặt hàng" or a step did not go through; `checkout_leave`
 * says how far the form got when the shopper left the page. Only short codes and field names (e.g. "mobile"), never
 * what was typed.
 */
export type CheckoutStopReason =
	| "invalid_fields" // "Đặt hàng" with a field missing or wrong; `fields` lists which
	| "price_review" // prices changed and the shopper has not confirmed them yet
	| "stock" // a cart line is no longer available in that quantity
	| "no_shipping" // "Đặt hàng" before a delivery service was confirmed
	| "storage" // the browser would not keep the pending request
	| "shipping_load_failed" // the delivery services did not load
	| "no_shipping_options" // no carrier delivers to that address
	| "quote_failed" // the chosen service could not be confirmed
	| "submit_failed"; // the server refused or did not answer; `error_code` says how
export function trackCheckoutStop(
	reason: CheckoutStopReason,
	details: { fields?: string[]; error_code?: string } = {},
) {
	track("checkout_stop", {
		reason,
		...(details.fields?.length ? { fields: details.fields.join(",") } : {}),
		...(details.error_code ? { error_code: details.error_code } : {}),
	});
}
/** How far the checkout form got: contact → address → shipping → ready (all set, "Đặt hàng" not pressed or refused). */
export type CheckoutProgress = "contact" | "address" | "shipping" | "ready";
export function checkoutProgress(state: {
	contactValid: boolean;
	addressValid: boolean;
	shippingConfirmed: boolean;
}): CheckoutProgress {
	if (!state.contactValid) return "contact";
	if (!state.addressValid) return "address";
	if (!state.shippingConfirmed) return "shipping";
	return "ready";
}

/** A purchase is reported once per order code, even if the result page is reloaded or reopened. */
export function trackPurchase(
	orderRef: string,
	value: number,
	shipping: number,
	items: AnalyticsItem[],
) {
	if (!loaded) return;
	const key = "elimaz-purchase-sent";
	try {
		const sent: string[] = JSON.parse(localStorage.getItem(key) ?? "[]");
		if (sent.includes(orderRef)) return;
		localStorage.setItem(key, JSON.stringify([...sent, orderRef].slice(-50)));
	} catch {
		/* Storage blocked: report anyway; GA and Meta de-duplicate by the order code too. */
	}
	track("purchase", { transaction_id: orderRef, value, shipping, items });
}

type Line = { variantId: string; quantity: number };
type Product = {
	name: string;
	variants: { id: string; color: string; size: string; unitPrice: number }[];
};
/** GA4 items for cart lines, with the price the shopper sees (flash price when one runs). */
export function cartItems(
	lines: Line[],
	products: Product[],
	priceOf: (variant: { id: string; unitPrice: number }) => number,
): AnalyticsItem[] {
	return lines.flatMap((line) => {
		const product = products.find((p) =>
			p.variants.some((v) => v.id === line.variantId),
		);
		const v = product?.variants.find((x) => x.id === line.variantId);
		return product && v
			? [
					{
						item_id: v.id,
						item_name: product.name,
						item_variant: `${v.color} / ${v.size}`,
						price: priceOf(v),
						quantity: line.quantity,
					},
				]
			: [];
	});
}
/** Fires `event` once per page view, as soon as `ready` (products loaded). */
export function useTrackOnce(
	event: string,
	ready: boolean,
	build: () => Record<string, unknown>,
) {
	const sent = useRef(false);
	useEffect(() => {
		if (!ready || sent.current) return;
		sent.current = true;
		track(event, build());
	});
}
