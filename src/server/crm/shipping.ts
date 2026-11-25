// Shipping through the CRM (COMMERCE_SOURCE=crm, Task 214, M5-31): the carriers shown on the web and their order
// (webShippingCarriers), the fee for one parcel (webShippingQuote), delivery days by province (webDeliveryEstimates).
// The CRM decides which carriers the web shows, which one is ticked first and the fallback fee (QĐ19); the website
// only maps its answer. Never Nhanh on this path. Nothing personal goes to the CRM here: province, ward, weight and
// money only.
import { createHash } from "node:crypto";
import type { CarrierCatalogEntry } from "../commerce/source";
import type { DeliveryWindow } from "../nhanh/mapping";
import type { CrmClient, CrmSchemas } from "./client";
import type { CrmFailure } from "./errors";

/** One option checkout can offer. `crm` stays on the server (never in a response). */
export type CrmShipChoice = {
	carrierName: string;
	serviceName: string;
	customerFee: number;
	preferred: boolean;
	crm: {
		accountId?: string;
		carrierKey?: string;
		service?: string;
		/** The shop's fallback fee: no carrier could quote this parcel. */
		estimated: boolean;
	};
};

/** Why shipping could not be read from the CRM: a short code, never a CRM body or the key. */
export class CrmShippingError extends Error {
	constructor(readonly reason: string) {
		super(reason);
	}
}

/**
 * Label of the shop's fallback fee (no carrier answered; the CRM gives no carrier name). Staff pick the carrier when
 * they send the parcel. Shown where a carrier name goes today (checkout, order page).
 */
export const ESTIMATED_CARRIER = "Giao hàng tiêu chuẩn";
export const ESTIMATED_SERVICE = "ELIMAZ chọn hãng phù hợp";
const DEFAULT_SERVICE = "Tiêu chuẩn";

const MAX_FEE = 10_000_000;
/** webShippingQuote's limits (contract): weight 1–100.000 g, value and COD 0–1.000.000.000 đ. */
export const MAX_WEIGHT_GRAMS = 100_000;
export const MAX_VALUE = 1_000_000_000;
const failureReason = (r: CrmFailure) =>
	r.kind === "final"
		? `final:${r.status}:${r.error}`
		: r.kind === "retry"
			? `retry:${r.error}`
			: r.kind;

/**
 * Options for one parcel, in the CRM's order (the preferred carrier first, then cheapest). Rows that do not make
 * sense (fee not a whole number of đồng, negative, absurd; a carrier row with no name) are left out rather than
 * guessed, as with Nhanh. Throws CrmShippingError when the CRM gives no answer, including 503 retry_later (every
 * carrier failed and the shop has no fallback fee): the website then does what it does today when fees cannot be
 * loaded (QĐ19).
 */
export async function requestShippingQuote(
	client: Pick<CrmClient, "post">,
	body: CrmSchemas["WebShippingQuoteRequest"],
): Promise<CrmShipChoice[]> {
	const r = await client.post<CrmSchemas["WebShippingQuote"]>(
		"/api/v1/web/shipping/quote",
		body,
	);
	if (!r.ok) throw new CrmShippingError(failureReason(r));
	if (!r.data || !Array.isArray(r.data.options))
		throw new CrmShippingError("bad_response");
	const out: CrmShipChoice[] = [];
	let dropped = 0;
	for (const o of r.data.options) {
		if (
			!o ||
			!Number.isSafeInteger(o.fee) ||
			o.fee < 0 ||
			o.fee > MAX_FEE ||
			typeof o.estimated !== "boolean"
		) {
			dropped++;
			continue;
		}
		if (o.estimated) {
			out.push({
				carrierName: ESTIMATED_CARRIER,
				serviceName: ESTIMATED_SERVICE,
				customerFee: o.fee,
				preferred: o.preferred === true,
				crm: { estimated: true },
			});
			continue;
		}
		// No name: not offered (the carrier key is an internal code, never shown to shoppers).
		const name = o.carrierName?.trim();
		if (!name) {
			dropped++;
			continue;
		}
		out.push({
			carrierName: name,
			serviceName: o.service?.trim() || DEFAULT_SERVICE,
			customerFee: o.fee,
			preferred: o.preferred === true,
			crm: {
				...(o.accountId ? { accountId: o.accountId } : {}),
				...(o.carrierKey ? { carrierKey: o.carrierKey } : {}),
				...(o.service ? { service: o.service } : {}),
				estimated: false,
			},
		});
	}
	if (dropped) console.error("[crm] shipping options dropped", dropped);
	// The CRM never answers an empty list (minItems 1): every row unusable is a broken answer, not "no service here".
	if (r.data.options.length && !out.length)
		throw new CrmShippingError("bad_response");
	// One "ticked first" at most: the first the CRM marked.
	let seen = false;
	for (const o of out) {
		if (o.preferred && seen) o.preferred = false;
		if (o.preferred) seen = true;
	}
	return out;
}

/**
 * The shopper's pick as the CRM checks it (Task 490, webQuote and webCreateOrder): the account and service of the
 * option, its fee before the website's free shipping, and exactly the body sent to webShippingQuote (the CRM reads
 * the same quote again). The shop's fallback fee goes without account or service. The order's shippingFee may be
 * lower (free shipping), never higher.
 */
export function shippingChoiceOf(
	crm: CrmShipChoice["crm"],
	fee: number,
	quote: CrmSchemas["WebShippingQuoteRequest"],
): CrmSchemas["WebShippingChoice"] {
	return {
		...(!crm.estimated && crm.accountId ? { accountId: crm.accountId } : {}),
		...(!crm.estimated && crm.service ? { service: crm.service } : {}),
		fee,
		quote: {
			provinceCode: quote.provinceCode,
			wardCode: quote.wardCode,
			weightGrams: quote.weightGrams,
			value: quote.value,
			cod: quote.cod,
		},
	};
}

/** The CRM's refusals of a shipping pick (Task 490): the carrier is no longer shown on the web (or the fallback fee
 * was removed), or the fee, service or address no longer matches its quote. The shopper picks again from a fresh
 * list; no order is made. */
export const SHIPPING_CHOICE_REFUSALS = new Set([
	"shipping_carrier_unavailable",
	"shipping_fee_mismatch",
]);

/**
 * A stable small number for a CRM carrier account, for the website's admin API (its rows are keyed by a number, as
 * Nhanh's carrier ids were). Display only: the website never sends it anywhere.
 */
export const carrierNumber = (accountId: string) =>
	Number.parseInt(
		createHash("sha256").update(accountId).digest("hex").slice(0, 7),
		16,
	) + 1;

/** Carriers the CRM shows on the web, in its order; the first one it marks preferred carries `preferred: true`. */
export function mapCarriers(
	data: CrmSchemas["WebShippingCarriers"] | undefined,
): CarrierCatalogEntry[] {
	const entries: CarrierCatalogEntry[] = [];
	let preferred = false;
	for (const c of data?.carriers ?? []) {
		if (!c?.accountId || !(c.name?.trim() || c.carrierKey)) continue;
		const carrierId = carrierNumber(c.accountId);
		if (entries.some((e) => e.carrierId === carrierId)) continue;
		entries.push({
			carrierId,
			name: c.name?.trim() || c.carrierKey,
			serviceName: null,
			account: c.carrierKey || null,
			orders: 0,
			...(c.preferred && !preferred ? { preferred: true as const } : {}),
		});
		if (c.preferred) preferred = true;
	}
	return entries;
}

/**
 * Delivery days by CRM province code → the website's window (whole days around the CRM's median). Provinces the CRM
 * does not list (fewer than 20 parcels) are absent: the caller uses the configured promise.
 */
export function mapEstimates(
	data: CrmSchemas["WebDeliveryEstimates"] | undefined,
): Map<string, DeliveryWindow> {
	const out = new Map<string, DeliveryWindow>();
	for (const p of data?.provinces ?? []) {
		if (!p?.provinceCode || !Number.isFinite(p.days) || p.days <= 0) continue;
		if (p.days > 60) continue;
		out.set(p.provinceCode, {
			minDays: Math.max(1, Math.floor(p.days)),
			maxDays: Math.max(1, Math.ceil(p.days)),
			orders: 20,
		});
	}
	return out;
}

/** A value read from the CRM, kept `ttlMs`; a failed refresh keeps the last value and waits `retryMs` to try again. */
export function cachedRead<T>(
	read: () => Promise<T>,
	o: { ttlMs: number; retryMs: number; now: () => number; label: string },
) {
	let value: { at: number; v: T } | undefined;
	let triedAt = -Infinity;
	let pending: Promise<T | undefined> | undefined;
	const refresh = () => {
		if (pending) return pending;
		triedAt = o.now();
		pending = read()
			.then((v) => {
				value = { at: o.now(), v };
				return v;
			})
			.catch((e: unknown) => {
				// Reason code only (never a CRM body or the key).
				console.error(
					`[crm] ${o.label}`,
					e instanceof CrmShippingError ? e.reason : "error",
				);
				return value?.v;
			})
			.finally(() => {
				pending = undefined;
			});
		return pending;
	};
	const fresh = () => !!value && o.now() - value.at < o.ttlMs;
	return {
		/** Fresh value, else asks the CRM (the last value when it does not answer; undefined when never read). */
		async get(): Promise<T | undefined> {
			if (fresh()) return value?.v;
			if (value && o.now() - triedAt < o.retryMs) return value.v;
			return refresh();
		},
		/** Last value without waiting; starts a refresh in the background when stale. */
		peek(): T | undefined {
			if (!fresh() && o.now() - triedAt >= o.retryMs) void refresh();
			return value?.v;
		},
	};
}

export const CARRIERS_TTL_MS = 60_000;
export const ESTIMATES_TTL_MS = 3_600_000;
const RETRY_MS = 30_000;

export function createCrmShipping(
	client: () => Pick<CrmClient, "get" | "post">,
	now: () => number = () => Date.now(),
) {
	const carriers = cachedRead(
		async () => {
			const r = await client().get<CrmSchemas["WebShippingCarriers"]>(
				"/api/v1/web/shipping/carriers",
			);
			if (!r.ok || !r.data)
				throw new CrmShippingError(r.ok ? "empty" : failureReason(r));
			return mapCarriers(r.data);
		},
		{ ttlMs: CARRIERS_TTL_MS, retryMs: RETRY_MS, now, label: "carriers" },
	);
	const estimates = cachedRead(
		async () => {
			const r = await client().get<CrmSchemas["WebDeliveryEstimates"]>(
				"/api/v1/web/shipping/estimates",
			);
			if (!r.ok || !r.data)
				throw new CrmShippingError(r.ok ? "empty" : failureReason(r));
			return mapEstimates(r.data);
		},
		{
			ttlMs: ESTIMATES_TTL_MS,
			retryMs: RETRY_MS,
			now,
			label: "delivery estimates",
		},
	);
	return {
		quote: (body: CrmSchemas["WebShippingQuoteRequest"]) =>
			requestShippingQuote(client(), body),
		/** Carriers the CRM shows on the web (60 s); throws when never read and the CRM does not answer. */
		async carriers(): Promise<CarrierCatalogEntry[]> {
			const list = await carriers.get();
			if (!list) throw new CrmShippingError("carriers");
			return list;
		},
		/** Delivery window of one CRM province code, from the last list read (1 h); undefined → the configured one. */
		estimate(provinceCode: string): DeliveryWindow | undefined {
			return estimates.peek()?.get(provinceCode);
		},
		/** Reads the estimates now (tests, warm-up). */
		loadEstimates: () => estimates.get(),
	};
}
export type CrmShipping = ReturnType<typeof createCrmShipping>;
