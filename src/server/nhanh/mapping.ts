import { z } from "zod";
import { lowerVi } from "../../features/text";
import { NhanhError } from "./client";

// Pure mappings between Nhanh POS v3 payloads and website DTOs. Whitelist only: never expose cost/import prices.
const num = z.coerce.number();
const int = z.coerce.number().int();

// Product status (model-constant): 1 Mới, 2 Đang bán, 3 Ngừng bán, 4 Hết hàng (show, block order).
// Nhanh meant "Mới" for offline stores; ELIMAZ also sells new arrivals online (owner decision 2026-10-21).
export type Publication = "SELLABLE" | "OUT_OF_STOCK" | "HIDDEN";
export function publicationForStatus(status: number): Publication {
	if (status === 1 || status === 2) return "SELLABLE";
	if (status === 4) return "OUT_OF_STOCK";
	return "HIDDEN";
}

const productSchema = z.object({
	id: int.positive(),
	parentId: int.optional().nullable(),
	code: z.string().default(""),
	name: z.string().default(""),
	status: int.optional(),
	categoryId: int.optional().nullable(),
	// Webhook payloads carry category as an object instead of categoryId.
	category: z
		.object({ id: int.optional().nullable() })
		.partial()
		.optional()
		.nullable(),
	priceVatMode: int.optional().nullable(),
	prices: z.object({
		retail: num.nonnegative(),
		retailVat: num.nonnegative().optional().nullable(),
	}),
	images: z
		.object({
			avatar: z.string().nullable().optional(),
			others: z.array(z.string()).default([]),
		})
		.optional()
		.nullable(),
	shipping: z
		.object({ weight: num.nonnegative().optional().nullable() })
		.partial()
		.optional()
		.nullable(),
	inventory: z.object({
		depots: z
			.array(z.object({ id: int.positive(), available: num }))
			.default([]),
	}),
	attributes: z
		.array(
			z.object({ name: z.string().default(""), value: z.string().default("") }),
		)
		.default([]),
	updatedAt: int.optional().nullable(),
});

export type AttributeNames = { color: string[]; size: string[] };
/** Nhanh attribute names that make colour/size SKUs (compared case-insensitively). Others are specifications. */
export const variantAxes: AttributeNames = {
	color: ["màu", "màu sắc", "color"],
	size: ["size", "kích cỡ", "kích thước", "cỡ"],
};

export function mapProduct(
	input: unknown,
	depotId: number,
	attributes = variantAxes,
) {
	const parsed = productSchema.safeParse(input);
	if (!parsed.success) throw new NhanhError("INVALID_SOURCE_PRODUCT");
	const p = parsed.data;
	const depot = p.inventory.depots.find((d) => d.id === depotId);
	// Token not granted for this depot (ERR_INVALID_DEPOT_ID class) must not read as zero stock: other depots are
	// listed but not ours. A SKU no depot has ever held (just created in Nhanh, nothing imported yet) lists none at
	// all; it is a real zero, so the product shows as sold out instead of being hidden (owner 28/10: what is shown
	// follows the Nhanh status only).
	if (!depot && p.inventory.depots.length) throw new NhanhError("STALE_SOURCE");
	// priceVatMode 2 (Nhanh default) = retail excludes VAT; customer pays retail + retailVat.
	const mode = p.priceVatMode ?? 2;
	if (mode === 2 && p.prices.retailVat == null)
		throw new NhanhError("INTEGRATION_REVIEW");
	const customerPrice = Math.round(
		mode === 1 ? p.prices.retail : p.prices.retail + (p.prices.retailVat ?? 0),
	);
	const attr = (names: string[]) =>
		p.attributes.find((a) => names.includes(lowerVi(a.name)))?.value.trim() ||
		null;
	return {
		sourceVariantId: p.id,
		sourceParentId: p.parentId && p.parentId > 0 ? p.parentId : null,
		code: p.code,
		name: p.name,
		categoryId: p.categoryId ?? p.category?.id ?? null,
		color: attr(attributes.color),
		size: attr(attributes.size),
		unitPrice: customerPrice,
		// Nhanh can report negative sellable stock; anything ≤ 0 is not purchasable.
		available: Math.max(0, Math.floor(depot?.available ?? 0)),
		publication: publicationForStatus(p.status ?? 1),
		weightGrams: p.shipping?.weight ? Math.round(p.shipping.weight) : null,
		images: [p.images?.avatar, ...(p.images?.others ?? [])].filter(
			(u, i, a): u is string => !!u && a.indexOf(u) === i,
		),
		sourceUpdatedAt: p.updatedAt ?? null,
	};
}
export type SourceVariant = ReturnType<typeof mapProduct>;

// Order status → public projection (spec 08/K07). Unknown codes go to review, never guessed.
const statusMap: Record<number, string> = {
	54: "AwaitingConfirmation",
	55: "AwaitingConfirmation",
	57: "AwaitingConfirmation",
	56: "Preparing",
	42: "Preparing",
	40: "Preparing",
	43: "AwaitingPickup",
	59: "InTransit",
	60: "Delivered",
	61: "DeliveryIssue",
	63: "Cancelled",
	64: "Cancelled",
	58: "ShipmentCancelled",
	68: "StockIssue",
	71: "ReturnInProgress",
	74: "ReturnInProgress",
	72: "ReturnReview",
};
export function publicOrderStatus(status: number) {
	return statusMap[status] ?? "ProcessingReview";
}

// shipping/fee → choices the customer can pick. Server keeps the carrier payload; the browser only sees ref/name/fee.
const feeRow = z.object({
	carrier: z.object({
		id: int.positive(),
		accountId: int.optional().nullable(),
		accountName: z.string().optional().nullable(),
		shopId: z.union([z.string(), z.number()]).optional().nullable(),
	}),
	service: z.object({
		id: int.optional().nullable(),
		name: z.string().default(""),
		code: z.string().optional().nullable(),
	}),
	customerShipFee: num.nonnegative(),
});
export type CarrierChoice = {
	carrierId: number;
	serviceName: string;
	customerFee: number;
	carrier:
		| { sendCarrierType: 1; id: number; serviceId: number }
		| {
				sendCarrierType: 2;
				id: number;
				serviceCode: string;
				accountId: number;
				shopId?: number;
		  };
};
export function carrierChoices(
	rows: unknown,
	options: {
		connection: 1 | 2;
		merchandiseTotal: number;
		freeShipThreshold: number | null;
	},
): CarrierChoice[] {
	const list = z.array(z.unknown()).safeParse(rows);
	if (!list.success) throw new NhanhError("INVALID_SOURCE_FEE");
	const free =
		options.freeShipThreshold !== null &&
		options.merchandiseTotal >= options.freeShipThreshold;
	const out: CarrierChoice[] = [];
	for (const raw of list.data) {
		const r = feeRow.safeParse(raw);
		if (!r.success) continue; // incomplete rows are not offered rather than guessed
		const { carrier, service } = r.data;
		const fee = free ? 0 : Math.round(r.data.customerShipFee);
		if (options.connection === 1) {
			if (!service.id) continue;
			out.push({
				carrierId: carrier.id,
				serviceName: service.name,
				customerFee: fee,
				carrier: { sendCarrierType: 1, id: carrier.id, serviceId: service.id },
			});
		} else {
			if (!service.code || !carrier.accountId) continue;
			const shopId =
				carrier.shopId == null || carrier.shopId === ""
					? undefined
					: Number(carrier.shopId);
			if (shopId !== undefined && !Number.isSafeInteger(shopId)) continue;
			out.push({
				carrierId: carrier.id,
				serviceName: service.name,
				customerFee: fee,
				carrier: {
					sendCarrierType: 2,
					id: carrier.id,
					serviceCode: service.code,
					accountId: carrier.accountId,
					...(shopId ? { shopId } : {}),
				},
			});
		}
	}
	return out;
}

// Carrier codes from model-constant, used only for display names when shipping/fee omits them.
export const carrierNames: Record<number, string> = {
	2: "Viettel Post",
	5: "Giao hàng nhanh",
	8: "Giao hàng tiết kiệm",
	12: "Tự vận chuyển",
	22: "Vietnam Post",
	24: "J&T Express",
	26: "Best Express",
	27: "NinjaVan",
	29: "SPX",
};

// The tracking link is shown to shoppers as a link: only an https URL is kept, anything else (javascript:, http:,
// a relative path, not text) is dropped and no link is shown.
export function httpsUrl(value: unknown): string | null {
	if (typeof value !== "string") return null;
	try {
		return new URL(value).protocol === "https:" ? value : null;
	} catch {
		return null;
	}
}

// order/add success: { id, trackingUrl }. Duplicate appOrderId is blocked by Nhanh (appId + appOrderId).
export function parseOrderAdd(data: unknown) {
	const r = z
		.object({
			id: int.positive(),
			trackingUrl: z.unknown().optional(),
		})
		.safeParse(data);
	if (!r.success) throw new NhanhError("INVALID_SOURCE_ORDER");
	return {
		sourceOrderId: r.data.id,
		trackingUrl: httpsUrl(r.data.trackingUrl),
	};
}

// order/list or order webhook → read-only projection for tracking.
const orderSchema = z.object({
	info: z.object({
		id: int.positive(),
		status: int,
		updatedAt: int.optional().nullable(),
		trackingUrl: z.unknown().optional(),
	}),
	channel: z
		.object({ appOrderId: z.string().optional().nullable() })
		.partial()
		.optional()
		.nullable(),
	carrier: z
		.object({
			name: z.string().optional().nullable(),
			carrierCode: z.string().optional().nullable(),
			deliveryAt: int.optional().nullable(),
		})
		.partial()
		.optional()
		.nullable(),
});
export function mapOrderProjection(input: unknown) {
	const r = orderSchema.safeParse(input);
	if (!r.success) throw new NhanhError("INVALID_SOURCE_ORDER");
	const o = r.data;
	return {
		sourceOrderId: o.info.id,
		appOrderId: o.channel?.appOrderId ?? null,
		sourceStatus: o.info.status,
		status: publicOrderStatus(o.info.status),
		carrierName: o.carrier?.name ?? null,
		carrierCode: o.carrier?.carrierCode ?? null,
		deliveredAt: o.carrier?.deliveryAt
			? new Date(o.carrier.deliveryAt * 1000).toISOString()
			: null,
		trackingUrl: httpsUrl(o.info.trackingUrl),
		sourceUpdatedAt: o.info.updatedAt ?? null,
	};
}

// product/detail description/content is shop-entered HTML. Keep plain paragraphs only; the website renders text, never HTML.
const entities: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
};
export function descriptionParagraphs(html: unknown): string[] {
	if (typeof html !== "string" || !html.trim()) return [];
	const text = html
		.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
		.replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
		.replace(/<[^>]+>/g, " ")
		.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
			if (e[0] === "#") {
				const n =
					e[1] === "x" || e[1] === "X"
						? Number.parseInt(e.slice(2), 16)
						: Number(e.slice(1));
				return Number.isSafeInteger(n) && n > 31
					? String.fromCodePoint(n)
					: " ";
			}
			return entities[e.toLowerCase()] ?? m;
		});
	return text
		.split("\n")
		.map((l) => l.replace(/\s+/g, " ").trim())
		.filter(Boolean)
		.slice(0, 20)
		.map((l) => l.slice(0, 1000));
}
/**
 * The product page text: Nhanh "Mô tả ngắn" then "Bài viết chi tiết" (owner 29/10: everything staff enter shows),
 * paragraphs the article repeats from the short description left out; at most 20, as the contract allows.
 */
export function productText(description: unknown, content: unknown) {
	const first = descriptionParagraphs(description);
	const seen = new Set(first.map((p) => p.toLocaleLowerCase("vi")));
	const rest = descriptionParagraphs(content).filter(
		(p) => !seen.has(p.toLocaleLowerCase("vi")),
	);
	return [...first, ...rest].slice(0, 20);
}

/**
 * One delivery choice for the customer (owner decision 22/10): big sites do not ask shoppers to pick a carrier.
 * Skips heavy-goods services, then takes the first carrier in `preferred` order (CRM usage: Best Express,
 * SPX, Viettel Post), else the cheapest. Returns [] only when Nhanh offered nothing usable.
 */
export function pickCarrier<
	T extends { carrierName: string; serviceName: string; customerFee: number },
>(choices: T[], preferred: string[]): T[] {
	const usable = choices.filter((c) => !/nặng/i.test(c.serviceName));
	const pool = usable.length ? usable : choices;
	const fold = (s: string) => s.trim().toLocaleLowerCase("vi");
	for (const name of preferred.map(fold).filter(Boolean)) {
		const match = pool
			.filter((c) => fold(c.carrierName).includes(name))
			.sort(
				(a, b) =>
					Number(/tiêu chuẩn/i.test(b.serviceName)) -
						Number(/tiêu chuẩn/i.test(a.serviceName)) ||
					a.customerFee - b.customerFee,
			)[0];
		if (match) return [match];
	}
	const cheapest = [...pool].sort((a, b) => a.customerFee - b.customerFee)[0];
	return cheapest ? [cheapest] : [];
}

/**
 * CRM is the source of truth for shipping: count which shop carrier account services (sendCarrierType 2)
 * staff actually used on recent orders. Most used first; other connection types are ignored.
 */
const usageRow = z.object({
	carrier: z.object({
		id: int.positive(),
		sendCarrierType: int,
		service: z.object({ code: z.string().nullable().optional() }).optional(),
	}),
});
export type CarrierUsage = {
	carrierId: number;
	serviceCode: string;
	count: number;
};
export function carrierUsage(orders: unknown[]): CarrierUsage[] {
	const counts = new Map<string, CarrierUsage>();
	for (const raw of orders) {
		const r = usageRow.safeParse(raw);
		const code = r.success ? r.data.carrier.service?.code : null;
		if (!r.success || r.data.carrier.sendCarrierType !== 2 || !code) continue;
		const key = `${r.data.carrier.id}:${code}`;
		const row = counts.get(key) ?? {
			carrierId: r.data.carrier.id,
			serviceCode: code,
			count: 0,
		};
		row.count++;
		counts.set(key, row);
	}
	return [...counts.values()].sort((a, b) => b.count - a.count);
}

/**
 * The delivery choices the CRM actually uses (owner 05/11: "đơn vị vận chuyển là 3 bên, sao chỉ hiển thị 1"): for
 * each carrier the shop's staff use, its most used service that Nhanh can quote now, most used carrier first. A
 * carrier or service the CRM never uses is not offered; one carrier never appears twice.
 */
export function pickByUsage<T extends { carrier: CarrierChoice["carrier"] }>(
	choices: T[],
	usage: CarrierUsage[],
): T[] {
	const picked: T[] = [];
	const carriers = new Set<number>();
	for (const u of usage) {
		if (carriers.has(u.carrierId)) continue;
		const match = choices.find(
			(c) =>
				c.carrier.sendCarrierType === 2 &&
				c.carrier.id === u.carrierId &&
				c.carrier.serviceCode === u.serviceCode,
		);
		if (match) {
			picked.push(match);
			carriers.add(u.carrierId);
		}
	}
	return picked;
}

export type DeliveryWindow = {
	minDays: number;
	maxDays: number;
	orders: number;
};
export type DeliveryTimes = {
	overall?: DeliveryWindow;
	byCity: Record<string, DeliveryWindow>;
};
/**
 * "Dự kiến nhận hàng" from the shop's own delivered orders (order/list, read-only): days from order to delivery,
 * typical (median) to most (80th percentile). Only orders handed to a carrier and delivered after that count; a
 * province needs 15 such orders, the overall figure 30, otherwise it is left out rather than guessed.
 */
export function deliveryTimes(orders: unknown[]): DeliveryTimes {
	const row = z.object({
		info: z.object({ createdAt: z.coerce.number() }),
		carrier: z
			.object({
				sendCarrierAt: z.coerce.number().nullish(),
				deliveryAt: z.coerce.number().nullish(),
			})
			.nullish(),
		shippingAddress: z
			.object({
				cityId: z.coerce.number().nullish(),
				districtId: z.coerce.number().nullish(),
			})
			.nullish(),
	});
	const all: number[] = [];
	const byCity = new Map<number, number[]>();
	for (const raw of orders) {
		const r = row.safeParse(raw);
		if (!r.success) continue;
		const created = r.data.info.createdAt,
			sent = r.data.carrier?.sendCarrierAt ?? 0,
			delivered = r.data.carrier?.deliveryAt ?? 0;
		if (!sent || delivered <= sent || delivered <= created) continue;
		const days = (delivered - created) / 86400;
		if (days > 30) continue;
		all.push(days);
		// Province figures use the 2-level (v2) ids the checkout sends; an older 3-level address (with a district)
		// has v1 ids, so it only counts towards the overall figure.
		const city = r.data.shippingAddress?.districtId
			? undefined
			: r.data.shippingAddress?.cityId;
		if (city) byCity.set(city, [...(byCity.get(city) ?? []), days]);
	}
	const window = (days: number[], min: number): DeliveryWindow | undefined => {
		if (days.length < min) return undefined;
		const sorted = [...days].sort((a, b) => a - b);
		const at = (p: number) =>
			sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
		const minDays = Math.max(1, Math.round(at(0.5)));
		return {
			minDays,
			maxDays: Math.max(minDays + 1, Math.ceil(at(0.8))),
			orders: days.length,
		};
	};
	const result: DeliveryTimes = { byCity: {} };
	const overall = window(all, 30);
	if (overall) result.overall = overall;
	for (const [city, days] of byCity) {
		const w = window(days, 15);
		if (w) result.byCity[String(city)] = w;
	}
	return result;
}

// Orders that never became a sale: cancelled, carrier cancelled, stock issue, returns.
const NOT_SOLD = new Set([58, 63, 64, 68, 71, 72, 74]);
/**
 * Units sold per Nhanh product (child SKU id) for "Đã bán …" and the best-seller lists (owner-approved 2026-10-24):
 * every sales channel of the shop, minus cancelled/returned orders and the website's own test orders.
 */
export function unitsSold(orders: unknown[], testNote?: string) {
	const row = z.object({
		info: z.object({ status: int, description: z.string().nullish() }),
		products: z
			.array(
				z.object({ id: z.coerce.number().int(), quantity: z.coerce.number() }),
			)
			.catch([]),
	});
	const sold: Record<string, number> = {};
	for (const raw of orders) {
		const r = row.safeParse(raw);
		if (!r.success || NOT_SOLD.has(r.data.info.status)) continue;
		if (testNote && r.data.info.description?.startsWith(testNote)) continue;
		for (const p of r.data.products)
			if (p.id > 0 && p.quantity > 0)
				sold[p.id] = (sold[p.id] ?? 0) + Math.round(p.quantity);
	}
	return sold;
}
