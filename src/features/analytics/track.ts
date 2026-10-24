"use client";
import { useEffect, useRef } from "react";

/**
 * Shop analytics (GA4 e-commerce events, Microsoft Clarity). Nothing loads or leaves the browser until the shopper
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
declare global {
	interface Window {
		dataLayer?: unknown[];
		gtag?: Gtag;
		clarity?: (...args: unknown[]) => void;
	}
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
	return {
		ga: /^G-[A-Z0-9]{4,20}$/.test(ga) ? ga : "",
		clarity: /^[a-z0-9]{6,20}$/.test(clarity) ? clarity : "",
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
	if (loaded || readConsent() !== "granted") return;
	const { ga, clarity } = ids();
	if (!ga && !clarity) return;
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
}

/** One GA4 event; dropped silently when analytics is off, not configured or not accepted. */
export function track(event: string, params: Record<string, unknown> = {}) {
	if (typeof window === "undefined" || !loaded || !window.gtag) return;
	window.gtag("event", event, { currency: "VND", ...params });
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
		/* Storage blocked: report anyway; GA de-duplicates by transaction_id too. */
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
