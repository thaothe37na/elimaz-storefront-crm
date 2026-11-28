import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { categoryScope } from "../../features/catalog/category-tree";
import {
	collectionRows,
	collectionRules,
} from "../../features/catalog/collections";
import {
	type CatalogFilter,
	catalogFilterSchema,
	filterValues,
	specFilterOf,
} from "../../features/catalog/filters";
import { matchesSpecs } from "../../features/catalog/specs";
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";
import { delivery } from "../../features/content/config";
import {
	campaignKey,
	campaignPath,
} from "../../features/promotions/campaign-link";
import { stripAccents } from "../../features/text";
import { checkoutPause } from "../admin/store";
import { bannerImageExists } from "../banners/images";
import { resolveBanners } from "../banners/rules";
import { bannerSnapshot } from "../banners/store";
import { crmGiftHint, giftOwner, markGiftUsed } from "../birthday/service";
import {
	campaignCovers,
	campaignPrograms,
	campaignWindows,
	clearanceProductIds,
} from "../campaigns/rules";
import {
	type Campaign,
	type CampaignSnapshot,
	campaignSnapshot,
} from "../campaigns/store";
import { CrmCampaignError } from "../crm/campaigns";
import { createCrmClient } from "../crm/client";
import { CRM_VARIANT_PREFIX as CRM_VARIANT } from "../crm/mapping";
import {
	type CreateOutcome,
	type CrmOrderCreated,
	type CrmOrderRequest,
	type CrmQuoteBasis,
	CrmQuoteMismatch,
	couponErrorOf,
	cancelOrder as crmCancelOrder,
	createOrder as crmCreateOrder,
	orderView as crmOrderView,
	mapCrmQuote,
	nextDelay,
	publicStatusOf,
	QUEUE_ALERT_MS,
	QUEUE_GIVE_UP_MS,
	requestQuote,
	syncOrderChanges,
} from "../crm/orders";
import {
	type FlashItem,
	flashBuy as crmFlashBuy,
	flashComplete as crmFlashComplete,
	flashHold as crmFlashHold,
	flashState as crmFlashState,
} from "../crm/flash";
import { crmSettings } from "../crm/settings";
import {
	type CrmShipChoice,
	CrmShippingError,
	MAX_VALUE,
	MAX_WEIGHT_GRAMS,
	SHIPPING_CHOICE_REFUSALS,
	shippingChoiceOf,
} from "../crm/shipping";
import { CrmSourceError, createCrmSource } from "../crm/source";
import { explainLooks, type Look, MAX_HOME_LOOKS } from "../looks/rules";
import { lookSnapshot } from "../looks/store";
import { LOOK_FIX_CRM, watchLooks } from "../looks/watch";
import { lookKey, lookKeyOf, lookSlug } from "../../features/looks/look-link";
import { explainCrmLooks } from "../crm/content";
import { NhanhError, NhanhUnknownOutcome } from "../nhanh/client";
import { type NhanhSettings, readNhanhSettings } from "../nhanh/config";
import { httpsUrl } from "../nhanh/mapping";
import { createNhanhSource, VARIANT_PREFIX } from "../nhanh/source";
import { notifyStaff, vnd } from "../notify/telegram";
import {
	applyPromotions,
	type Coupon,
	cheapestProgram,
	couponRemaining,
	enabledPrograms,
	type FlashProgram,
	type PromoFlags,
} from "../promotions/engine";
import { promoFlags, promotionSource } from "../promotions/source";
import {
	applyCarrierSettings,
	readCarrierSettings,
} from "../shipping/carrier-settings";
import { warnCarrierFallback } from "../shipping/carrier-watch";
import { devSnapshot, snapshotPrice } from "./dev-snapshot";
import {
	categories,
	locations,
	type Product,
	products,
	publicProduct,
	upcomingCategories,
} from "./fixture";
import { searchMatcher } from "./search";
import type { CommerceSource } from "./source";

/** decodeURIComponent that keeps a malformed link part as it is instead of throwing. */
const safeDecode = (part: string) => {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
};
export class CommerceError extends Error {
	constructor(
		public code: string,
		public status = 400,
	) {
		super(code);
	}
}
const integer = z.number().int().safe();
const positive = integer.positive();
const money = integer.nonnegative();
const recipientSchema = z.strictObject({
	name: z.string().trim().min(2).max(100),
	mobile: z.string().regex(/^0\d{9}$/),
	address: z.string().trim().min(5).max(250),
	cityId: positive,
	wardId: positive,
	locationVersion: z.literal("v2"),
	/** Optional; Nhanh order/add takes it as shippingAddress.email. */
	email: z.email().max(200).optional(),
});
// Shipping fee depends only on where the parcel goes (Nhanh shipping/fee: city + ward), so shoppers see it before
// typing their name and phone; the quote still requires the full recipient.
// "Giao cho người khác nhận" (lab, owner 04/11): Nhanh order/add has one person in shippingAddress (the buyer), so
// the receiver goes into the order note for Sale and the shipper; the order keeps it to show both on the result page.
const receiverSchema = recipientSchema.pick({ name: true, mobile: true });
const destinationSchema = recipientSchema.partial({
	name: true,
	mobile: true,
	address: true,
});
const lineSchema = z.strictObject({
	variantId: z.string().min(1).max(80),
	quantity: positive.max(20),
});
const quoteInput = z.strictObject({
	lines: z.array(lineSchema).min(1).max(30),
	recipient: recipientSchema,
	receiver: receiverSchema.optional(),
	shippingOptionRef: z.uuid().optional(),
	note: z.string().trim().max(500).optional(),
	// Promotions (spec 22): the browser sends only the code / points request, never amounts.
	couponCode: z.string().trim().min(1).max(40).optional(),
	usePoints: integer.nonnegative().optional(),
	// Electronic invoice request (order/add invoice.tax/contact); only when INVOICE_ENABLED.
	invoice: z
		.strictObject({
			type: z.union([z.literal(1), z.literal(2), z.literal(3)]), // 1 hộ kinh doanh, 2 công ty, 3 cá nhân
			taxCode: z
				.string()
				.regex(/^\d{10}(-\d{3})?$/)
				.optional(),
			name: z.string().trim().min(2).max(200),
			address: z.string().trim().min(5).max(300),
			email: z.email().max(200),
		})
		.refine((i) => i.type === 3 || !!i.taxCode)
		.optional(),
});
const checkoutInput = z.strictObject({
	quoteId: z.uuid(),
	quoteVersion: positive,
	idempotencyKey: z.string().regex(/^[a-zA-Z0-9_-]{16,100}$/),
	// Only look up an order this request already started; never start one (the cart changed since it was sent).
	resumeOnly: z.literal(true).optional(),
});
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
	const result = schema.safeParse(value);
	if (!result.success) throw new CommerceError("INVALID_INPUT");
	return result.data;
}
export type Config = {
	/** "crm": the CRM web API (COMMERCE_SOURCE=crm, M5); never Nhanh on that path. */
	mode: "fixture" | "nhanh" | "crm";
	deployment: "staging" | "live";
	origin: string;
	dataDir: string;
	fixtureCreateOutcome?: "accepted" | "unknown-after-create";
	fixturePrices?: Record<string, number>;
	fixtureStock?: Record<string, number>;
	fixtureShippingUnavailable?: boolean;
	// Live source settings; read from env when omitted. nhanhFetch replaces the network in tests.
	nhanh?: NhanhSettings;
	nhanhFetch?: typeof fetch;
	// CRM connection; read from env (crmSettings) when omitted. crmBackground false: no sync timer (tests).
	crm?: { apiUrl: string; serviceKey: string };
	crmFetch?: typeof fetch;
	crmBackground?: boolean;
	/** Flash sale through the CRM (Task 217); default FLASH_SALE_ENABLED (crm mode only, QĐ2). */
	flashSale?: boolean;
	/** Staff alerts of the CRM order queue; default the Sale Telegram group (tests count them). */
	notify?: (text: string) => unknown;
	// Published freeship threshold (VND, on merchandise after discounts). Defaults to SITE_/NHANH_FREE_SHIP_THRESHOLD.
	freeShipThreshold?: number | null;
	// Per-client limits on public endpoints that call Nhanh (commerce/http.ts). Default: on in nhanh mode only.
	rateLimit?: boolean;
};
function envFreeShipThreshold() {
	const raw =
		process.env.SITE_FREE_SHIP_THRESHOLD ??
		process.env.NHANH_FREE_SHIP_THRESHOLD;
	const n = raw ? Number(raw) : NaN;
	return Number.isSafeInteger(n) && n > 0 ? n : null;
}
export function validateConfig(value: unknown) {
	const config = parse(
		z.object({
			mode: z.enum(["fixture", "nhanh", "crm"]),
			deployment: z.enum(["staging", "live"]),
			origin: z.url(),
			dataDir: z.string().optional(),
			fixtureCreateOutcome: z
				.enum(["accepted", "unknown-after-create"])
				.optional(),
		}),
		value,
	);
	if (
		config.mode === "fixture" &&
		(config.deployment === "live" ||
			!["127.0.0.1", "localhost"].includes(new URL(config.origin).hostname))
	)
		throw new CommerceError("FIXTURE_NOT_ALLOWED", 503);
	return config;
}
const normalize = stripAccents;
const pendingShippingFee = { state: "PENDING_CONFIRMATION" as const };
type ShippingFee =
	| typeof pendingShippingFee
	| { state: "QUOTED"; amount: number };
export type ShippingOption = {
	ref: string;
	carrierName: string;
	serviceName: string;
	customerFee: number;
	/** Carrier fee before free shipping, when free shipping lowered customerFee. */
	fullFee?: number;
	expiresAt: string;
};
const packageSchema = z.strictObject({
	weight: positive,
	length: positive,
	width: positive,
	height: positive,
	merge: z.literal(0),
});
const carrierSchema = z.discriminatedUnion("sendCarrierType", [
	z.strictObject({
		sendCarrierType: z.literal(1),
		id: positive,
		serviceId: positive,
		customerShipFee: money,
		orderPackage: packageSchema,
	}),
	z.strictObject({
		sendCarrierType: z.literal(2),
		id: positive,
		serviceCode: z.string().min(1).max(100),
		accountId: positive,
		shopId: z
			.union([
				positive,
				z
					.string()
					.regex(/^[1-9][0-9]*$/)
					.transform(Number)
					.pipe(positive),
			])
			.optional(),
		customerShipFee: money,
		orderPackage: packageSchema,
	}),
]);
type ShippingRecord = {
	owner: string;
	fingerprint: string;
	option: ShippingOption;
	/** Nhanh and fixture: the carrier sent with the order. Absent in crm mode (the CRM picks the carrier). */
	carrier?: z.infer<typeof carrierSchema>;
	/** crm mode (Task 214): which CRM option this was; never in a response. Sent back to the CRM as the shopper's
	 * pick (shippingChoice, Task 490) with the quote and the order. */
	crm?: CrmShipChoice["crm"];
	/** crm mode (Task 492): the exact body sent to webShippingQuote for this option (province, ward, weight, money). */
	crmQuote?: CrmShipQuoteBody;
	// Customer fee before freeship; freeship is applied on merchandise after discounts at quote time.
	fullFee?: number;
};
type CrmShipQuoteBody = {
	provinceCode: string;
	wardCode: string;
	weightGrams: number;
	value: number;
	cod: number;
};
type Recipient = z.infer<typeof recipientSchema>;
type Receiver = z.infer<typeof receiverSchema>;
type PricedLine = {
	campaign?: FlashProgram["campaign"];
	flashProgramId?: string;
	variantId: string;
	quantity: number;
	unitPrice: number;
	lineTotal: number;
	// Present only when a promotion applies: list price before flash sale, whole-line voucher/points discount.
	listPrice?: number;
	discount?: number;
};
export type QuotePromotion = {
	couponCode?: string;
	usePoints?: number;
	merchandiseBeforeDiscounts: number;
	coupon?: { code: string; amount: number };
	couponError?: string;
	points?: { used: number; amount: number };
	pointsError?: string;
};
export type Quote = {
	campaignRevision?: number;
	pricingFingerprint?: string;
	note?: string;
	receiver?: Receiver;
	id: string;
	version: number;
	lines: PricedLine[];
	shippingFee: ShippingFee;
	shipping?: ShippingOption;
	merchandiseTotal: number;
	payableTotal: number | null;
	expiresAt: string;
	currency: "VND";
	recipient: Recipient;
	promotion?: QuotePromotion;
	invoice?: z.infer<typeof quoteInput>["invoice"];
};
export type CheckoutResult = {
	status: "ACCEPTED" | "PROCESSING";
	intentRef: string;
	orderRef?: string;
	source: "fixture" | "nhanh" | "crm";
};
export type PublicOrderStatus =
	| "AwaitingConfirmation"
	| "Preparing"
	| "AwaitingPickup"
	| "InTransit"
	| "Delivered"
	| "DeliveryIssue"
	| "Cancelled"
	| "ShipmentCancelled"
	| "StockIssue"
	| "ReturnInProgress"
	| "ReturnReview"
	| "ProcessingReview";
export type ShipmentStatus =
	| "NOT_SENT"
	| "WITH_CARRIER"
	| "DELIVERED"
	| "RETURNING";
const shipmentFor = (status: PublicOrderStatus): ShipmentStatus =>
	status === "Delivered"
		? "DELIVERED"
		: ["AwaitingPickup", "InTransit", "DeliveryIssue"].includes(status)
			? "WITH_CARRIER"
			: ["ReturnInProgress", "ReturnReview"].includes(status)
				? "RETURNING"
				: "NOT_SENT";
type Order = {
	campaignRevision?: number;
	pricingFingerprint?: string;
	recovered?: boolean;
	recipient?: Recipient;
	receiver?: Receiver;
	note?: string;
	publicRef: string;
	status: PublicOrderStatus;
	paymentStatus: "NOT_COLLECTED";
	shipmentStatus: ShipmentStatus;
	// Read-only source facts (Nhanh webhook / order list); absent until the source reports them.
	carrier?: { name: string | null; code: string | null };
	trackingUrl?: string;
	deliveredAt?: string;
	statusUpdatedAt?: string;
	partialReturn?: true;
	lines: PricedLine[];
	shippingFee: ShippingFee;
	shipping?: ShippingOption;
	merchandiseTotal: number;
	payableTotal: number | null;
	createdAt: string;
	source: "fixture" | "nhanh" | "crm";
	// Nhanh mode: row exists before order/add returns; hidden until the source order is confirmed created.
	pendingSource?: boolean;
	sourceOrderId?: number;
};
/** A quote priced for the CRM (Task 212): what the order must send again, and what the shopper confirmed. */
type CrmQuoteMeta = {
	basis: CrmQuoteBasis;
	/** The CRM's fingerprint; absent when the CRM did not answer and the copy priced it (the order goes queued). */
	fingerprint?: string;
	grandTotal: number;
};
/** A website order on its way to the CRM: the exact request (resent unchanged) and the queue's bookkeeping. */
type CrmIntent = {
	appOrderId: string;
	createdAt: number;
	request: CrmOrderRequest;
	/** Sends made so far (the shopper's own request counts as the first). */
	attempts: number;
	/** Next resend not before this (also a lease while a send is in flight, so two rounds never send together). */
	nextAt: number;
	/** CRM error code of a final refusal, or "expired" when the queue gave up: no order, never resent. */
	failed?: string;
	/** When staff were told this order is not in the CRM yet (once). */
	alertedAt?: number;
	orderId?: string;
	code?: string;
	priceReview?: boolean;
};
type Store = {
	shipping: Record<string, ShippingRecord>;
	quotes: Record<string, { owner: string; quote: Quote; crm?: CrmQuoteMeta }>;
	intents: Record<
		string,
		{
			owner: string;
			fingerprint: string;
			sourceOrderRef: string;
			result: CheckoutResult;
			nhanh?: {
				appOrderId: string;
				createdAt: number;
				payload: unknown;
				failed?: string;
				/** When the single resend after a lost response went out; never resent twice. */
				resentAt?: number;
				/** When staff were told this order is still unsettled. */
				alertedAt?: number;
				/** Dry run: payload saved to nhanh-dry-run/, nothing sent to Nhanh. */
				dryRun?: boolean;
			};
			crm?: CrmIntent;
		}
	>;
	orders: Record<string, { owner: string; customerId?: string; order: Order }>;
};
const errorName = (e: unknown) =>
	e instanceof CommerceError ? e.code : e instanceof Error ? e.name : "error";
function sha(s: string) {
	return createHash("sha256").update(s).digest("hex");
}
// Small website store, isolated from CRM stock/accounting. No network calls inside a transaction.
function sqliteStore(directory: string) {
	const file = join(resolve(directory), "commerce.sqlite");
	const tables = ["quotes", "intents", "orders", "shipping"] as const;
	type Table = (typeof tables)[number];
	type Row<T extends Table> = Store[T][string];
	function transaction<T>(
		fn: (repo: {
			get<K extends Table>(
				table: K,
				id: string,
				owner: string,
			): Row<K> | undefined;
			put<K extends Table>(table: K, id: string, row: Row<K>): void;
			remove(table: Table, id: string): void;
			/** CRM orders still to send (PROCESSING, not refused) whose next send is due, oldest first. */
			crmDue(
				now: number,
				limit: number,
			): { key: string; row: Store["intents"][string] }[];
			/** CRM orders still not in the CRM (PROCESSING, not refused), for the 10-minute staff alert. */
			crmPending(
				createdBefore: number,
				limit: number,
			): { key: string; row: Store["intents"][string] }[];
			getOrder(
				id: string,
				owner: string,
				customerId?: string,
			): Store["orders"][string] | undefined;
			customerOrders(customerId: string): { publicRef: string }[];
			// Order lookup by code + phone: the matching browser is granted access to that order.
			lookupRow(id: string): Store["orders"][string] | undefined;
			// Checkout stock locks (all-or-nothing per order), shared by every process using this data dir.
			tryLockStock(
				variantIds: string[],
				holder: string,
				ttlMs: number,
			): boolean;
			unlockStock(holder: string): void;
			grantOrder(id: string, owner: string): void;
			lookupFailures(id: string, since: number): number;
			recordLookupFailure(id: string): void;
			findIntent(
				owner: string,
				field: "fingerprint" | "intentRef",
				value: string,
			): Store["intents"][string] | undefined;
			intentKey(owner: string, intentRef: string): string | undefined;
			stuckIntents(
				sentBefore: number,
				limit: number,
			): { key: string; row: Store["intents"][string] }[];
			// Coupon usage ledger: one row per order intent that applied a code, released if that order never
			// reached Nhanh.
			couponUses(code: string): number;
			recordCouponUse(code: string, intentKey: string, orderRef: string): void;
			releaseCouponUse(intentKey: string): void;
			couponFor(intentKey: string): string | undefined;
			// Drops quotes/shipping options expired over two days ago and lookup failures over a day old.
			purgeExpired(now: number): void;
		}) => T,
	): T {
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		const db = new Database(file, { timeout: 5000 });
		try {
			chmodSync(file, 0o600);
			db.pragma("journal_mode = WAL");
			db.pragma("synchronous = FULL");
			for (const table of tables)
				db.exec(
					`CREATE TABLE IF NOT EXISTS ${table}(id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)))`,
				);
			db.exec(
				"CREATE TABLE IF NOT EXISTS stock_locks(variant_id TEXT PRIMARY KEY, holder TEXT NOT NULL, expires_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS order_access(id TEXT NOT NULL, owner TEXT NOT NULL, granted_at INTEGER NOT NULL, PRIMARY KEY(id, owner)); CREATE TABLE IF NOT EXISTS order_lookup_failures(id TEXT NOT NULL, at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS order_lookup_failures_id ON order_lookup_failures(id, at)",
			);
			// Add-only: the usage ledger and the expiry indexes the purge reads.
			db.exec(
				"CREATE TABLE IF NOT EXISTS coupon_uses(intent_key TEXT PRIMARY KEY, code TEXT NOT NULL, order_ref TEXT NOT NULL, used_at INTEGER NOT NULL, released_at INTEGER); CREATE INDEX IF NOT EXISTS coupon_uses_code ON coupon_uses(code) WHERE released_at IS NULL; CREATE INDEX IF NOT EXISTS quotes_expires ON quotes(json_extract(payload,'$.quote.expiresAt')); CREATE INDEX IF NOT EXISTS shipping_expires ON shipping(json_extract(payload,'$.option.expiresAt'))",
			);
			db.exec(
				"CREATE INDEX IF NOT EXISTS intents_owner_fingerprint ON intents(owner,json_extract(payload,'$.fingerprint')); CREATE INDEX IF NOT EXISTS intents_owner_ref ON intents(owner,json_extract(payload,'$.result.intentRef')); CREATE INDEX IF NOT EXISTS orders_customer ON orders(json_extract(payload,'$.customerId')); CREATE INDEX IF NOT EXISTS orders_owner ON orders(owner)",
			);
			return db
				.transaction(() => {
					if (db.pragma("user_version", { simple: true }) === 0) {
						let legacy: Store | undefined;
						try {
							legacy = JSON.parse(
								readFileSync(join(directory, "commerce.json"), "utf8"),
							);
						} catch (e) {
							if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
						}
						if (legacy)
							for (const table of ["quotes", "intents", "orders"] as const) {
								if (
									!legacy[table] ||
									typeof legacy[table] !== "object" ||
									Array.isArray(legacy[table])
								)
									throw new Error("INVALID_LEGACY_STORE");
								const insert = db.prepare(
									`INSERT INTO ${table}(id,owner,payload) VALUES(?,?,?)`,
								);
								for (const [id, row] of Object.entries(legacy[table])) {
									if (typeof row.owner !== "string")
										throw new Error("INVALID_LEGACY_OWNER");
									insert.run(id, row.owner, JSON.stringify(row));
								}
							}
						db.pragma("user_version = 1");
					}
					const result = fn({
						get(table, id, owner) {
							const row = db
								.prepare(`SELECT payload FROM ${table} WHERE id=? AND owner=?`)
								.get(id, owner) as { payload: string } | undefined;
							return row ? JSON.parse(row.payload) : undefined;
						},
						put(table, id, row) {
							db.prepare(
								`INSERT INTO ${table}(id,owner,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,payload=excluded.payload`,
							).run(id, row.owner, JSON.stringify(row));
						},
						remove(table, id) {
							db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
						},
						crmDue(now, limit) {
							return (
								db
									.prepare(
										"SELECT id, payload FROM intents WHERE json_extract(payload,'$.result.status')='PROCESSING' AND json_extract(payload,'$.crm.appOrderId') IS NOT NULL AND json_extract(payload,'$.crm.failed') IS NULL AND json_extract(payload,'$.crm.nextAt')<=? ORDER BY json_extract(payload,'$.crm.nextAt') LIMIT ?",
									)
									.all(now, limit) as { id: string; payload: string }[]
							).map((r) => ({ key: r.id, row: JSON.parse(r.payload) }));
						},
						crmPending(createdBefore, limit) {
							return (
								db
									.prepare(
										"SELECT id, payload FROM intents WHERE json_extract(payload,'$.result.status')='PROCESSING' AND json_extract(payload,'$.crm.appOrderId') IS NOT NULL AND json_extract(payload,'$.crm.failed') IS NULL AND json_extract(payload,'$.crm.alertedAt') IS NULL AND json_extract(payload,'$.crm.createdAt')<? ORDER BY json_extract(payload,'$.crm.createdAt') LIMIT ?",
									)
									.all(createdBefore, limit) as {
									id: string;
									payload: string;
								}[]
							).map((r) => ({ key: r.id, row: JSON.parse(r.payload) }));
						},
						getOrder(id, owner, customerId) {
							const row = db
								.prepare(
									"SELECT payload FROM orders WHERE id=? AND ((owner=? AND json_extract(payload,'$.customerId') IS NULL) OR json_extract(payload,'$.customerId')=? OR EXISTS(SELECT 1 FROM order_access a WHERE a.id=orders.id AND a.owner=?))",
								)
								.get(id, owner, customerId ?? null, owner) as
								| { payload: string }
								| undefined;
							return row ? JSON.parse(row.payload) : undefined;
						},
						tryLockStock(variantIds, holder, ttlMs) {
							const now = Date.now();
							db.prepare("DELETE FROM stock_locks WHERE expires_at<?").run(now);
							const held = db.prepare(
								"SELECT 1 FROM stock_locks WHERE variant_id=? AND holder<>?",
							);
							if (variantIds.some((id) => held.get(id, holder))) return false;
							const put = db.prepare(
								"INSERT INTO stock_locks(variant_id,holder,expires_at) VALUES(?,?,?) ON CONFLICT(variant_id) DO UPDATE SET holder=excluded.holder, expires_at=excluded.expires_at",
							);
							for (const id of variantIds) put.run(id, holder, now + ttlMs);
							return true;
						},
						unlockStock(holder) {
							db.prepare("DELETE FROM stock_locks WHERE holder=?").run(holder);
						},
						lookupRow(id) {
							const row = db
								.prepare("SELECT payload FROM orders WHERE id=?")
								.get(id) as { payload: string } | undefined;
							return row ? JSON.parse(row.payload) : undefined;
						},
						grantOrder(id, owner) {
							db.prepare(
								"INSERT INTO order_access(id,owner,granted_at) VALUES(?,?,?) ON CONFLICT(id,owner) DO NOTHING",
							).run(id, owner, Date.now());
						},
						lookupFailures(id, since) {
							return (
								db
									.prepare(
										"SELECT COUNT(*) n FROM order_lookup_failures WHERE id=? AND at>=?",
									)
									.get(id, since) as { n: number }
							).n;
						},
						recordLookupFailure(id) {
							db.prepare(
								"INSERT INTO order_lookup_failures(id,at) VALUES(?,?)",
							).run(id, Date.now());
						},
						customerOrders(customerId) {
							return db
								.prepare(
									"SELECT id publicRef FROM orders WHERE json_extract(payload,'$.customerId')=? ORDER BY json_extract(payload,'$.order.createdAt') DESC",
								)
								.all(customerId) as { publicRef: string }[];
						},
						stuckIntents(sentBefore, limit) {
							return (
								db
									.prepare(
										"SELECT id, payload FROM intents WHERE json_extract(payload,'$.result.status')='PROCESSING' AND json_extract(payload,'$.nhanh.failed') IS NULL AND json_extract(payload,'$.nhanh.createdAt')<? ORDER BY json_extract(payload,'$.nhanh.createdAt') LIMIT ?",
									)
									.all(sentBefore, limit) as { id: string; payload: string }[]
							).map((r) => ({ key: r.id, row: JSON.parse(r.payload) }));
						},
						intentKey(owner, intentRef) {
							const row = db
								.prepare(
									"SELECT id FROM intents WHERE owner=? AND json_extract(payload,'$.result.intentRef')=? LIMIT 1",
								)
								.get(owner, intentRef) as { id: string } | undefined;
							return row?.id;
						},
						couponUses(code) {
							return (
								db
									.prepare(
										"SELECT COUNT(*) n FROM coupon_uses WHERE code=? AND released_at IS NULL",
									)
									.get(code) as { n: number }
							).n;
						},
						recordCouponUse(code, intentKey, orderRef) {
							db.prepare(
								"INSERT INTO coupon_uses(intent_key,code,order_ref,used_at) VALUES(?,?,?,?) ON CONFLICT(intent_key) DO NOTHING",
							).run(intentKey, code, orderRef, Date.now());
						},
						couponFor(intentKey) {
							return (
								db
									.prepare(
										"SELECT code FROM coupon_uses WHERE intent_key=? AND released_at IS NULL",
									)
									.get(intentKey) as { code: string } | undefined
							)?.code;
						},
						releaseCouponUse(intentKey) {
							db.prepare(
								"UPDATE coupon_uses SET released_at=? WHERE intent_key=? AND released_at IS NULL",
							).run(Date.now(), intentKey);
						},
						purgeExpired(now) {
							// ISO-8601 UTC strings from toISOString() sort as text in time order.
							const before = new Date(now - 2 * 86400_000).toISOString();
							db.prepare(
								"DELETE FROM quotes WHERE json_extract(payload,'$.quote.expiresAt')<?",
							).run(before);
							db.prepare(
								"DELETE FROM shipping WHERE json_extract(payload,'$.option.expiresAt')<?",
							).run(before);
							db.prepare("DELETE FROM order_lookup_failures WHERE at<?").run(
								now - 86400_000,
							);
						},
						findIntent(owner, field, value) {
							const jsonPath =
								field === "fingerprint"
									? "$.fingerprint"
									: "$.result.intentRef";
							const row = db
								.prepare(
									`SELECT payload FROM intents WHERE owner=? AND json_extract(payload,'${jsonPath}')=? LIMIT 1`,
								)
								.get(owner, value) as { payload: string } | undefined;
							return row ? JSON.parse(row.payload) : undefined;
						},
					});
					if (result instanceof Promise)
						throw new Error("ASYNC_SQLITE_TRANSACTION_NOT_ALLOWED");
					return result;
				})
				.immediate();
		} finally {
			db.close();
		}
	}
	return { transaction };
}
function recoverIntent(
	repo: {
		get(
			table: "orders",
			id: string,
			owner: string,
		): Store["orders"][string] | undefined;
		put(table: "intents", id: string, row: Store["intents"][string]): void;
	},
	row: Store["intents"][string],
	key: string,
	customerId?: string,
) {
	// A stored PROCESSING result remains so until an explicit recovery read. Never blindly retry source creation.
	const recovered = repo.get("orders", row.sourceOrderRef, row.owner);
	if (
		!recovered ||
		(recovered.customerId && recovered.customerId !== customerId)
	)
		throw new CommerceError("NOT_FOUND", 404);
	if (row.result.status === "PROCESSING" && recovered?.order.recovered)
		row.result = {
			...row.result,
			status: "ACCEPTED",
			orderRef: row.sourceOrderRef,
		};
	repo.put("intents", key, row);
	return row.result;
}
function toCommerceError(e: unknown): never {
	if (e instanceof CrmSourceError) {
		// Code and a short reason only (never a CRM body or the service key).
		if (e.code === "CRM_NOT_READY") {
			console.error("[crm] not ready", e.reason ?? "");
			throw new CommerceError("CRM_NOT_READY", 503);
		}
		throw new CommerceError("CRM_UNAVAILABLE", 503);
	}
	if (e instanceof NhanhError) {
		if (e.code === "RATE_LIMITED") throw new CommerceError("RATE_LIMITED", 429);
		if (e.code === "INTEGRATION_REVIEW" || e.code === "STALE_SOURCE")
			throw new CommerceError(e.code, 503);
		// Nhanh's code and rejected field names only (NhanhError detail never holds tokens or customer data).
		// The expected "no token / not synced yet" state stays quiet.
		if (e.code !== "CRM_UNAVAILABLE")
			console.error("[nhanh]", e.code, JSON.stringify(e.detail ?? null));
		throw new CommerceError("CRM_UNAVAILABLE", 503);
	}
	throw e;
}
function sourceRead<T>(fn: () => T): T {
	try {
		return fn();
	} catch (e) {
		return toCommerceError(e);
	}
}
async function sourceAsync<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (e) {
		return toCommerceError(e);
	}
}
// Display-only flash prices for catalog cards/PDP (sync reads); quotes always re-read programs.
let flashSnapshot: {
	key: string;
	at: number;
	programs: FlashProgram[];
} | null = null;
let flashLoading: Promise<void> | null = null;
// Live source: settings + stored token + synced catalog must all be present; otherwise unavailable, never fixture.
const lastRecovery = new Map<string, number>();
// Expired quotes/shipping options and old lookup failures are cleared at most once an hour per data folder.
const lastPurge = new Map<string, number>();
function openNhanh(config: Config) {
	const read = config.nhanh
		? { ok: true as const, settings: config.nhanh }
		: readNhanhSettings();
	if (!read.ok) throw new CommerceError("CRM_UNAVAILABLE", 503);
	const source: CommerceSource = sourceRead(() =>
		createNhanhSource(read.settings, config.nhanhFetch),
	);
	return {
		...source,
		freeShipThreshold: read.settings.freeShipThreshold,
		depotId: read.settings.depotId,
		sourceName: read.settings.sourceName,
		testOrderNote: read.settings.testOrderNote ?? null,
		readOnly: read.settings.readOnly,
		dryRunOrders: read.settings.dryRunOrders === true,
	};
}
let crmProblemsLogged = false;
// COMMERCE_SOURCE=crm: catalogue from the local CRM copy (Task 211); quotes and orders through the CRM web API
// (Task 212, crm/orders.ts); shipping fees and carriers from the CRM (Task 214, crm/shipping.ts). Never Nhanh on
// this path.
const lastCrmRound = new Map<string, number>();
const crmTimers = new Map<string, NodeJS.Timeout>();
/** Stops the CRM order queue timers (tests). */
export function stopCrmOrderTimers() {
	for (const t of crmTimers.values()) clearInterval(t);
	crmTimers.clear();
	lastCrmRound.clear();
}
function openCrm(config: Config) {
	const read = config.crm ? { crm: config.crm, problems: [] } : crmSettings();
	if (!read.crm) {
		if (!crmProblemsLogged) {
			crmProblemsLogged = true;
			console.error("[crm] settings", read.problems.join("; "));
		}
		throw new CommerceError("CRM_UNAVAILABLE", 503);
	}
	const client = createCrmClient({
		baseUrl: read.crm.apiUrl,
		serviceKey: read.crm.serviceKey,
		fetchImpl: config.crmFetch,
	});
	const source = createCrmSource(
		{
			dataDir: config.dataDir,
			background: config.crmBackground,
			requireImages: process.env.CRM_REQUIRE_IMAGES !== "0",
		},
		client,
	);
	return {
		...source,
		// Task 214: the free-shipping threshold stays the website's env setting in crm mode (renamed in M5-39).
		freeShipThreshold: envFreeShipThreshold(),
		testOrderNote: null,
		readOnly: false,
		dryRunOrders: false,
	};
}
export function createCommerce(config: Config) {
	validateConfig(config);
	// The live source (Nhanh or the CRM); null = fixture. The name stays from the Nhanh-only days.
	const crmLive = config.mode === "crm" ? openCrm(config) : null;
	const nhanh = config.mode === "nhanh" ? openNhanh(config) : crmLive;
	// Orders through the CRM (Task 212): client, copy, address codes. Null in every other mode.
	const crm = crmLive?.crm ?? null;
	// Discount campaigns (Task 463): in crm mode the local copy of the CRM's webCampaigns (crm/campaigns.ts), else the
	// website's own (admin). The CRM applies running campaigns in every quote whatever PROMO_CAMPAIGNS_ENABLED says, so
	// in crm mode the website prices with them too: card, cart and quote show the same price.
	const crmCampaigns = crmLive?.campaigns ?? null;
	function campaignsNow(): CampaignSnapshot {
		if (!crmCampaigns) return campaignSnapshot(config.dataDir);
		if (config.crmBackground !== false) void crmCampaigns.tick();
		return crmCampaigns.snapshot();
	}
	// Home banners and looks (Task 464): in crm mode local copies of the CRM's lists (crm/content.ts), else the website's
	// own (admin). Reads start a refresh in the background when one is due; the copy answers meanwhile.
	const crmContentCopy = crmLive?.content ?? null;
	function contentNow() {
		if (crmContentCopy && config.crmBackground !== false)
			void crmContentCopy.tick();
		return crmContentCopy;
	}
	const flagsNow = (): PromoFlags =>
		crmCampaigns ? { ...promoFlags(), campaigns: true } : promoFlags();
	const store = sqliteStore(config.dataDir);
	const notify = config.notify ?? ((text: string) => notifyStaff(text));
	// The CRM order queue and status feed run every 30 s even with no shopper on the site (one timer per folder).
	if (crm && config.crmBackground !== false && !crmTimers.has(config.dataDir)) {
		const timer = setInterval(() => {
			try {
				void createCommerce(config)
					.recoverStuck()
					.catch((e) => console.error("[crm] order round", errorName(e)));
			} catch (e) {
				console.error("[crm] order round", errorName(e));
			}
		}, 30_000);
		timer.unref();
		crmTimers.set(config.dataDir, timer);
	}
	// Local development with the real shop's catalogue (FIXTURE_CATALOG_FILE, fixture mode on localhost only).
	const snapshot = nhanh ? null : devSnapshot();
	// One catalogue source for every read below: Nhanh in production, the fixture locally and in tests.
	const catalogSource = nhanh
		? {
				products: (): PublicProduct[] =>
					sourceRead(() =>
						nhanh.catalog().products.map(({ sourceModelId, ...p }) => p),
					),
				categories: (): Category[] =>
					sourceRead(() => nhanh.catalog().categories),
				upcoming: (): Category[] => sourceRead(() => nhanh.catalog().upcoming),
			}
		: snapshot
			? {
					products: (): PublicProduct[] => structuredClone(snapshot.products),
					categories: (): Category[] => structuredClone(snapshot.categories),
					upcoming: (): Category[] => structuredClone(snapshot.upcoming ?? []),
				}
			: {
					products: (): PublicProduct[] => products.map(readProduct),
					categories: (): Category[] => structuredClone(categories),
					upcoming: (): Category[] => structuredClone(upcomingCategories),
				};
	const campaignCatalog = catalogSource.products;
	// What is on sale comes from Nhanh only (product status): the website is one more sales channel (owner 28/10).
	function listProducts() {
		const categoryNames = new Map(
			[...catalogSource.categories(), ...catalogSource.upcoming()].map((c) => [
				c.id,
				c.name,
			]),
		);
		return withSalePrices(
			campaignCatalog().map((p) => {
				const categoryName = categoryNames.get(p.categoryId);
				return categoryName ? { ...p, categoryName } : p;
			}),
		);
	}

	// Operator pause stops new orders only; recovery of already-sent intents keeps working. crm mode (Task 465): the
	// pause is the CRM's (webIntakeStatus, read before the order starts and kept 5 s); the admin's own switch is not
	// used there (its writes answer 410), so an old "paused" left in admin_settings cannot block orders for good.
	function assertCheckoutOpen() {
		if (
			crm
				? crm.intake.paused()
				: (nhanh?.readOnly && !nhanh.dryRunOrders) ||
					checkoutPause(config.dataDir).paused
		)
			throw new CommerceError("CHECKOUT_PAUSED", 503);
	}
	function withSalePrices<
		T extends { variants: { id: string; unitPrice: number }[] },
	>(items: T[]) {
		const flags = flagsNow();
		if (!flags.flash && !flags.campaigns) return items;
		const key = config.mode + ":" + config.dataDir;
		if (
			flags.flash &&
			(!flashSnapshot ||
				flashSnapshot.key !== key ||
				Date.now() - flashSnapshot.at > 60000)
		) {
			flashLoading ??= promoSource()
				.flashPrograms(Date.now())
				.then((programs) => {
					flashSnapshot = { key, at: Date.now(), programs };
				})
				.catch(() => undefined)
				.finally(() => {
					flashLoading = null;
				});
		}
		const running = enabledPrograms(
			[
				...(flashSnapshot?.key === key ? flashSnapshot.programs : []),
				...(flags.campaigns
					? campaignPrograms(campaignsNow(), campaignCatalog(), Date.now())
					: []),
			],
			flags,
			Date.now(),
		);
		if (!running.length) return items;
		return items.map((p) => ({
			...p,
			variants: p.variants.map((v) => {
				const best = cheapestProgram(running, v.id, v.unitPrice);
				return best
					? {
							...v,
							saleUnitPrice: best.price,
							saleEndsAt: best.program.endsAt,
							saleKind: best.program.campaign
								? ("campaign" as const)
								: ("flash" as const),
						}
					: v;
			}),
		}));
	}
	type ListedProduct = ReturnType<typeof listProducts>[number];
	function product(slug: string) {
		const p = listProducts().find((p) => p.slug === slug);
		if (!p) throw new CommerceError("NOT_FOUND", 404);
		return p;
	}
	const inventory = (variantId: string) => rawInventory(variantId);
	// Stock and sellability of one SKU as Nhanh reports it (status 3 "Ngừng bán" = unavailable).
	function rawInventory(variantId: string) {
		if (nhanh) {
			const v = sourceRead(() => nhanh.sourceVariant(variantId));
			if (!v) throw new CommerceError("VARIANT_UNAVAILABLE", 409);
			return {
				id: variantId,
				color: v.color as string,
				size: v.size as string,
				unitPrice: v.unitPrice,
				available: v.publication === "SELLABLE" ? v.available : 0,
			};
		}
		if (snapshot) {
			const s = snapshot.products
				.flatMap((p) => p.variants)
				.find((v) => v.id === variantId);
			if (!s) throw new CommerceError("VARIANT_UNAVAILABLE", 409);
			return {
				id: variantId,
				color: s.color,
				size: s.size,
				unitPrice: snapshotPrice(s),
				available: s.available,
			};
		}
		const v = products
			.flatMap((p) => p.variants)
			.find((v) => v.id === variantId);
		if (!v) throw new CommerceError("VARIANT_UNAVAILABLE", 409);
		return {
			...structuredClone(v),
			unitPrice: config.fixturePrices?.[variantId] ?? v.unitPrice,
			available: config.fixtureStock?.[variantId] ?? v.available,
		};
	}
	// Owner 11/11: only the carriers staff turned on in the admin, the "Chọn sẵn" one marked for checkout.
	function offerCarriers(records: ShippingRecord[]): ShippingRecord[] {
		const result = applyCarrierSettings(
			records.map((r) => ({ ...r, carrierId: r.carrier?.id ?? 0 })),
			readCarrierSettings(config.dataDir),
		);
		if (result.fallback)
			warnCarrierFallback(result.options[0]?.option.carrierName);
		return result.options.map(({ carrierId: _id, preferred, ...r }) =>
			preferred ? { ...r, option: { ...r.option, preferred: true } } : r,
		);
	}
	function readProduct(p: Product) {
		const result = publicProduct(p);
		return {
			...result,
			variants: result.variants.map((v) => rawInventory(v.id)),
		};
	}
	// checkStock false: CRM quotes and orders, where the CRM itself decides stock (the copy only says in/low/out).
	function priced(lines: z.infer<typeof lineSchema>[], checkStock = true) {
		const merged = new Map<string, number>();
		for (const l of lines)
			merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + l.quantity);
		return [...merged].map(([variantId, quantity]) => {
			const variant = inventory(variantId);
			// No price yet in Nhanh (0 ₫): not for sale, whatever the page sent (owner 04/11).
			if (variant.unitPrice <= 0)
				throw new CommerceError("VARIANT_UNAVAILABLE", 409);
			if (checkStock && quantity > variant.available)
				throw new CommerceError("INSUFFICIENT_AVAILABLE", 409);
			return {
				variantId,
				quantity,
				unitPrice: variant.unitPrice,
				lineTotal: quantity * variant.unitPrice,
			};
		});
	}
	function validateRecipient(recipient: Pick<Recipient, "cityId" | "wardId">) {
		if (nhanh) {
			if (
				!sourceRead(() =>
					nhanh.validLocation(recipient.cityId, recipient.wardId),
				)
			)
				throw new CommerceError("INVALID_INPUT");
			return;
		}
		if (
			!locations.some(
				(l) => l.id === recipient.wardId && l.parentId === recipient.cityId,
			)
		)
			throw new CommerceError("INVALID_INPUT");
	}
	// An option stays valid while the cart and the destination are unchanged; name/phone/street do not change the fee.
	function shippingFingerprint(
		lines: PricedLine[],
		recipient: Pick<Recipient, "cityId" | "wardId" | "locationVersion">,
	) {
		return sha(
			JSON.stringify({
				lines: [...lines].sort((a, b) =>
					a.variantId.localeCompare(b.variantId),
				),
				destination: {
					cityId: recipient.cityId,
					wardId: recipient.wardId,
					locationVersion: recipient.locationVersion,
				},
			}),
		);
	}
	function freeShipThreshold() {
		if (config.freeShipThreshold !== undefined) return config.freeShipThreshold;
		return nhanh?.freeShipThreshold ?? envFreeShipThreshold();
	}
	const applyFree = (fee: number, merchandise: number) => {
		const threshold = freeShipThreshold();
		return threshold !== null && merchandise >= threshold ? 0 : fee;
	};
	const discountOf = (q: Quote) =>
		q.lines.reduce((s, l) => s + (l.discount ?? 0), 0);
	const promoSource = () => (nhanh ? nhanh.promotions : promotionSource());
	// One pricing path for options, quote and submit: flash price → voucher → points (shared engine, spec 22).
	async function promote(
		lines: PricedLine[],
		input: { couponCode?: string; usePoints?: number; mobile?: string },
		// Checkout re-reads the coupon past the short lookup cache.
		options: { freshCoupon?: boolean } = {},
	) {
		const flags = flagsNow();
		const now = Date.now();
		const source = promoSource();
		const code = input.couponCode?.trim().toUpperCase();
		let lookupFailed = false;
		const snapshot = flags.campaigns ? campaignsNow() : undefined;
		const [crmFlash, coupon] = await Promise.all([
			flags.flash
				? sourceAsync(() => source.flashPrograms(now))
				: Promise.resolve([]),
			flags.voucher && code
				? source
						.coupon(code, { fresh: options.freshCoupon })
						.catch((): Coupon | undefined => {
							lookupFailed = true;
							return undefined;
						})
				: Promise.resolve(undefined),
		]);
		// Website orders already holding a use of this code, so the quote and the voucher preview say USED_UP exactly
		// when checkout would refuse; checkout counts again inside its own transaction.
		const localUses = coupon
			? store.transaction((repo) => repo.couponUses(coupon.code))
			: 0;
		// A birthday gift code is the customer's own: only an order sent to the phone it was given to may use it. The
		// voucher box (no phone yet) shows the discount; the quote and checkout carry the phone and decide.
		const giftPhone = coupon
			? giftOwner(coupon.code, config.dataDir)
			: undefined;
		const otherPhone =
			!!giftPhone && !!input.mobile && input.mobile !== giftPhone;
		const catalog = snapshot ? campaignCatalog() : [];
		const programsAt = (campaigns: typeof snapshot, at: number) => [
			...crmFlash,
			...(campaigns ? campaignPrograms(campaigns, catalog, at) : []),
		];
		const flash = programsAt(snapshot, now);
		// What decides this cart's prices: the winning offer per line, nothing else. A staff edit to another
		// campaign, or a price change on a product not in the cart, must not force every open checkout to requote.
		const fingerprint = (campaigns: typeof snapshot, at: number) => {
			const running = enabledPrograms(programsAt(campaigns, at), flags, at);
			return sha(
				JSON.stringify(
					lines.map((l) => {
						const best = cheapestProgram(running, l.variantId, l.unitPrice);
						return [
							l.variantId,
							best?.program.id ?? null,
							best?.program.campaign?.revision ?? null,
							best?.price ?? l.unitPrice,
						];
					}),
				),
			);
		};
		const pricingFingerprint = fingerprint(snapshot, now);
		// The quote lasts until an offer covering one of these lines starts or ends (campaigns not yet
		// running included); offers on other products do not shorten it.
		const boundary = Math.min(
			...[
				...crmFlash.filter((p) => lines.some((l) => l.variantId in p.prices)),
				...(snapshot ? campaignWindows(snapshot, catalog, now) : []).filter(
					(w) => lines.some((l) => w.variantIds.has(l.variantId)),
				),
			]
				.flatMap((p) => [Date.parse(p.startsAt), Date.parse(p.endsAt)])
				.filter((t) => t > now),
			...(coupon
				? [Date.parse(coupon.startsAt), Date.parse(coupon.endsAt)].filter(
						(t) => t > now,
					)
				: []),
		);
		const codes = new Map(
			listProducts().flatMap((p) =>
				p.variants.map((v) => [v.id, p.code] as const),
			),
		);
		const r = applyPromotions(
			{
				lines: lines.map((l) => ({
					variantId: l.variantId,
					productCode: codes.get(l.variantId),
					unitPrice: l.unitPrice,
					quantity: l.quantity,
				})),
				...(code ? { couponCode: code } : {}),
				...(input.usePoints ? { usePoints: input.usePoints } : {}),
			},
			{
				now,
				flags,
				flash,
				findCoupon: (c) =>
					coupon && !otherPhone && coupon.code === c ? coupon : undefined,
				localUses: () => localUses,
			},
		);
		const out: PricedLine[] = r.lines.map((l) => {
			const discount = l.couponDiscount + l.pointsDiscount;
			return {
				variantId: l.variantId,
				quantity: l.quantity,
				unitPrice: l.unitPrice,
				lineTotal: l.unitPrice * l.quantity,
				...(l.listPrice !== l.unitPrice ? { listPrice: l.listPrice } : {}),
				...(discount ? { discount } : {}),
				...(l.campaign
					? { campaign: l.campaign, flashProgramId: l.flashProgramId }
					: {}),
			};
		});
		const touched =
			!!code || !!input.usePoints || out.some((l) => l.listPrice !== undefined);
		const promotion: QuotePromotion | undefined = touched
			? {
					...(code ? { couponCode: code } : {}),
					...(input.usePoints ? { usePoints: input.usePoints } : {}),
					merchandiseBeforeDiscounts: r.merchandiseBeforeDiscounts,
					...(r.coupon ? { coupon: r.coupon } : {}),
					...(r.couponError
						? {
								couponError: otherPhone
									? "OTHER_PHONE"
									: lookupFailed && r.couponError === "NOT_FOUND"
										? "UNAVAILABLE"
										: r.couponError,
							}
						: {}),
					...(r.points ? { points: r.points } : {}),
					...(r.pointsError ? { pointsError: r.pointsError } : {}),
				}
			: undefined;
		return {
			lines: out,
			merchandiseTotal: r.merchandiseTotal,
			promotion,
			priceValidUntil: Number.isFinite(boundary)
				? new Date(
						Math.min(
							boundary,
							r.priceValidUntil ? Date.parse(r.priceValidUntil) : Infinity,
						),
					).toISOString()
				: r.priceValidUntil,
			...(snapshot
				? {
						campaignRevision: snapshot.revision,
						pricingFingerprint,
					}
				: {}),
			baseFingerprint: JSON.stringify(lines),
			// The coupon as read for this pricing; its usage is checked again against the ledger at commit.
			...(coupon && r.coupon && !otherPhone ? { coupon } : {}),
			// Called inside the order's SQLite transaction: campaigns are re-read there, so a campaign paused or
			// edited after the quote was priced is caught before the order is accepted.
			validAtCommit: () =>
				JSON.stringify(flagsNow()) === JSON.stringify(flags) &&
				fingerprint(snapshot && campaignsNow(), Date.now()) ===
					pricingFingerprint &&
				Date.now() < boundary,
		};
	}
	// Re-price a stored quote before submit (async part kept outside SQLite transactions).
	async function freshFor(owner: string, quoteId: string) {
		const record = store.transaction((repo) =>
			repo.get("quotes", quoteId, owner),
		);
		if (!record) return undefined;
		try {
			const q = record.quote;
			const base = priced(
				q.lines.map(({ variantId, quantity }) => ({ variantId, quantity })),
			);
			return await promote(
				base,
				{
					couponCode: q.promotion?.couponCode,
					usePoints: q.promotion?.usePoints,
					mobile: q.recipient.mobile,
				},
				{ freshCoupon: true },
			);
		} catch (e) {
			if (e instanceof CommerceError) return undefined;
			throw e;
		}
	}
	// Overlay the read-only Nhanh projection (webhook/order list) onto the website's order snapshot.
	function projectOrder(order: Order): Order {
		const p =
			nhanh && order.source === "nhanh"
				? nhanh.orderProjection(order.publicRef)
				: null;
		if (!p) return order;
		const status = p.status as PublicOrderStatus;
		return {
			...order,
			status,
			shipmentStatus: shipmentFor(status),
			...(p.carrierName || p.carrierCode
				? { carrier: { name: p.carrierName, code: p.carrierCode } }
				: {}),
			// Projections stored before the https rule may still hold another scheme.
			...(httpsUrl(p.trackingUrl)
				? { trackingUrl: httpsUrl(p.trackingUrl) as string }
				: {}),
			...(p.deliveredAt ? { deliveredAt: p.deliveredAt } : {}),
			...(p.sourceUpdatedAt
				? { statusUpdatedAt: new Date(p.sourceUpdatedAt * 1000).toISOString() }
				: {}),
			...(p.partialReturnAt ? { partialReturn: true as const } : {}),
		};
	}
	type Repo = Parameters<Parameters<typeof store.transaction>[0]>[0];
	// quotes, shipping and order_lookup_failures would otherwise grow forever; cleared on a write, at most hourly.
	function purgeSometimes(repo: Repo, now = Date.now()) {
		if (now - (lastPurge.get(config.dataDir) ?? 0) < 3600_000) return;
		lastPurge.set(config.dataDir, now);
		repo.purgeExpired(now);
	}
	// Same checks for fixture and source checkout: the quote, prices, stock and chosen service are still current.
	function submittable(
		repo: Repo,
		body: z.infer<typeof checkoutInput>,
		owner: string,
		fresh: Awaited<ReturnType<typeof promote>> | undefined,
	) {
		const record = repo.get("quotes", body.quoteId, owner);
		if (!record) throw new CommerceError("NOT_FOUND", 404);
		const q = record.quote;
		if (
			q.version !== body.quoteVersion ||
			Date.parse(q.expiresAt) <= Date.now()
		)
			throw new CommerceError("REQUOTE_REQUIRED", 409);
		if (
			!q.shipping ||
			q.shippingFee.state !== "QUOTED" ||
			q.payableTotal === null
		)
			throw new CommerceError("SHIPPING_REQUIRED", 409);
		const current = priced(
			q.lines.map(({ variantId, quantity }) => ({ variantId, quantity })),
		);
		// Prices, flash windows, voucher validity and points must still give exactly the quoted lines/total.
		if (
			!fresh ||
			!fresh.validAtCommit() ||
			fresh.baseFingerprint !== JSON.stringify(current) ||
			q.pricingFingerprint !== fresh.pricingFingerprint ||
			JSON.stringify(fresh.lines) !== JSON.stringify(q.lines) ||
			fresh.merchandiseTotal !== q.merchandiseTotal
		)
			throw new CommerceError("REQUOTE_REQUIRED", 409);
		const shipment = repo.get("shipping", q.shipping.ref, owner);
		if (
			config.fixtureShippingUnavailable ||
			!shipment?.carrier ||
			shipment.fingerprint !== shippingFingerprint(current, q.recipient) ||
			Date.parse(shipment.option.expiresAt) <= Date.now() ||
			applyFree(
				shipment.fullFee ?? shipment.option.customerFee,
				fresh.merchandiseTotal,
			) !== q.shippingFee.amount
		)
			throw new CommerceError("REQUOTE_REQUIRED", 409);
		// Voucher usage is enforced here, inside the transaction that creates the order intent (BEGIN IMMEDIATE, so
		// one checkout at a time across processes): of two checkouts racing for a code's last use, the second sees
		// the first one's ledger row and is sent back to requote, where the code shows USED_UP.
		const code = q.promotion?.coupon?.code;
		if (
			code &&
			(!fresh.coupon ||
				fresh.coupon.code !== code ||
				couponRemaining(fresh.coupon, repo.couponUses(code)) <= 0)
		)
			throw new CommerceError("REQUOTE_REQUIRED", 409);
		return { q, shipment };
	}
	function accept(
		row: Store["intents"][string],
		key: string,
		created: { sourceOrderId: number },
	) {
		return store.transaction((repo) => {
			const order = repo.get("orders", row.sourceOrderRef, row.owner);
			if (order) {
				order.order.pendingSource = false;
				order.order.sourceOrderId = created.sourceOrderId;
				repo.put("orders", row.sourceOrderRef, order);
			}
			row.result = {
				...row.result,
				status: "ACCEPTED",
				orderRef: row.sourceOrderRef,
			};
			repo.put("intents", key, row);
			// A birthday gift used on this order: noted so the gift run marks it used in Nhanh too.
			const code = repo.couponFor(key);
			if (code) markGiftUsed(code, row.sourceOrderRef, config.dataDir);
			return row.result;
		});
	}
	// Two phases: persist intent + appOrderId, call order/add outside any SQLite transaction, then record the result.
	async function checkoutNhanh(
		source: ReturnType<typeof openNhanh>,
		owner: string,
		body: z.infer<typeof checkoutInput>,
		key: string,
		fingerprint: string,
		customerId?: string,
	) {
		// A retry of an order already started (same key or same content) resumes it: no new stock check or lock. The
		// replay is decided before asking Nhanh, so STOCK_CHECK_UNAVAILABLE and CHECKOUT_BUSY always mean that no
		// order was started and the shopper may simply try again.
		const replay = store.transaction(
			(repo) =>
				!!(
					repo.get("intents", key, owner) ??
					repo.findIntent(owner, "fingerprint", fingerprint)
				),
		);
		if (replay)
			return createNhanhOrder(
				source,
				owner,
				body,
				key,
				fingerprint,
				undefined,
				customerId,
			);
		if (body.resumeOnly) throw new CommerceError("NOT_STARTED", 409);
		const fresh = await freshForLive(source, owner, body.quoteId);
		const lines = fresh?.lines ?? [];
		if (!lines.length)
			return createNhanhOrder(
				source,
				owner,
				body,
				key,
				fingerprint,
				fresh,
				customerId,
			);
		// New order: hold its variants so a concurrent checkout for the same items waits, confirm the stock live in
		// Nhanh, and release only after order/add (Nhanh then holds the stock itself, so the next check is exact).
		return withStockLock(
			lines.map((l) => l.variantId),
			async () => {
				await confirmLiveStock(source, lines);
				return createNhanhOrder(
					source,
					owner,
					body,
					key,
					fingerprint,
					fresh,
					customerId,
				);
			},
		);
	}

	// The snapshot may be behind Nhanh in both directions. If it says "not enough", ask Nhanh before refusing:
	// restocked items must stay orderable (the live answer also corrects the snapshot for everyone).
	async function freshForLive(
		source: ReturnType<typeof openNhanh>,
		owner: string,
		quoteId: string,
	) {
		const fresh = await freshFor(owner, quoteId);
		if (fresh) return fresh;
		// freshFor gives undefined when the quote no longer prices (stock, price, promotion). Refresh the quoted
		// variants from Nhanh once and retry, so a stale "not enough" never blocks a sale Nhanh can fill.
		const quoted = store.transaction((repo) =>
			repo.get("quotes", quoteId, owner),
		)?.quote.lines;
		if (!quoted?.length) return fresh;
		try {
			await source.liveAvailable(quoted.map((l) => l.variantId));
		} catch {
			throw new CommerceError("STOCK_CHECK_UNAVAILABLE", 503);
		}
		return freshFor(owner, quoteId);
	}

	async function withStockLock<T>(variantIds: string[], fn: () => Promise<T>) {
		const holder = randomUUID();
		const ids = [...new Set(variantIds)].sort();
		const deadline = Date.now() + 10_000;
		for (;;) {
			let locked = false;
			try {
				locked = store.transaction((repo) =>
					repo.tryLockStock(ids, holder, 30_000),
				);
			} catch {
				locked = false; // another process is writing; try again
			}
			if (locked) break;
			if (Date.now() > deadline) throw new CommerceError("CHECKOUT_BUSY", 503);
			await new Promise((r) => setTimeout(r, 50));
		}
		try {
			return await fn();
		} finally {
			store.transaction((repo) => repo.unlockStock(holder));
		}
	}

	async function confirmLiveStock(
		source: ReturnType<typeof openNhanh>,
		lines: { variantId: string; quantity: number }[],
	) {
		let live: Map<string, number>;
		try {
			live = await source.liveAvailable(lines.map((l) => l.variantId));
		} catch {
			// Fail closed: without a confirmed count no order is sent (Nhanh is needed for order/add anyway).
			throw new CommerceError("STOCK_CHECK_UNAVAILABLE", 503);
		}
		if (lines.some((l) => (live.get(l.variantId) ?? 0) < l.quantity))
			throw new CommerceError("INSUFFICIENT_AVAILABLE", 409);
	}

	async function createNhanhOrder(
		source: ReturnType<typeof openNhanh>,
		owner: string,
		body: z.infer<typeof checkoutInput>,
		key: string,
		fingerprint: string,
		fresh: Awaited<ReturnType<typeof freshFor>>,
		customerId?: string,
	) {
		const prepared = store.transaction((repo) => {
			const old =
				repo.get("intents", key, owner) ??
				repo.findIntent(owner, "fingerprint", fingerprint);
			if (old) {
				if (old.fingerprint !== fingerprint)
					throw new CommerceError("IDEMPOTENCY_CONFLICT", 409);
				const order = repo.get("orders", old.sourceOrderRef, old.owner);
				if (!order || (order.customerId && order.customerId !== customerId))
					throw new CommerceError("NOT_FOUND", 404);
				return { row: old, existing: true };
			}
			assertCheckoutOpen();
			const { q, shipment } = submittable(repo, body, owner, fresh);
			// Points redemption in Nhanh (payment.usedPoints) is not verified against double discounting yet.
			if (q.promotion?.points)
				throw new CommerceError("INTEGRATION_REVIEW", 503);
			const publicRef = "ELIMAZ-" + randomUUID();
			const payload = toNhanhOrder(
				{
					externalRef: publicRef,
					recipient: q.recipient,
					...(q.receiver ? { receiver: q.receiver } : {}),
					lines: q.lines.map((l) => ({
						sourceVariantId: Number(l.variantId.slice(VARIANT_PREFIX.length)),
						quantity: l.quantity,
						unitPrice: l.unitPrice,
					})),
					...(q.note ? { note: q.note } : {}),
					// Whole-order voucher amount; Nhanh splits it across lines (docs order/add payment.discountAmount).
					...(discountOf(q) ? { orderDiscount: discountOf(q) } : {}),
					...(q.promotion?.coupon
						? { couponCode: q.promotion.coupon.code }
						: {}),
					...(q.invoice ? { invoice: q.invoice } : {}),
					...(campaignNote(q.lines)
						? { priceNote: campaignNote(q.lines) }
						: {}),
					carrier: {
						...(shipment.carrier as NonNullable<ShippingRecord["carrier"]>),
						customerShipFee:
							q.shippingFee.state === "QUOTED" ? q.shippingFee.amount : 0,
					},
				},
				{
					depotId: source.depotId,
					sourceName: source.sourceName,
					testOrderNote: source.testOrderNote,
				},
			);
			const row: Store["intents"][string] = {
				owner,
				fingerprint,
				sourceOrderRef: publicRef,
				result: {
					status: "PROCESSING",
					intentRef: "INTENT-" + randomUUID(),
					source: "nhanh",
				},
				nhanh: { appOrderId: publicRef, createdAt: Date.now(), payload },
			};
			// Same transaction as the checks above: the use is held from the moment the order exists.
			if (q.promotion?.coupon)
				repo.recordCouponUse(q.promotion.coupon.code, key, publicRef);
			repo.put("orders", publicRef, {
				owner,
				...(customerId ? { customerId } : {}),
				order: {
					recipient: q.recipient,
					...(q.receiver ? { receiver: q.receiver } : {}),
					...(q.note ? { note: q.note } : {}),
					publicRef,
					status: "AwaitingConfirmation",
					paymentStatus: "NOT_COLLECTED",
					shipmentStatus: "NOT_SENT",
					lines: q.lines,
					...(q.campaignRevision !== undefined
						? {
								campaignRevision: q.campaignRevision,
								pricingFingerprint: q.pricingFingerprint,
							}
						: {}),
					shippingFee: q.shippingFee,
					shipping: q.shipping,
					merchandiseTotal: q.merchandiseTotal,
					payableTotal: q.payableTotal,
					createdAt: new Date().toISOString(),
					source: "nhanh",
					pendingSource: true,
				},
			});
			repo.put("intents", key, row);
			return { row, existing: false };
		});
		if (prepared.existing) {
			return prepared.row.result.status === "ACCEPTED"
				? prepared.row.result
				: recoverNhanh(source, prepared.row, key, customerId);
		}
		const result = await sendNhanh(source, prepared.row, key);
		if (result.status === "ACCEPTED") notifyNewOrder(prepared.row);
		return result;
	}
	// New web order → Sale Telegram group (no-op unless configured).
	function notifyNewOrder(row: Store["intents"][string]) {
		const order = store.transaction((repo) =>
			repo.get("orders", row.sourceOrderRef, row.owner),
		)?.order;
		if (!order) return;
		const all = listProducts();
		const lines = order.lines.map((l) => {
			const product = all.find((p) =>
				p.variants.some((v) => v.id === l.variantId),
			);
			const variant = product?.variants.find((v) => v.id === l.variantId);
			return `• ${product?.name ?? l.variantId}${variant ? ` (${[variant.color, variant.size].filter(Boolean).join(" / ")})` : ""} × ${l.quantity} — ${vnd(l.lineTotal)}`;
		});
		const fee =
			order.shippingFee.state === "QUOTED"
				? vnd(order.shippingFee.amount)
				: "chờ xác nhận";
		void notifyStaff(
			[
				`🛍 Đơn web mới ${order.publicRef}`,
				row.crm
					? `Đã vào CRM${row.crm.code ? ` (mã ${row.crm.code})` : ""}${row.crm.priceReview ? " · cần kiểm giá" : ""}`
					: row.nhanh?.dryRun
						? "(chạy thử, chưa gửi Nhanh)"
						: "Đã tạo trên Nhanh",
				"",
				`Khách: ${order.recipient?.name ?? ""} · ${order.recipient?.mobile ?? ""}`,
				...(order.receiver
					? [`Người nhận: ${order.receiver.name} · ${order.receiver.mobile}`]
					: []),
				...lines,
				`Phí giao: ${fee}${order.shipping ? ` · ${order.shipping.carrierName}` : ""}`,
				`Tổng: ${order.payableTotal === null ? "chờ xác nhận" : vnd(order.payableTotal)}`,
				...(order.note ? [`Ghi chú: ${order.note}`] : []),
			].join("\n"),
		);
	}
	// Dry run: keep the exact order/add body plus a readable summary to compare with the CRM by hand.
	function saveDryRun(row: Store["intents"][string], key: string) {
		const order = store.transaction((repo) =>
			repo.get("orders", row.sourceOrderRef, row.owner),
		)?.order;
		const all = listProducts();
		const lines = (order?.lines ?? []).map((l) => {
			const product = all.find((p) =>
				p.variants.some((v) => v.id === l.variantId),
			);
			const variant = product?.variants.find((v) => v.id === l.variantId);
			return {
				nhanhProductId: Number(l.variantId.slice(VARIANT_PREFIX.length)),
				name: product?.name ?? null,
				code: product?.code ?? null,
				color: variant?.color ?? null,
				size: variant?.size ?? null,
				quantity: l.quantity,
				unitPrice: l.unitPrice,
				...(l.listPrice !== undefined ? { listPrice: l.listPrice } : {}),
				lineTotal: l.lineTotal,
				...(l.discount ? { discount: l.discount } : {}),
			};
		});
		const dir = join(config.dataDir, "nhanh-dry-run");
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		const file = join(dir, row.sourceOrderRef + ".json");
		writeFileSync(
			file,
			JSON.stringify(
				{
					appOrderId: row.sourceOrderRef,
					createdAt: new Date(row.nhanh?.createdAt ?? Date.now()).toISOString(),
					sentToNhanh: false,
					endpoint: "POST /v3.0/order/add",
					summary: order
						? {
								recipient: order.recipient,
								receiver: order.receiver ?? null,
								note: order.note ?? null,
								lines,
								merchandiseTotal: order.merchandiseTotal,
								shippingFee: order.shippingFee,
								shipping: order.shipping ?? null,
								payableTotal: order.payableTotal,
							}
						: null,
					payload: row.nhanh?.payload,
				},
				null,
				2,
			),
			{ mode: 0o600 },
		);
		if (row.nhanh) row.nhanh.dryRun = true;
		// A dry run never reaches Nhanh, so it does not keep a voucher use.
		store.transaction((repo) => repo.releaseCouponUse(key));
		return accept(row, key, { sourceOrderId: 0 });
	}
	async function sendNhanh(
		source: ReturnType<typeof openNhanh>,
		row: Store["intents"][string],
		key: string,
	) {
		if (source.dryRunOrders) return saveDryRun(row, key);
		try {
			const created = await source.createOrder(row.nhanh?.payload);
			return accept(row, key, created);
		} catch (e) {
			if (e instanceof NhanhUnknownOutcome) return row.result; // stays PROCESSING; recover with the same appOrderId
			const code = e instanceof NhanhError ? e.code : "INTERNAL_ERROR";
			// Nhanh refused it, so no order exists: the voucher use goes back. An unknown outcome (above) keeps it.
			store.transaction((repo) => {
				if (row.nhanh) row.nhanh.failed = code;
				repo.put("intents", key, row);
				repo.releaseCouponUse(key);
			});
			throw rejected(code);
		}
	}
	async function recoverNhanh(
		source: ReturnType<typeof openNhanh>,
		row: Store["intents"][string],
		key: string,
		customerId?: string,
	) {
		void customerId;
		if (!row.nhanh) throw new CommerceError("NOT_FOUND", 404);
		// An order sent to Nhanh before the switch to the CRM stays as it is: no lookup, no resend (it keeps its one
		// resend for Nhanh), no alert. Staff settle it in Nhanh.
		if (row.nhanh.failed) throw rejected(row.nhanh.failed);
		if (config.mode === "crm") return row.result;
		const found =
			source.orderProjection(row.nhanh.appOrderId) ??
			(await sourceAsync(() =>
				source.findOrder(row.nhanh!.appOrderId, row.nhanh!.createdAt),
			).catch(() => null));
		if (found) return accept(row, key, { sourceOrderId: found.sourceOrderId });
		// Not visible yet: resend ONCE with the SAME appOrderId (Nhanh blocks duplicates by appId + appOrderId).
		// After that only order/list or staff review settle it, so a flaky Nhanh is never hammered with copies.
		if (Date.now() - row.nhanh.createdAt < 120000 || row.nhanh.resentAt)
			return row.result;
		store.transaction((repo) => {
			if (row.nhanh) row.nhanh.resentAt = Date.now();
			repo.put("intents", key, row);
		});
		try {
			return accept(row, key, await source.createOrder(row.nhanh.payload));
		} catch {
			return row.result;
		}
	}
	// Nhanh refused order/add outright, so nothing exists under this appOrderId. The refusal stays on the intent; the
	// shopper gets a code that says so and starts again from a new quote (a new key), never the same one forever.
	function rejected(code: string) {
		if (code === "ERR_INVALID_FORM_FIELDS")
			return new CommerceError("REQUOTE_REQUIRED", 409);
		return new CommerceError("ORDER_NOT_CREATED", 503);
	}
	// ---------------------------------------------------------------------------------------------------------------
	// Orders through the CRM (Task 212). Prices are the CRM's: the quote asks webQuote with the copy's list prices as
	// quotedUnitPrice (only to spot a change) and shows what the CRM answers. The browser never sends an amount.

	function crmOnly() {
		if (!crm) throw new CommerceError("CRM_UNAVAILABLE", 503);
		return crm;
	}
	const toWebsiteVariant = (uuid: string) => CRM_VARIANT + uuid;
	/**
	 * Shipping options in crm mode (Task 214, Task 492): every option the CRM gives for this parcel, in its order — its
	 * preferred carrier first (ticked), then the cheapest; the shop's fallback fee when no carrier answered [WB01].
	 * The shopper's pick goes back to the CRM with the quote and the order (shippingChoice, CRM Task 490), so the
	 * order carries the carrier and fee the shopper chose and the CRM checks them. The website's own carrier settings
	 * do not apply (the CRM keeps them). Free shipping stays the website's threshold, as with Nhanh. No answer from the CRM (503 retry_later when
	 * every carrier failed and the shop has no fallback fee, or the CRM down) → 503, which checkout already shows as
	 * "Chưa tải được dịch vụ và phí giao… Thử lại" (QĐ19); an empty list → "Chưa có dịch vụ giao phù hợp".
	 */
	async function shippingOptionsCrm(
		owner: string,
		recipient: z.infer<typeof destinationSchema>,
		lines: PricedLine[],
		shown: number,
	) {
		const c = crmOnly();
		const place = c.locationCode(recipient.cityId, recipient.wardId);
		if (!place) throw new CommerceError("INVALID_INPUT");
		const weight = lines.reduce(
			(n, l) =>
				n +
				(sourceRead(() => crmLive?.sourceVariant(l.variantId))?.weightGrams ||
					500) *
					l.quantity,
			0,
		);
		// Past what the CRM quotes (contract limits): no option, the shopper is pointed to ELIMAZ (a fee is never guessed).
		if (weight > MAX_WEIGHT_GRAMS || shown > MAX_VALUE) {
			console.error("[crm] shipping parcel over the quote limits");
			return {
				options: [],
				expiresAt: new Date(Date.now() + 10 * 60000).toISOString(),
			};
		}
		let choices: CrmShipChoice[];
		const quoteBody: CrmShipQuoteBody = {
			provinceCode: place.provinceCode,
			wardCode: place.wardCode,
			weightGrams: weight,
			value: shown,
			cod: shown,
		};
		try {
			choices = await c.shipping.quote(quoteBody);
		} catch (e) {
			if (e instanceof CrmShippingError) {
				console.error("[crm] shipping quote", e.reason);
				throw new CommerceError("CRM_UNAVAILABLE", 503);
			}
			throw e;
		}
		const fingerprint = shippingFingerprint(lines, recipient);
		const expiresAt = new Date(Date.now() + 10 * 60000).toISOString();
		const records: ShippingRecord[] = choices.map((choice) => {
			const fee = applyFree(choice.customerFee, shown);
			return {
				owner,
				fingerprint,
				option: {
					ref: randomUUID(),
					carrierName: choice.carrierName,
					serviceName: choice.serviceName,
					customerFee: fee,
					...(fee < choice.customerFee ? { fullFee: choice.customerFee } : {}),
					...(choice.preferred ? { preferred: true as const } : {}),
					expiresAt,
				},
				fullFee: choice.customerFee,
				crm: choice.crm,
				crmQuote: quoteBody,
			};
		});
		store.transaction((repo) => {
			purgeSometimes(repo);
			for (const row of records) repo.put("shipping", row.option.ref, row);
		});
		return { options: records.map((r) => r.option), expiresAt };
	}
	/**
	 * The voucher box in crm mode (Task 213): the CRM's word on the code (webQuote, nothing written), never the
	 * website's own coupon data. A birthday code checked before the buyer's phone is known (the gift link opens the
	 * checkout) is shown from the gift the website sent (crmGiftHint); the quote with the phone decides.
	 */
	async function previewCrm(
		input: {
			lines: { variantId: string; quantity: number }[];
			couponCode: string;
			mobile?: string;
		},
		ctx: { clientIp?: string },
	): Promise<{
		coupon?: { code: string; amount: number };
		couponError?: string;
		merchandiseTotal: number;
	}> {
		const c = crmOnly();
		const code = input.couponCode.trim().toUpperCase();
		const lines = input.lines.flatMap((l) => {
			try {
				return priced([l], false);
			} catch (e) {
				if (e instanceof CommerceError) return [];
				throw e;
			}
		});
		const local = lines.reduce((n, l) => n + l.lineTotal, 0);
		const basisLines = lines.flatMap((l) => {
			const uuid = c.variantUuid(l.variantId);
			return uuid
				? [{ variantId: uuid, qty: l.quantity, quotedUnitPrice: l.unitPrice }]
				: [];
		});
		if (!basisLines.length)
			return { couponError: "NO_ELIGIBLE_ITEMS", merchandiseTotal: local };
		const basis: CrmQuoteBasis = {
			lines: basisLines,
			couponCode: code,
			shippingFee: 0,
		};
		const a = await requestQuote(c.client, basis, {
			customerPhone: input.mobile,
			clientIp: ctx.clientIp,
		});
		if (a.kind === "rate_limited") throw new CommerceError("RATE_LIMITED", 429);
		if (a.kind !== "ok") {
			if (a.kind === "refused") console.error("[crm] preview refused", a.error);
			return { couponError: "UNAVAILABLE", merchandiseTotal: local };
		}
		let m: ReturnType<typeof mapCrmQuote>;
		try {
			m = mapCrmQuote(a.quote, basis, toWebsiteVariant);
		} catch (e) {
			if (!(e instanceof CrmQuoteMismatch)) throw e;
			console.error("[crm] preview mismatch", e.reason);
			return { couponError: "UNAVAILABLE", merchandiseTotal: local };
		}
		if (a.quote.coupon?.applied && m.couponDiscount > 0)
			return {
				coupon: { code, amount: m.couponDiscount },
				merchandiseTotal: m.merchandiseTotal,
			};
		if (a.quote.coupon?.applied)
			return {
				couponError: "NO_ELIGIBLE_ITEMS",
				merchandiseTotal: m.merchandiseTotal,
			};
		const reason = a.quote.coupon?.reason;
		if (reason === "bound_other" && !input.mobile) {
			const gift = crmGiftHint(code, config.dataDir, Date.now());
			const before = m.merchandiseTotal;
			if (gift)
				return before >= gift.minOrder
					? {
							coupon: { code, amount: Math.min(gift.amount, before) },
							merchandiseTotal: before,
						}
					: { couponError: "MIN_ORDER", merchandiseTotal: before };
		}
		return {
			couponError: couponErrorOf(reason),
			merchandiseTotal: m.merchandiseTotal,
		};
	}
	async function quoteCrm(
		owner: string,
		body: z.infer<typeof quoteInput>,
		ctx: { clientIp?: string },
	): Promise<Quote> {
		const c = crmOnly();
		// The CRM decides stock (a line it cannot fill comes back with a problem); prices here are only "what the page
		// showed", for the CRM to flag a change.
		const lines = priced(body.lines, false);
		const shipment = body.shippingOptionRef
			? store.transaction((repo) =>
					repo.get("shipping", body.shippingOptionRef as string, owner),
				)
			: undefined;
		if (
			body.shippingOptionRef &&
			(!shipment ||
				shipment.fingerprint !== shippingFingerprint(lines, body.recipient) ||
				Date.parse(shipment.option.expiresAt) <= Date.now())
		)
			throw new CommerceError("SHIPPING_OPTION_INVALID", 409);
		const fullFee = shipment
			? (shipment.fullFee ?? shipment.option.customerFee)
			: null;
		// Task 492: the shopper's pick, checked by the CRM against its own quote (absent on a record from before).
		const shippingChoice =
			shipment?.crm && shipment.crmQuote && fullFee !== null
				? shippingChoiceOf(shipment.crm, fullFee, shipment.crmQuote)
				: undefined;
		const code = body.couponCode?.trim().toUpperCase();
		const basisLines = lines.map((l) => {
			const uuid = c.variantUuid(l.variantId);
			if (!uuid) throw new CommerceError("VARIANT_UNAVAILABLE", 409);
			return {
				variantId: uuid,
				qty: l.quantity,
				quotedUnitPrice: l.unitPrice,
			};
		});
		const who = {
			customerPhone: body.recipient.mobile,
			clientIp: ctx.clientIp,
		};
		// First guess of the fee: free shipping judged on the copy's prices; corrected below on the CRM's numbers.
		let basis: CrmQuoteBasis = {
			lines: basisLines,
			...(code ? { couponCode: code } : {}),
			...(shippingChoice ? { shippingChoice } : {}),
			shippingFee:
				fullFee === null
					? 0
					: applyFree(
							fullFee,
							lines.reduce((n, l) => n + l.lineTotal, 0),
						),
		};
		let couponError: string | undefined;
		const ask = async () => {
			const a = await requestQuote(c.client, basis, who);
			if (a.kind === "ok") return a.quote;
			if (a.kind === "rate_limited")
				throw new CommerceError("RATE_LIMITED", 429);
			if (a.kind === "refused") {
				console.error("[crm] quote refused", a.error);
				// Task 492: the carrier is gone from the web or its fee moved: the shopper picks again from a fresh list.
				if (SHIPPING_CHOICE_REFUSALS.has(a.error)) {
					dropShipment(owner, body.shippingOptionRef);
					throw new CommerceError("SHIPPING_CHANGED", 409);
				}
				throw new CommerceError("INVALID_INPUT");
			}
			return null;
		};
		try {
			let answer = await ask();
			// A code the CRM did not apply is left out of the order, so the order is priced (and fingerprinted) without
			// it; the shopper still sees why it did not apply.
			if (answer && code && !answer.coupon?.applied) {
				couponError = couponErrorOf(answer.coupon?.reason);
				basis = {
					lines: basis.lines,
					shippingFee: basis.shippingFee,
					...(shippingChoice ? { shippingChoice } : {}),
				};
				answer = await ask();
			}
			if (answer && fullFee !== null) {
				const fee = applyFree(
					fullFee,
					mapCrmQuote(answer, basis, toWebsiteVariant).merchandiseTotal,
				);
				if (fee !== basis.shippingFee) {
					basis = { ...basis, shippingFee: fee };
					answer = await ask();
				}
			}
			if (answer) {
				const m = mapCrmQuote(answer, basis, toWebsiteVariant);
				if (m.problem)
					throw new CommerceError(
						m.problem.problem === "out_of_stock"
							? "INSUFFICIENT_AVAILABLE"
							: "VARIANT_UNAVAILABLE",
						409,
					);
				if (
					fullFee !== null &&
					applyFree(fullFee, m.merchandiseTotal) !== m.shippingFee
				)
					throw new CrmQuoteMismatch("free shipping");
				return saveCrmQuote(owner, body, shipment, {
					lines: m.lines,
					merchandiseTotal: m.merchandiseTotal,
					payableTotal: shipment ? m.grandTotal : null,
					fee: m.shippingFee,
					promotion:
						code || m.lines.some((l) => l.listPrice !== undefined)
							? {
									...(code ? { couponCode: code } : {}),
									merchandiseBeforeDiscounts: m.merchandiseBeforeDiscounts,
									...(basis.couponCode && m.couponDiscount > 0
										? {
												coupon: {
													code: basis.couponCode,
													amount: m.couponDiscount,
												},
											}
										: {}),
									...(couponError ? { couponError } : {}),
								}
							: undefined,
					meta: {
						basis,
						fingerprint: answer.fingerprint,
						grandTotal: m.grandTotal,
					},
				});
			}
		} catch (e) {
			if (e instanceof CrmQuoteMismatch) {
				// Never shown, never ordered: a CRM quote that does not add up is a bug to look at, not a price.
				console.error("[crm] quote mismatch", e.reason);
				throw new CommerceError("CRM_UNAVAILABLE", 503);
			}
			throw e;
		}
		// The CRM did not answer: the copy prices it (no coupon: it cannot be checked), the order goes queued and the
		// CRM re-prices it on arrival (priceReview when it differs, QĐ15) [WB14].
		const local = priced(body.lines);
		const promo = await promote(local, {});
		const fee =
			fullFee === null ? 0 : applyFree(fullFee, promo.merchandiseTotal);
		const localBasis: CrmQuoteBasis = {
			lines: promo.lines.map((l) => ({
				variantId: c.variantUuid(l.variantId) as string,
				qty: l.quantity,
				quotedUnitPrice: l.listPrice ?? l.unitPrice,
			})),
			shippingFee: fee,
			// The queued order still carries the pick: the CRM checks it on arrival (priceReview when it is off).
			...(shippingChoice ? { shippingChoice } : {}),
		};
		return saveCrmQuote(owner, body, shipment, {
			lines: promo.lines,
			merchandiseTotal: promo.merchandiseTotal,
			payableTotal: shipment ? promo.merchandiseTotal + fee : null,
			fee,
			promotion:
				code || promo.promotion
					? {
							...(promo.promotion ?? {
								merchandiseBeforeDiscounts: promo.merchandiseTotal,
							}),
							...(code ? { couponCode: code, couponError: "UNAVAILABLE" } : {}),
						}
					: undefined,
			meta: {
				basis: localBasis,
				grandTotal: promo.merchandiseTotal + fee,
			},
		});
	}
	/** Forgets a shipping option the CRM refused, so it cannot be quoted again (the shopper gets a fresh list). */
	function dropShipment(owner: string, ref: string | undefined) {
		if (!ref) return;
		store.transaction((repo) => {
			if (repo.get("shipping", ref, owner)) repo.remove("shipping", ref);
		});
	}
	function saveCrmQuote(
		owner: string,
		body: z.infer<typeof quoteInput>,
		shipment: ShippingRecord | undefined,
		priced: {
			lines: PricedLine[];
			merchandiseTotal: number;
			payableTotal: number | null;
			fee: number;
			promotion?: QuotePromotion;
			meta: CrmQuoteMeta;
		},
	) {
		const expiry = Date.parse(
			shipment?.option.expiresAt ??
				new Date(Date.now() + 10 * 60000).toISOString(),
		);
		const q: Quote = {
			id: randomUUID(),
			version: 1,
			lines: priced.lines,
			shippingFee: shipment
				? { state: "QUOTED", amount: priced.fee }
				: pendingShippingFee,
			merchandiseTotal: priced.merchandiseTotal,
			payableTotal: priced.payableTotal,
			expiresAt: new Date(expiry).toISOString(),
			currency: "VND",
			recipient: body.recipient,
			...(body.receiver ? { receiver: body.receiver } : {}),
			...(body.note ? { note: body.note } : {}),
			...(shipment
				? { shipping: { ...shipment.option, customerFee: priced.fee } }
				: {}),
			...(priced.promotion || body.usePoints
				? {
						promotion: {
							...(priced.promotion ?? {
								merchandiseBeforeDiscounts: priced.merchandiseTotal,
							}),
							// Points are not part of CRM orders.
							...(body.usePoints
								? { usePoints: body.usePoints, pointsError: "FEATURE_DISABLED" }
								: {}),
						},
					}
				: {}),
		};
		store.transaction((repo) => {
			purgeSometimes(repo);
			repo.put("quotes", q.id, { owner, quote: q, crm: priced.meta });
		});
		return q;
	}

	async function checkoutCrm(
		owner: string,
		body: z.infer<typeof checkoutInput>,
		key: string,
		fingerprint: string,
		customerId: string | undefined,
		ctx: { clientIp?: string },
	) {
		const c = crmOnly();
		// The CRM's pause, for a fast "no" (the CRM checks again when the order arrives: 503 web_orders_paused).
		await c.intake.refresh();
		const prepared = store.transaction((repo) => {
			const old =
				repo.get("intents", key, owner) ??
				repo.findIntent(owner, "fingerprint", fingerprint);
			if (old) {
				if (old.fingerprint !== fingerprint)
					throw new CommerceError("IDEMPOTENCY_CONFLICT", 409);
				const order = repo.get("orders", old.sourceOrderRef, old.owner);
				if (!order || (order.customerId && order.customerId !== customerId))
					throw new CommerceError("NOT_FOUND", 404);
				return { row: old, existing: true as const };
			}
			if (body.resumeOnly) throw new CommerceError("NOT_STARTED", 409);
			assertCheckoutOpen();
			const record = repo.get("quotes", body.quoteId, owner);
			if (!record) throw new CommerceError("NOT_FOUND", 404);
			const q = record.quote;
			if (
				q.version !== body.quoteVersion ||
				Date.parse(q.expiresAt) <= Date.now()
			)
				throw new CommerceError("REQUOTE_REQUIRED", 409);
			if (
				!q.shipping ||
				q.shippingFee.state !== "QUOTED" ||
				q.payableTotal === null
			)
				throw new CommerceError("SHIPPING_REQUIRED", 409);
			// A quote from before the switch to the CRM, or not priced for it: price again.
			const meta = record.crm;
			if (!meta) throw new CommerceError("REQUOTE_REQUIRED", 409);
			const shipment = repo.get("shipping", q.shipping.ref, owner);
			const current = priced(
				q.lines.map(({ variantId, quantity }) => ({ variantId, quantity })),
				false,
			);
			if (
				!shipment ||
				shipment.fingerprint !== shippingFingerprint(current, q.recipient) ||
				Date.parse(shipment.option.expiresAt) <= Date.now() ||
				meta.basis.shippingFee !== q.shippingFee.amount ||
				meta.grandTotal !== q.payableTotal
			)
				throw new CommerceError("REQUOTE_REQUIRED", 409);
			// The quote checked the address against the same copy; a ward the CRM dropped since is an address error
			// (asking for a new quote would only loop).
			const place = c.locationCode(q.recipient.cityId, q.recipient.wardId);
			if (!place) throw new CommerceError("INVALID_INPUT");
			const publicRef = "ELIMAZ-" + randomUUID();
			const to = q.receiver ?? q.recipient;
			const request: CrmOrderRequest = {
				externalRef: publicRef,
				customer: {
					phone: q.recipient.mobile,
					name: q.recipient.name,
					...(customerId && customerId.length <= 64
						? { webAccountId: customerId }
						: {}),
				},
				// "Giao cho người khác nhận": the CRM keeps the buyer (customer) and the receiver (address) apart.
				shipAddress: {
					name: to.name,
					phone: to.mobile,
					line: q.recipient.address,
					provinceCode: place.provinceCode,
					wardCode: place.wardCode,
				},
				lines: meta.basis.lines,
				...(meta.basis.couponCode
					? {
							couponCode: meta.basis.couponCode,
							// Only with a code: the CRM counts wrong codes per IP (Task 482). Kept in the request so every
							// resend is byte-identical.
							...(ctx.clientIp ? { clientIp: ctx.clientIp } : {}),
						}
					: {}),
				shippingFee: meta.basis.shippingFee,
				...(meta.basis.shippingChoice
					? { shippingChoice: meta.basis.shippingChoice }
					: {}),
				quoted: {
					fingerprint: meta.fingerprint ?? "",
					grandTotal: meta.grandTotal,
				},
				// Priced by the copy (CRM did not answer at quote time): the CRM takes it at its own prices (QĐ15).
				submittedVia: meta.fingerprint ? "sync" : "queued",
				...(q.note ? { note: q.note.slice(0, 2000) } : {}),
			};
			const now = Date.now();
			const row: Store["intents"][string] = {
				owner,
				fingerprint,
				sourceOrderRef: publicRef,
				result: {
					status: "PROCESSING",
					intentRef: "INTENT-" + randomUUID(),
					source: "crm",
				},
				crm: {
					appOrderId: publicRef,
					createdAt: now,
					request,
					attempts: 0,
					// Lease while the shopper's own send is in flight: the queue leaves it alone.
					nextAt: now + 120_000,
				},
			};
			repo.put("orders", publicRef, {
				owner,
				...(customerId ? { customerId } : {}),
				order: {
					recipient: q.recipient,
					...(q.receiver ? { receiver: q.receiver } : {}),
					...(q.note ? { note: q.note } : {}),
					publicRef,
					status: "AwaitingConfirmation",
					paymentStatus: "NOT_COLLECTED",
					shipmentStatus: "NOT_SENT",
					lines: q.lines,
					shippingFee: q.shippingFee,
					shipping: q.shipping,
					merchandiseTotal: q.merchandiseTotal,
					payableTotal: q.payableTotal,
					createdAt: new Date(now).toISOString(),
					source: "crm",
					pendingSource: true,
				},
			});
			repo.put("intents", key, row);
			return { row, existing: false as const };
		});
		if (prepared.existing) return settledCrm(prepared.row);
		return sendCrm(prepared.row, key, { inRequest: true });
	}
	/** A retry of an order already started: its answer as it stands, never a second send from the shopper's request. */
	function settledCrm(row: Store["intents"][string]) {
		if (row.crm?.failed) throw crmRejected(row.crm.failed);
		return row.result;
	}
	function crmRejected(error: string) {
		// Task 492: a carrier or fee the CRM no longer stands behind also means "check and pick the service again".
		if (
			error === "quote_changed" ||
			error === "coupon_invalid" ||
			SHIPPING_CHOICE_REFUSALS.has(error)
		)
			return new CommerceError("REQUOTE_REQUIRED", 409);
		if (error === "out_of_stock")
			return new CommerceError("INSUFFICIENT_AVAILABLE", 409);
		if (error === "item_unavailable")
			return new CommerceError("VARIANT_UNAVAILABLE", 409);
		return new CommerceError("ORDER_NOT_CREATED", 503);
	}
	/**
	 * Changes a CRM intent from its current stored state (never from an older copy: another round or process may have
	 * moved it on). `change` returns false to leave it; the stored row after the change is returned, or null.
	 */
	function updateCrmIntent(
		key: string,
		owner: string,
		change: (
			row: Store["intents"][string] & { crm: CrmIntent },
			repo: Repo,
		) => boolean,
	) {
		return store.transaction((repo) => {
			const fresh = repo.get("intents", key, owner);
			if (!fresh?.crm) return null;
			const row = fresh as Store["intents"][string] & { crm: CrmIntent };
			if (!change(row, repo)) return null;
			repo.put("intents", key, row);
			return row;
		});
	}
	const stillOpen = (row: { result: CheckoutResult; crm: CrmIntent }) =>
		row.result.status === "PROCESSING" && !row.crm.failed;
	/**
	 * One send of a CRM order. inRequest: the shopper is waiting on this answer (their own checkout request); otherwise
	 * the queue. The request goes unchanged, so a resend under the same key gets the answer the CRM stored for it (an
	 * order written while the answer was lost, or a refusal). Only when a resend from the queue still gets no answer
	 * does the order switch to "queued" (QĐ15), under the queue's own key, and stays so.
	 */
	async function sendCrm(
		row: Store["intents"][string],
		key: string,
		opts: { inRequest: boolean; now?: number },
	): Promise<CheckoutResult> {
		const c = crmOnly();
		const intent = row.crm as CrmIntent;
		const request = intent.request;
		let outcome: CreateOutcome = await crmCreateOrder(
			c.client,
			request,
			intent.attempts + 1,
		);
		// Busy for a moment (Retry-After ≤ 2 s) while the shopper waits: one more try with the same key.
		if (
			opts.inRequest &&
			outcome.kind === "later" &&
			outcome.retryAfterMs > 0 &&
			outcome.retryAfterMs <= 2000
		) {
			const wait = outcome.retryAfterMs;
			await new Promise((r) => setTimeout(r, wait));
			outcome = await crmCreateOrder(c.client, request, intent.attempts + 2);
		}
		const now = opts.now ?? Date.now();
		if (outcome.kind === "created") {
			const accepted = acceptCrm(row, key, outcome.created);
			if (accepted.changed) notifyNewOrder(accepted.row);
			return accepted.row.result;
		}
		if (outcome.kind === "refused") {
			const error = outcome.error;
			const failed = updateCrmIntent(key, row.owner, (fresh) => {
				if (!stillOpen(fresh)) return false;
				fresh.crm.failed = error;
				fresh.crm.attempts += 1;
				return true;
			});
			console.error("[crm] order refused", error);
			if (opts.inRequest) throw crmRejected(error);
			// The shopper may have left the page: staff are told once, with the website order code only.
			if (failed)
				void notify(
					`❌ Đơn web ${intent.appOrderId} không vào được CRM: CRM từ chối (${error}). Khách chưa có đơn; liên hệ khách theo mã đơn này (không tạo lại bằng mã cũ).`,
				);
			return settledCrmRow(key, row);
		}
		if (outcome.kind === "not_taken") {
			const error = outcome.error;
			if (opts.inRequest) {
				// Nothing was stored on the CRM: drop the local order so the shopper can simply try again later.
				store.transaction((repo) => {
					repo.remove("intents", key);
					repo.remove("orders", row.sourceOrderRef);
				});
				throw error === "web_orders_paused"
					? new CommerceError("CHECKOUT_PAUSED", 503)
					: new CommerceError("RATE_LIMITED", 429);
			}
			// The shopper's own send never got an answer and the shop has since paused web orders: the queue does not
			// slip it in as "queued" (the CRM takes queued orders while paused). No order; staff are told.
			if (error === "web_orders_paused" && request.submittedVia === "sync") {
				const failed = updateCrmIntent(key, row.owner, (fresh) => {
					if (!stillOpen(fresh)) return false;
					fresh.crm.failed = error;
					fresh.crm.attempts += 1;
					return true;
				});
				if (failed)
					void notify(
						`❌ Đơn web ${intent.appOrderId} chưa vào CRM và shop đang tạm dừng nhận đơn web nên website không gửi lại. Khách chưa có đơn; liên hệ khách theo mã đơn này.`,
					);
				return settledCrmRow(key, row);
			}
		}
		// No decision yet: the queue sends it again later, same externalRef. A resend from the queue that still got no
		// answer turns the order "queued" from now on.
		const wait = outcome.retryAfterMs;
		const cause = outcome.kind === "later" ? outcome.cause : outcome.error;
		const toQueued =
			!opts.inRequest &&
			outcome.kind === "later" &&
			// The original send is still running on the CRM: wait for its answer under the same key.
			outcome.cause !== "request_in_progress" &&
			request.submittedVia === "sync";
		updateCrmIntent(key, row.owner, (fresh) => {
			if (!stillOpen(fresh)) return false;
			fresh.crm.attempts += 1;
			if (toQueued)
				fresh.crm.request = { ...fresh.crm.request, submittedVia: "queued" };
			fresh.crm.nextAt = now + nextDelay(fresh.crm.attempts, wait);
			return true;
		});
		console.warn("[crm] order not settled", intent.appOrderId, cause);
		return settledCrmRow(key, row);
	}
	/** The intent's result as stored now (a refusal stored by another round reads as that refusal). */
	function settledCrmRow(key: string, row: Store["intents"][string]) {
		const fresh = store.transaction((repo) =>
			repo.get("intents", key, row.owner),
		);
		return (fresh ?? row).result;
	}
	function acceptCrm(
		row: Store["intents"][string],
		key: string,
		created: CrmOrderCreated,
	) {
		return store.transaction((repo) => {
			const fresh = repo.get("intents", key, row.owner) ?? row;
			// Accepted once: a second round that got the same (replayed) answer changes nothing and tells no one again.
			if (fresh.result.status === "ACCEPTED")
				return { row: fresh, changed: false };
			const order = repo.get("orders", fresh.sourceOrderRef, fresh.owner);
			if (order) {
				order.order.pendingSource = false;
				repo.put("orders", fresh.sourceOrderRef, order);
			}
			if (fresh.crm) {
				fresh.crm.orderId = created.orderId;
				fresh.crm.code = created.code;
				fresh.crm.priceReview = created.priceReview;
				// An order the CRM has is never "refused": a refusal stored by a racing round is overruled by the order.
				delete fresh.crm.failed;
			}
			fresh.result = {
				...fresh.result,
				status: "ACCEPTED",
				orderRef: fresh.sourceOrderRef,
			};
			repo.put("intents", key, fresh);
			return { row: fresh, changed: true };
		});
	}
	/** One round of the CRM queue and status feed: at most every 30 s per data folder (timer and requests). */
	async function crmRound(now: number) {
		const c = crmOnly();
		if (now - (lastCrmRound.get(config.dataDir) ?? -Infinity) < 30_000)
			return 0;
		lastCrmRound.set(config.dataDir, now);
		let settled = 0;
		const due = store.transaction((repo) => repo.crmDue(now, 20));
		for (const { key, row: listed } of due) {
			// Claim it (lease) so another process's round does not send the same order at the same time.
			const row = store.transaction((repo) => {
				const fresh = repo.get("intents", key, listed.owner);
				if (
					!fresh?.crm ||
					fresh.result.status !== "PROCESSING" ||
					fresh.crm.failed ||
					fresh.crm.nextAt > now
				)
					return null;
				if (now - fresh.crm.createdAt > QUEUE_GIVE_UP_MS) {
					fresh.crm.failed = "expired";
					repo.put("intents", key, fresh);
					return { row: fresh, expired: true };
				}
				fresh.crm.nextAt = now + 120_000;
				repo.put("intents", key, fresh);
				return { row: fresh, expired: false };
			});
			if (!row) continue;
			if (row.expired) {
				void notify(
					`❌ Đơn web ${row.row.crm?.appOrderId} vẫn chưa vào được CRM sau một ngày; website ngừng gửi lại. Kiểm tra trong CRM theo mã này; nếu chưa có, liên hệ khách (không tạo lại bằng mã cũ).`,
				);
				continue;
			}
			const result = await sendCrm(row.row, key, {
				inRequest: false,
				now,
			}).catch((e) => {
				console.error("[crm] queue send", errorName(e));
				return row.row.result;
			});
			if (result.status === "ACCEPTED") settled++;
		}
		// Ten minutes and still not in the CRM: staff hear it once; the queue keeps trying.
		const late = store.transaction((repo) =>
			repo.crmPending(now - QUEUE_ALERT_MS, 20),
		);
		for (const { key, row } of late) {
			const marked = updateCrmIntent(key, row.owner, (fresh) => {
				if (!stillOpen(fresh) || fresh.crm.alertedAt) return false;
				fresh.crm.alertedAt = now;
				return true;
			});
			if (marked)
				void notify(
					`⚠️ Đơn web ${marked.crm.appOrderId} chưa vào được CRM sau 10 phút. Website vẫn tự gửi lại cùng mã (không tạo đơn trùng); kiểm tra kết nối website → CRM.`,
				);
		}
		await syncOrderChanges(c.client, c.store, now).catch(() => null);
		return settled;
	}
	/** The website order with the CRM's word on it: the feed projection, and for the order page the CRM's own view. */
	function projectCrm(
		order: Order,
		view?: Awaited<ReturnType<typeof crmOrderView>>,
	): Order {
		if (!crm || order.source !== "crm") return order;
		const p = crm.store.orderProjection(order.publicRef);
		const label = view?.displayStatus ?? p?.displayStatus;
		if (!label) return order;
		const status = publicStatusOf(label);
		const iso = (s?: string) => {
			const t = s ? Date.parse(s) : NaN;
			return Number.isNaN(t) ? undefined : new Date(t).toISOString();
		};
		const deliveredAt = iso(view?.deliveredAt ?? p?.deliveredAt);
		const changedAt = iso(p?.changedAt);
		const shipment = view?.shipment;
		return {
			...order,
			status,
			shipmentStatus: shipmentFor(status),
			...(shipment
				? {
						carrier: {
							name: shipment.carrierName || null,
							code: shipment.trackingCode || null,
						},
					}
				: {}),
			...(deliveredAt ? { deliveredAt } : {}),
			...(changedAt ? { statusUpdatedAt: changedAt } : {}),
		};
	}
	// Flash sale through the CRM (Task 217, M5-34): only in crm mode with FLASH_SALE_ENABLED (QĐ2); otherwise every
	// flash path answers 404 and nothing is shown. Flash items never enter the cart (QĐ6).
	const flashOn = () =>
		!!crm && (config.flashSale ?? crmSettings().flashSaleEnabled);
	function flashCrm() {
		if (!flashOn() || !crm) throw new CommerceError("NOT_FOUND", 404);
		return crm;
	}
	const flashKnown = (webVariantId: string) =>
		!!sourceRead(() => crmLive?.sourceVariant(webVariantId));
	async function flashStateNow() {
		const c = flashCrm();
		return crmFlashState(c.client, config.dataDir, flashKnown);
	}
	/** The item a click is for, as the CRM's current state offers it (null: not in a sale shown now). */
	async function flashItem(saleId: unknown, itemId: unknown) {
		const state = await flashStateNow();
		if (state.paused) return "paused" as const;
		for (const sale of state.sales)
			if (sale.id === saleId)
				for (const it of sale.items)
					if (it.id === itemId)
						return {
							...it,
							saleId: sale.id,
							saleName: sale.name,
						} as FlashItem & {
							saleId: string;
							saleName: string;
						};
		return null;
	}
	const flashLine = (hold: {
		ref: string;
		variantId: string;
		salePrice: number;
	}) =>
		({
			variantId: hold.variantId,
			quantity: 1,
			unitPrice: hold.salePrice,
			lineTotal: hold.salePrice,
			// Keeps a flash hold's shipping options apart from a cart with the same piece.
			flashProgramId: "crm-flash:" + hold.ref,
		}) satisfies PricedLine;
	function flashHoldFor(owner: string, ref: unknown) {
		const c = flashCrm();
		const hold =
			typeof ref === "string" ? crmFlashHold(c.store, owner, ref) : null;
		if (!hold) throw new CommerceError("NOT_FOUND", 404);
		return hold;
	}
	return {
		/** flash/state (Task 217): the running and next sales, `paused` when the CRM does not answer [FS11]. */
		flashState: () => flashStateNow(),
		/** flash/buy: one click on "Giữ suất" (the browser resends a busy one itself, the server keeps the key). */
		async flashBuy(owner: string, input: unknown, ctx: { clientIp: string }) {
			const body = parse(
				z.strictObject({
					saleId: z.uuid(),
					itemId: z.uuid(),
					phone: z.string().max(32),
				}),
				input,
			);
			const c = flashCrm();
			const item = await flashItem(body.saleId, body.itemId);
			if (item === "paused") return { result: "paused" as const };
			return crmFlashBuy(
				{ client: c.client, store: c.store },
				{ owner, phone: body.phone, clientIp: ctx.clientIp, item },
			);
		},
		/** flash/holds/{ref}: the hold page (this browser's own hold only). */
		flashHold: (owner: string, ref: string) => flashHoldFor(owner, ref),
		/** flash/shipping: shipping options for a hold, as for a cart of that one piece at its flash price. */
		async flashShipping(owner: string, input: unknown) {
			const body = parse(
				z.strictObject({
					ref: z.string().max(40),
					recipient: destinationSchema,
				}),
				input,
			);
			const hold = flashHoldFor(owner, body.ref);
			if (hold.status !== "holding")
				throw new CommerceError("HOLD_EXPIRED", 409);
			validateRecipient(body.recipient);
			return shippingOptionsCrm(
				owner,
				body.recipient,
				[flashLine(hold)],
				hold.salePrice,
			);
		},
		/** flash/complete: the hold becomes an order (COD, no coupon, QĐ6) with the fee of the option picked [FS15]. */
		async flashComplete(owner: string, input: unknown) {
			const body = parse(
				z.strictObject({
					ref: z.string().max(40),
					recipient: recipientSchema,
					shippingOptionRef: z.uuid(),
					note: z.string().trim().max(500).optional(),
				}),
				input,
			);
			const c = flashCrm();
			const hold = flashHoldFor(owner, body.ref);
			if (hold.status === "completed")
				return {
					result: "completed" as const,
					code: hold.code ?? "",
					grandTotal: hold.grandTotal ?? 0,
				};
			if (hold.status === "expired") return { result: "expired" as const };
			// The phone the slot was held with is the buyer's (QĐ27): it cannot change here.
			if (body.recipient.mobile !== hold.phone)
				throw new CommerceError("INVALID_INPUT");
			validateRecipient(body.recipient);
			const place = c.locationCode(
				body.recipient.cityId,
				body.recipient.wardId,
			);
			if (!place) throw new CommerceError("INVALID_INPUT");
			const line = flashLine(hold);
			const shipment = store.transaction((repo) =>
				repo.get("shipping", body.shippingOptionRef, owner),
			);
			if (
				!shipment ||
				!shipment.crm ||
				!shipment.crmQuote ||
				shipment.fingerprint !== shippingFingerprint([line], body.recipient) ||
				Date.parse(shipment.option.expiresAt) <= Date.now()
			)
				throw new CommerceError("SHIPPING_OPTION_INVALID", 409);
			const fullFee = shipment.fullFee ?? shipment.option.customerFee;
			const answer = await crmFlashComplete(
				{ client: c.client, store: c.store },
				{
					owner,
					ref: hold.ref,
					shipAddress: {
						name: body.recipient.name,
						phone: body.recipient.mobile,
						line: body.recipient.address,
						provinceCode: place.provinceCode,
						wardCode: place.wardCode,
					},
					shippingFee: applyFree(fullFee, hold.salePrice),
					shippingChoice: shippingChoiceOf(
						shipment.crm,
						fullFee,
						shipment.crmQuote,
					),
					...(body.note ? { note: body.note } : {}),
				},
			);
			if (answer.result === "invalid") throw new CommerceError("INVALID_INPUT");
			if (answer.result === "not_found")
				throw new CommerceError("NOT_FOUND", 404);
			if (answer.result === "busy")
				throw new CommerceError("CRM_UNAVAILABLE", 503);
			return answer;
		},
		/**
		 * Settles orders whose order/add answer was lost, even when the shopper closed the page: at most once a
		 * minute per data folder, up to 20 orders sent over two minutes ago (order/list first, then the single
		 * resend). One staff alert per order still unsettled after 10 minutes.
		 */
		async recoverStuck(now = Date.now()) {
			// CRM mode: the CRM order queue and status feed (Task 212). Nhanh intents left from before the switch are
			// never touched here.
			if (crm) return crmRound(now);
			if (!nhanh || config.mode === "crm") return 0;
			if (now - (lastRecovery.get(config.dataDir) ?? 0) < 60_000) return 0;
			lastRecovery.set(config.dataDir, now);
			const stuck = store.transaction((repo) =>
				repo.stuckIntents(now - 120_000, 20),
			);
			let settled = 0;
			for (const { key, row } of stuck) {
				const result = await recoverNhanh(nhanh, row, key).catch(
					() => row.result,
				);
				if (result.status === "ACCEPTED") settled++;
				else if (
					row.nhanh &&
					!row.nhanh.alertedAt &&
					now - row.nhanh.createdAt > 600_000
				) {
					store.transaction((repo) => {
						if (row.nhanh) row.nhanh.alertedAt = now;
						repo.put("intents", key, row);
					});
					void notifyStaff(
						`⚠️ Đơn web ${row.nhanh.appOrderId} chưa xác nhận được với Nhanh sau 10 phút. Kiểm tra trong Nhanh theo mã này (không tạo lại đơn); xem /quan-tri → Đơn cần kiểm tra.`,
					);
				}
			}
			return settled;
		},
		categories: catalogSource.categories,
		upcomingCategories: catalogSource.upcoming,
		/**
		 * "Dự kiến nhận hàng": the published delivery promise (owner 27/10: 3–5 days), the same for every province, so
		 * the dates never contradict the policy page. Times measured from delivered Nhanh orders
		 * (nhanh.deliveryEstimate) are still synced but no longer shown.
		 */
		deliveryEstimate: (
			_cityId?: number,
		): { minDays: number; maxDays: number } | null => ({
			minDays: delivery.minDays,
			maxDays: delivery.maxDays,
		}),
		addresses: (parentId?: number) =>
			nhanh
				? sourceAsync(() => nhanh.addresses(parentId))
				: structuredClone(
						locations.filter((l) =>
							parentId === undefined
								? l.parentId === null
								: l.parentId === parentId,
						),
					),
		product,
		campaignCatalog,
		/** Home banners (set in the admin, or the CRM's in crm mode), resolved against these products; null until there is
		 * a list (staff never saved one, or no answer from the CRM yet). */
		homeBanners(
			products: PublicProduct[],
			categories: Category[],
			now = Date.now(),
		) {
			const content = contentNow();
			const fromCrm = content ? content.banners() : null;
			const banners = content
				? (fromCrm?.banners ?? null)
				: bannerSnapshot(config.dataDir).banners;
			if (!banners) return null;
			// The flash sale block under the banner shows the running campaign's pieces (its first 30 variants, as
			// HomeFlash asks for): the banner picks other models first.
			const flash = this.campaignOffers(now).find(
				(p) => Date.parse(p.startsAt) <= now && now < Date.parse(p.endsAt),
			);
			const flashVariants = new Set(
				flash ? Object.keys(flash.prices).slice(0, 30) : [],
			);
			const avoid = new Set(
				products
					.filter((p) => p.variants.some((v) => flashVariants.has(v.id)))
					.map((p) => p.id),
			);
			return resolveBanners(banners, {
				products,
				categories,
				avoid,
				...(fromCrm
					? { hasImage: fromCrm.hasImage, imageUrl: fromCrm.imageUrl }
					: { hasImage: (id) => bannerImageExists(config.dataDir, id) }),
				// The campaigns a banner names: the CRM's copy in crm mode (always on there, Task 463), else the website's.
				campaigns: flagsNow().campaigns
					? campaignsNow()
					: { revision: 0, campaigns: [] },
				now,
			});
		},
		/** "Hôm nay mặc gì?" looks (set in the admin, or the CRM's in crm mode), resolved against these products; null
		 * until there is a list. */
		homeLooks(
			products: PublicProduct[],
			categories: Category[],
			now = Date.now(),
		) {
			const productName = (id: string) => {
				const p = products.find((x) => x.id === id);
				return p ? [p.code, p.name].filter(Boolean).join(" · ") : undefined;
			};
			const content = contentNow();
			if (content) {
				const copy = content.homeLooks();
				if (!copy) return null;
				const explained = explainCrmLooks(copy.looks, {
					products,
					categories,
					now,
				});
				// Home looks the CRM hides (a piece not on sale, sold out, photo gone) and the ones the website's catalogue
				// copy cannot show yet are told to the Sale group as before (owner 09/11); staff fix them in the CRM.
				const crmNames = new Map(
					copy.hidden.flatMap((h) =>
						h.productId && h.productName
							? [[h.productId, h.productName] as const]
							: [],
					),
				);
				watchLooks(
					[...copy.looks, ...copy.hidden],
					[...copy.hidden, ...explained],
					(id) => productName(id) ?? crmNames.get(id),
					LOOK_FIX_CRM,
				);
				return explained.flatMap((e) => e.shown ?? []).slice(0, MAX_HOME_LOOKS);
			}
			const { looks: all } = lookSnapshot(config.dataDir);
			if (!all) return null;
			// Only the looks switched on for the home (at most MAX_HOME_LOOKS); the rest live by their link (owner 13/11).
			const looks = all.filter((l) => l.enabled);
			const explained = explainLooks(looks, { products, categories, now });
			// A look staff turned on that the page has to hide is told to the Sale group (owner 09/11).
			watchLooks(looks, explained, productName);
			return explained.flatMap((e) => e.shown ?? []).slice(0, MAX_HOME_LOOKS);
		},
		/**
		 * The saved look a /bo-phoi/<name>-<key> link names (on the home or not), or undefined: the website's list, or in
		 * crm mode the CRM's (copy, else webLook). Two looks sharing the key (unlikely): the full name part decides. The
		 * CRM not answering for a look not in the copy → CommerceError CRM_UNAVAILABLE.
		 */
		async lookByLink(slug: string): Promise<Look | undefined> {
			const key = lookKeyOf(encodeURIComponent(safeDecode(slug)));
			if (!key) return undefined;
			const content = contentNow();
			let same: Look[];
			if (content) {
				try {
					same = await content.lookByKey(key);
				} catch {
					throw new CommerceError("CRM_UNAVAILABLE", 503);
				}
			} else
				same = (lookSnapshot(config.dataDir).looks ?? []).filter(
					(l) => lookKey(l.id) === key,
				);
			return same.find((l) => lookSlug(l) === safeDecode(slug)) ?? same[0];
		},
		/** One saved look as its own page shows it (on the home or not), or why it cannot show now. */
		lookById(
			id: string,
			products: PublicProduct[],
			categories: Category[],
			now = Date.now(),
		) {
			const content = contentNow();
			if (content) {
				const look = content.lookById(id);
				if (!look) return null;
				return explainCrmLooks(
					[look],
					{ products, categories, now },
					{ ignoreEnabled: true },
				)[0];
			}
			const look = lookSnapshot(config.dataDir).looks?.find((l) => l.id === id);
			if (!look) return null;
			return explainLooks(
				[look],
				{ products, categories, now },
				{ ignoreEnabled: true },
			)[0];
		},
		inventory,
		// Same source as quote/checkout: Nhanh read-only promotions in nhanh mode, fixture otherwise.
		promotions: promoSource,
		/**
		 * Website campaigns running now that are not clearance ("Flash sale 11.11" made in the admin), as display
		 * programs for the home offer strip and the offers page (owner 04/11). Clearance runs under "Siêu ưu đãi".
		 */
		/**
		 * One campaign's page (/uu-dai/<slug>-<key>) by the id part of its link: in crm mode the CRM's webCampaign
		 * (paused and ended included, draft → none; `path` is the link with the CRM's current slug), else the
		 * website's own. Undefined when campaigns are off or none matches.
		 */
		async campaignByKey(
			key: string,
		): Promise<{ campaign: Campaign; path: string } | undefined> {
			if (crmCampaigns) {
				try {
					return (await crmCampaigns.byKey(key)) ?? undefined;
				} catch (e) {
					if (e instanceof CrmCampaignError)
						throw new CommerceError("CRM_UNAVAILABLE", 503);
					throw e;
				}
			}
			if (!promoFlags().campaigns) return undefined;
			const campaign = campaignSnapshot(config.dataDir).campaigns.find(
				(c) => campaignKey(c.id) === key,
			);
			return campaign && campaign.state !== "draft"
				? { campaign, path: campaignPath(campaign) }
				: undefined;
		},
		campaignOffers(now = Date.now()) {
			if (!flagsNow().campaigns) return [];
			const snapshot = campaignsNow();
			return campaignPrograms(
				{
					...snapshot,
					campaigns: snapshot.campaigns.filter((c) => c.clearance !== true),
				},
				campaignCatalog(),
				now,
			).sort((a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt));
		},
		async previewPromotion(
			input: {
				lines: { variantId: string; quantity: number }[];
				couponCode: string;
				/** The buyer's phone when the form has one (crm mode: a birthday code is tied to it). */
				mobile?: string;
			},
			ctx: { clientIp?: string } = {},
		) {
			if (crm) return previewCrm(input, ctx);
			// A voucher check never fails the whole cart: lines that cannot be bought right now (hidden, unknown,
			// over stock) are left out, as before campaigns; checkout itself still rejects them.
			const lines = input.lines.flatMap((l) => {
				try {
					return priced([l]);
				} catch (e) {
					if (e instanceof CommerceError) return [];
					throw e;
				}
			});
			const result = await promote(lines, {
				couponCode: input.couponCode,
			});
			return {
				coupon: result.promotion?.coupon,
				couponError: result.promotion?.couponError,
				merchandiseTotal: result.merchandiseTotal,
			};
		},
		cartProducts(input: unknown) {
			const ids = [
				...new Set(parse(z.array(z.string().min(1).max(80)).max(30), input)),
			];
			const selected = listProducts().filter((p) =>
				p.variants.some((v) => ids.includes(v.id)),
			);
			const found = new Set(
				selected.flatMap((p) => p.variants.map((v) => v.id)),
			);
			return {
				items: selected,
				unavailableVariantIds: ids.filter((id) => !found.has(id)),
			};
		},
		catalog: (input: CatalogFilter = {}) => {
			const filter = parse(catalogFilterSchema, input),
				size = filter.size ?? 20;
			const catalogRows = listProducts();
			const signature = sha(
				JSON.stringify([
					filter.q ?? "",
					filter.categoryId ?? "",
					filter.collection ?? "",
					filter.campaign ?? "",
					size,
					filter.color ?? "",
					filter.variantSize ?? "",
					filter.minPrice ?? null,
					filter.maxPrice ?? null,
					filter.sort ?? "default",
					Object.entries(filter.specs ?? {}).sort(),
					...(flagsNow().campaigns
						? [
								campaignsNow().revision,
								catalogRows.map((p) =>
									p.variants.map((v) => [
										v.id,
										"saleUnitPrice" in v ? v.saleUnitPrice : v.unitPrice,
									]),
								),
							]
						: []),
				]),
			);
			let offset = 0;
			if (filter.cursor) {
				try {
					const c = JSON.parse(
						Buffer.from(filter.cursor, "base64url").toString(),
					);
					if (
						c.signature !== signature ||
						!Number.isSafeInteger(c.offset) ||
						c.offset < 0
					)
						throw 0;
					offset = c.offset;
				} catch {
					throw new CommerceError("INVALID_INPUT");
				}
			}
			const constrained =
				!!filter.color ||
				!!filter.variantSize ||
				filter.minPrice !== undefined ||
				filter.maxPrice !== undefined;
			const matches = filter.q ? searchMatcher(filter.q) : null;
			const colors = filterValues(filter.color),
				sizes = filterValues(filter.variantSize),
				specs = specFilterOf(filter);
			// Search reads the category and its Nhanh parent: "áo nữ" finds Sơ mi nữ models.
			const allCategories = catalogSource.categories();
			const categoryNames = new Map(
				allCategories.map((c) => [
					c.id,
					[c.name, allCategories.find((x) => x.id === c.parentId)?.name]
						.filter(Boolean)
						.join(" "),
				]),
			);
			// A parent category (Áo nữ) lists its sub-categories' models (Sơ mi nữ, Polo).
			const inCategory = filter.categoryId
				? categoryScope(catalogSource.categories(), filter.categoryId)
				: null;
			const effectivePrice = (v: ListedProduct["variants"][number]) =>
				v.saleUnitPrice ?? v.unitPrice;
			const matchesVariant = (v: ListedProduct["variants"][number]) =>
				(!(colors.length || sizes.length) || v.available > 0) &&
				(!colors.length || colors.includes(v.color)) &&
				(!sizes.length || sizes.includes(v.size)) &&
				(filter.minPrice === undefined ||
					effectivePrice(v) >= filter.minPrice) &&
				(filter.maxPrice === undefined || effectivePrice(v) <= filter.maxPrice);
			// Owner 04/11: a model with no price yet in Nhanh (0 ₫, "Chưa mở bán") is left out of every list, search and
			// shelf; its own page still opens from a saved link.
			const filtered = catalogRows.filter(
				(p) =>
					(!p.variants.length || p.variants.some((v) => v.unitPrice > 0)) &&
					(!matches || matches(p, categoryNames.get(p.categoryId))) &&
					(!inCategory || inCategory.has(p.categoryId)) &&
					matchesSpecs(p, specs) &&
					(!constrained || p.variants.some(matchesVariant)),
			);
			// A campaign's own page lists the models its scope covers, whatever its state or time (the page says
			// whether it is running); an unknown id lists nothing.
			const campaign = filter.campaign
				? crmCampaigns
					? (campaignsNow(), crmCampaigns.byId(filter.campaign))
					: campaignsNow().campaigns.find((c) => c.id === filter.campaign)
				: undefined;
			const scoped = filter.campaign
				? campaign
					? filtered.filter((p) => campaignCovers(campaign, p))
					: []
				: filtered;
			const rows = filter.collection
				? collectionRows(filter.collection, scoped, {
						now: Date.now(),
						rules: collectionRules(),
						clearanceIds:
							(filter.collection === "sieu-uu-dai" ||
								filter.collection === "flash-sale") &&
							flagsNow().campaigns
								? clearanceProductIds(
										campaignsNow(),
										campaignCatalog(),
										Date.now(),
									)
								: new Set<string>(),
					})
				: scoped;
			// "Dành cho bạn" opens on its best sellers; every other list on the newest.
			const sort =
				filter.sort ??
				(filter.collection === "danh-cho-ban" ? "best-selling" : undefined);
			const price = (p: ListedProduct) =>
				Math.min(...p.variants.filter(matchesVariant).map(effectivePrice));

			// Newest first: the date the model was created in Nhanh, else its Nhanh id (creation order); fixture models
			// were appended over time. Default order is newest first (design: "Mới nhất" is the initial sort);
			// "default" keeps editorial order.
			if (!sort || sort === "newest") {
				const rank = (p: ListedProduct, i: number) =>
					p.listedAt
						? Date.parse(p.listedAt)
						: p.id.startsWith("nhanh-model-")
							? Number(p.id.slice(12))
							: i;
				const order = new Map(rows.map((p, i) => [p.id, rank(p, i)]));
				rows.sort((a, b) => (order.get(b.id) ?? 0) - (order.get(a.id) ?? 0));
			}
			// Units sold in the last 30 days (all channels), for the search panel's best sellers.
			if (sort === "best-selling")
				rows.sort((a, b) => (b.soldRecently ?? 0) - (a.soldRecently ?? 0));
			if (sort === "name-asc")
				rows.sort((a, b) => a.name.localeCompare(b.name, "vi"));
			if (sort === "price-asc" || sort === "price-desc")
				rows.sort((a, b) =>
					!a.variants.length
						? 1
						: !b.variants.length
							? -1
							: sort === "price-asc"
								? price(a) - price(b)
								: price(b) - price(a),
				);
			// Sold-out models go last in every order, so a shopper never opens the shop on something she cannot buy.
			const inStock = (p: ListedProduct) =>
				p.variants.some((v) => v.available > 0);
			rows.sort((a, b) => Number(inStock(b)) - Number(inStock(a)));
			const next =
				offset + size < rows.length
					? Buffer.from(
							JSON.stringify({ offset: offset + size, signature }),
						).toString("base64url")
					: null;
			return {
				items: rows.slice(offset, offset + size),
				total: rows.length,
				next,
			};
		},
		/** The carriers the admin can turn on or off: those the CRM uses (fixture: the two test carriers). */
		async carrierCatalog() {
			if (nhanh) return sourceAsync(async () => nhanh.carrierCatalog());
			return [
				{
					carrierId: 9001,
					name: "Hãng giao hàng A",
					serviceName: "Tiêu chuẩn",
					account: null,
					orders: 0,
				},
				{
					carrierId: 9002,
					name: "Hãng giao hàng B",
					serviceName: "Nhanh",
					account: null,
					orders: 0,
				},
			];
		},
		async shippingOptions(owner: string, input: unknown) {
			const body = parse(
				quoteInput
					.omit({
						shippingOptionRef: true,
						receiver: true,
						note: true,
						couponCode: true,
						usePoints: true,
						invoice: true,
					})
					.extend({ recipient: destinationSchema }),
				input,
			);
			validateRecipient(body.recipient);
			if (config.fixtureShippingUnavailable)
				return {
					options: [],
					expiresAt: new Date(Date.now() + 600000).toISOString(),
				};
			const lines = priced(body.lines),
				fingerprint = shippingFingerprint(lines, body.recipient);
			const expiresAt = new Date(Date.now() + 10 * 60000).toISOString();
			// Fee shown before a voucher is entered uses flash prices; the quote re-applies freeship after discounts.
			const shown = (await promote(lines, {})).merchandiseTotal;
			if (crm) return shippingOptionsCrm(owner, body.recipient, lines, shown);
			if (nhanh) {
				const weight = lines.reduce(
					(n, l) =>
						n +
						(nhanh.sourceVariant(l.variantId)?.weightGrams || 500) * l.quantity,
					0,
				);
				const choices = await sourceAsync(() =>
					nhanh.shippingChoices({
						weightGrams: weight,
						merchandiseTotal: shown,
						recipient: {
							...body.recipient,
							address: body.recipient.address ?? "",
						},
					}),
				);
				const live: ShippingRecord[] = choices.map((c) => ({
					owner,
					fingerprint,
					option: {
						ref: randomUUID(),
						carrierName: c.carrierName,
						serviceName: c.serviceName,
						customerFee: applyFree(c.customerFee, shown),
						...(applyFree(c.customerFee, shown) < c.customerFee
							? { fullFee: c.customerFee }
							: {}),
						expiresAt,
					},
					fullFee: c.customerFee,
					carrier: {
						...c.carrier,
						customerShipFee: applyFree(c.customerFee, shown),
						orderPackage: {
							weight,
							length: 30,
							width: 20,
							height: 10,
							merge: 0,
						},
					},
				}));
				const offered = offerCarriers(live);
				store.transaction((repo) => {
					purgeSometimes(repo);
					for (const row of offered) repo.put("shipping", row.option.ref, row);
				});
				return { options: offered.map((r) => r.option), expiresAt };
			}
			const fixtureFee = (fee: number) => applyFree(fee, shown);
			// Fixture choices only; names/IDs do not imply merchant connections. Live mode fails closed above.
			const records: ShippingRecord[] = [
				{
					name: "Hãng giao hàng A",
					service: "Tiêu chuẩn",
					fee: 30000,
					id: 9001,
				},
				{ name: "Hãng giao hàng B", service: "Nhanh", fee: 45000, id: 9002 },
			].map((c) => ({
				owner,
				fingerprint,
				option: {
					ref: randomUUID(),
					carrierName: c.name,
					serviceName: c.service,
					customerFee: fixtureFee(c.fee),
					...(fixtureFee(c.fee) < c.fee ? { fullFee: c.fee } : {}),
					expiresAt,
				},
				fullFee: c.fee,
				carrier: {
					sendCarrierType: 1,
					id: c.id,
					serviceId: c.id + 100,
					customerShipFee: fixtureFee(c.fee),
					orderPackage: {
						weight: lines.reduce((n, l) => n + 500 * l.quantity, 0),
						length: 30,
						width: 20,
						height: 10,
						merge: 0,
					},
				},
			}));
			const offered = offerCarriers(records);
			store.transaction((repo) => {
				purgeSometimes(repo);
				for (const row of offered) repo.put("shipping", row.option.ref, row);
			});
			return { options: offered.map((r) => r.option), expiresAt };
		},
		/** ctx.clientIp: the shopper's IP as Cloudflare saw it (cf-connecting-ip), only for the CRM's wrong-code limit. */
		async quote(
			owner: string,
			input: unknown,
			ctx: { clientIp?: string } = {},
		) {
			const body = parse(quoteInput, input);
			if (
				body.invoice &&
				(!["1", "true"].includes(process.env.INVOICE_ENABLED ?? "") || crm)
			)
				throw new CommerceError("INVOICE_NOT_READY", 409);
			validateRecipient(body.recipient);
			if (crm) return quoteCrm(owner, body, ctx);
			const lines = priced(body.lines);
			const promo = await promote(lines, {
				couponCode: body.couponCode,
				usePoints: body.usePoints,
				mobile: body.recipient.mobile,
			});
			return store.transaction((repo) => {
				if (!promo.validAtCommit())
					throw new CommerceError("REQUOTE_REQUIRED", 409);
				let shipment: ShippingRecord | undefined;
				if (body.shippingOptionRef) {
					shipment = repo.get("shipping", body.shippingOptionRef, owner);
					if (
						!shipment ||
						shipment.fingerprint !==
							shippingFingerprint(lines, body.recipient) ||
						Date.parse(shipment.option.expiresAt) <= Date.now()
					)
						throw new CommerceError("SHIPPING_OPTION_INVALID", 409);
				}
				const merchandiseTotal = promo.merchandiseTotal;
				const fee = shipment
					? applyFree(
							shipment.fullFee ?? shipment.option.customerFee,
							merchandiseTotal,
						)
					: null;
				// A flash price is only valid until its program ends: the quote never outlives it (spec 11/R04).
				const expiry = Math.min(
					Date.parse(
						shipment?.option.expiresAt ??
							new Date(Date.now() + 10 * 60000).toISOString(),
					),
					promo.priceValidUntil
						? Date.parse(promo.priceValidUntil)
						: Number.POSITIVE_INFINITY,
				);
				const q: Quote = {
					id: randomUUID(),
					version: 1,
					...(promo.campaignRevision !== undefined
						? {
								campaignRevision: promo.campaignRevision,
								pricingFingerprint: promo.pricingFingerprint,
							}
						: {}),
					lines: promo.lines,
					shippingFee:
						shipment && fee !== null
							? { state: "QUOTED", amount: fee }
							: pendingShippingFee,
					merchandiseTotal,
					payableTotal: fee !== null ? merchandiseTotal + fee : null,
					expiresAt: new Date(expiry).toISOString(),
					currency: "VND",
					recipient: body.recipient,
					...(body.receiver ? { receiver: body.receiver } : {}),
					...(body.note ? { note: body.note } : {}),
					...(shipment && fee !== null
						? { shipping: { ...shipment.option, customerFee: fee } }
						: {}),
					...(promo.promotion ? { promotion: promo.promotion } : {}),
					...(body.invoice ? { invoice: body.invoice } : {}),
				};
				purgeSometimes(repo);
				repo.put("quotes", q.id, { owner, quote: q });
				return q;
			});
		},
		async checkout(
			owner: string,
			input: unknown,
			customerId?: string,
			ctx: { clientIp?: string } = {},
		) {
			const body = parse(checkoutInput, input),
				key = sha(owner + ":" + body.idempotencyKey),
				fingerprint = sha(
					JSON.stringify({
						quoteId: body.quoteId,
						quoteVersion: body.quoteVersion,
					}),
				);
			if (crm)
				return checkoutCrm(owner, body, key, fingerprint, customerId, ctx);
			if (nhanh)
				return checkoutNhanh(nhanh, owner, body, key, fingerprint, customerId);
			const fresh = await freshFor(owner, body.quoteId);
			return store.transaction((repo) => {
				const old = repo.get("intents", key, owner);
				if (old) {
					if (old.fingerprint !== fingerprint)
						throw new CommerceError("IDEMPOTENCY_CONFLICT", 409);
					return recoverIntent(repo, old, key, customerId);
				}
				const existing = repo.findIntent(owner, "fingerprint", fingerprint);
				if (existing) {
					return recoverIntent(repo, existing, key, customerId);
				}
				if (body.resumeOnly) throw new CommerceError("NOT_STARTED", 409);
				assertCheckoutOpen();
				const { q } = submittable(repo, body, owner, fresh);
				const orderRef = "TEST-" + randomUUID(),
					result: CheckoutResult = {
						status:
							config.fixtureCreateOutcome === "unknown-after-create"
								? "PROCESSING"
								: "ACCEPTED",
						intentRef: "TEST-INTENT-" + randomUUID(),
						source: "fixture",
					};
				if (result.status === "ACCEPTED") result.orderRef = orderRef;
				repo.put("orders", orderRef, {
					owner,
					...(customerId ? { customerId } : {}),
					order: {
						recipient: q.recipient,
						...(q.receiver ? { receiver: q.receiver } : {}),
						...(q.note ? { note: q.note } : {}),
						publicRef: orderRef,
						status: "AwaitingConfirmation",
						paymentStatus: "NOT_COLLECTED",
						shipmentStatus: "NOT_SENT",
						lines: q.lines,
						...(q.campaignRevision !== undefined
							? {
									campaignRevision: q.campaignRevision,
									pricingFingerprint: q.pricingFingerprint,
								}
							: {}),
						shippingFee: q.shippingFee,
						shipping: q.shipping,
						merchandiseTotal: q.merchandiseTotal,
						payableTotal: q.payableTotal,
						createdAt: new Date().toISOString(),
						source: "fixture",
					},
				});
				repo.put("intents", key, {
					owner,
					fingerprint,
					sourceOrderRef: orderRef,
					result,
				});
				if (q.promotion?.coupon) {
					repo.recordCouponUse(q.promotion.coupon.code, key, orderRef);
					markGiftUsed(q.promotion.coupon.code, orderRef, config.dataDir);
				}
				return result;
			});
		},
		async intent(owner: string, ref: string, customerId?: string) {
			if (crm) {
				const row = store.transaction((repo) => {
					const key = repo.intentKey(owner, ref);
					const found = key ? repo.get("intents", key, owner) : undefined;
					return found?.crm &&
						repo.getOrder(found.sourceOrderRef, owner, customerId)
						? found
						: null;
				});
				if (!row) throw new CommerceError("NOT_FOUND", 404);
				return settledCrm(row);
			}
			if (nhanh) {
				const found = store.transaction((repo) => {
					const key = repo.intentKey(owner, ref);
					const row = key ? repo.get("intents", key, owner) : undefined;
					return key &&
						row &&
						repo.getOrder(row.sourceOrderRef, owner, customerId)
						? { key, row }
						: null;
				});
				if (!found) throw new CommerceError("NOT_FOUND", 404);
				return found.row.result.status === "ACCEPTED"
					? found.row.result
					: recoverNhanh(nhanh, found.row, found.key, customerId);
			}
			return store.transaction((repo) => {
				const row = repo.findIntent(owner, "intentRef", ref);
				if (!row || !repo.getOrder(row.sourceOrderRef, owner, customerId))
					throw new CommerceError("NOT_FOUND", 404);
				if (
					row.result.status === "PROCESSING" &&
					repo.get("orders", row.sourceOrderRef, owner)
				) {
					row.result = {
						...row.result,
						status: "ACCEPTED",
						orderRef: row.sourceOrderRef,
					};
					const order = repo.get("orders", row.sourceOrderRef, owner)!;
					order.order.recovered = true;
					repo.put("orders", row.sourceOrderRef, order);
					// Aliases may retain PROCESSING; checkout resolves their intentRef without creating another order.
				}
				return row.result;
			});
		},
		customerOrders(customerId: string) {
			if (!customerId) throw new CommerceError("NOT_FOUND", 404);
			return store.transaction((repo) => repo.customerOrders(customerId));
		},
		async authorizedOrder(owner: string, ref: string, customerId?: string) {
			return store.transaction((repo) => {
				const row = repo.getOrder(ref, owner, customerId);
				if (!row || row.order.pendingSource)
					throw new CommerceError("NOT_FOUND", 404);
				return {
					scope: row.customerId
						? "customer:" + row.customerId
						: "guest:" + row.owner,
					// Support decisions (cancel window, exchange after delivery) use the source status when known.
					order: projectCrm(projectOrder(row.order)),
				};
			});
		},

		/**
		 * Guest lookup from any device: the order code plus the phone number it was placed with. A match grants this
		 * browser access to the order; wrong phones are limited per order so a leaked code cannot be brute-forced.
		 */
		lookupOrder(owner: string, input: unknown) {
			const { orderRef, mobile } = parse(
				z.strictObject({
					orderRef: z.string().trim().min(8).max(100),
					mobile: z.string().trim().min(9).max(20),
				}),
				input,
			);
			const ref = orderRef
				.replace(/^elimaz-/i, "ELIMAZ-")
				.replace(
					/^(ELIMAZ-)(.*)$/,
					(_, p: string, rest: string) => p + rest.toLowerCase(),
				);
			const phone = normalizeMobile(mobile);
			// The failure must be committed, so the outcome is returned from the transaction and thrown after it.
			const outcome = store.transaction((repo) => {
				if (repo.lookupFailures(ref, Date.now() - 3600_000) >= 5)
					return "RATE_LIMITED" as const;
				const row = repo.lookupRow(ref);
				if (
					!row ||
					row.order.pendingSource ||
					!phone ||
					normalizeMobile(row.order.recipient?.mobile ?? "") !== phone
				) {
					repo.recordLookupFailure(ref);
					return "NOT_FOUND" as const;
				}
				repo.grantOrder(ref, owner);
				return "GRANTED" as const;
			});
			if (outcome === "RATE_LIMITED")
				throw new CommerceError("RATE_LIMITED", 429);
			if (outcome === "NOT_FOUND") throw new CommerceError("NOT_FOUND", 404);
			return { publicRef: ref };
		},

		async order(owner: string, ref: string, customerId?: string) {
			const row = store.transaction((repo) => {
				const row = repo.getOrder(ref, owner, customerId);
				if (!row || row.order.pendingSource)
					throw new CommerceError("NOT_FOUND", 404);
				return row;
			});
			// CRM order: the CRM's view (carrier, tracking code, delivery), remembered 30 s; no answer → the feed.
			const view =
				crm && row.order.source === "crm"
					? await crmOrderView(crm.client, ref).catch(() => null)
					: null;
			const { recovered, pendingSource, sourceOrderId, ...visible } =
				projectCrm(projectOrder(row.order), view);
			return visible;
		},
		/**
		 * Shopper cancels a CRM order (Task 212): cancelled at once while it has not gone to a carrier, otherwise a cancel
		 * request for staff ({cancelled: false, requestRef} → "Đã gửi yêu cầu hủy cho shop"). Same idempotencyKey →
		 * same answer from the CRM.
		 */
		/** The CRM client in crm mode (order requests, Task 213), else null. Server only: holds the service key. */
		crmClient: () => crm?.client ?? null,
		async cancelOrder(
			owner: string,
			ref: string,
			input: unknown,
			customerId?: string,
		) {
			const c = crmOnly();
			const body = parse(
				z.strictObject({
					idempotencyKey: z.string().regex(/^[a-zA-Z0-9_-]{16,100}$/),
					note: z.string().trim().max(500).optional(),
				}),
				input,
			);
			const row = store.transaction((repo) =>
				repo.getOrder(ref, owner, customerId),
			);
			if (!row || row.order.pendingSource || row.order.source !== "crm")
				throw new CommerceError("NOT_FOUND", 404);
			const r = await crmCancelOrder(
				c.client,
				ref,
				sha(owner + ":cancel:" + body.idempotencyKey),
				body.note || undefined,
			);
			if (r.kind === "done")
				return r.cancelled
					? { cancelled: true as const }
					: { cancelled: false as const, requestRef: r.requestRef };
			if (r.kind === "refused") {
				if (r.error === "cannot_cancel")
					throw new CommerceError("NOT_ELIGIBLE", 409);
				if (r.status === 404) throw new CommerceError("NOT_FOUND", 404);
				console.error("[crm] cancel refused", r.error);
				throw new CommerceError("INVALID_INPUT");
			}
			throw new CommerceError("CRM_UNAVAILABLE", 503);
		},
	};
}

// "+84 912 345 678", "0912.345.678" → "0912345678"; anything else → "".
function normalizeMobile(value: string) {
	const digits = value.replace(/\D/g, "").replace(/^84(?=\d{9}$)/, "0");
	return /^0\d{9}$/.test(digits) ? digits : "";
}

/**
 * Nhanh knows nothing about website campaigns, so CRM staff would see SKU prices below the catalog with no
 * reason given. The order note names the campaign; the price itself is sent once, already reduced.
 */
export function campaignNote(
	lines: { campaign?: { name: string; percent: number } }[],
) {
	const names = [
		...new Set(
			lines.flatMap((l) =>
				l.campaign ? [`${l.campaign.name} (−${l.campaign.percent}%)`] : [],
			),
		),
	];
	return names.length
		? `Giá web đã giảm theo chương trình: ${names.join(", ")}`.slice(0, 300)
		: undefined;
}
export function toNhanhOrder(
	input: unknown,
	connection: {
		depotId: number;
		sourceName: string;
		// Trial orders: put first in the CRM note so Sale knows not to ship them.
		testOrderNote?: string | null;
	},
) {
	const order = parse(
		z.strictObject({
			externalRef: z.string().min(1).max(100),
			recipient: recipientSchema,
			receiver: receiverSchema.optional(),
			lines: z
				.array(
					z.strictObject({
						sourceVariantId: positive,
						quantity: positive.max(20),
						unitPrice: money,
					}),
				)
				.min(1)
				.max(30),
			note: z.string().max(500).optional(),
			priceNote: z.string().max(300).optional(),
			carrier: carrierSchema.optional(),
			orderDiscount: positive.optional(),
			couponCode: z.string().min(1).max(40).optional(),
			invoice: z
				.strictObject({
					type: z.union([z.literal(1), z.literal(2), z.literal(3)]),
					taxCode: z.string().optional(),
					name: z.string(),
					address: z.string(),
					email: z.string(),
				})
				.optional(),
		}),
		input,
	);
	const gross = order.lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
	if (order.orderDiscount && order.orderDiscount > gross)
		throw new CommerceError("INVALID_INPUT");
	parse(positive, connection.depotId);
	return {
		info: {
			type: 1,
			status: 54,
			depotId: connection.depotId,
			description: [
				connection.testOrderNote,
				// Before anything else for Sale and the shipper: shippingAddress holds the buyer, who is not the receiver.
				order.receiver
					? `Giao cho người khác nhận: ${order.receiver.name} · ${order.receiver.mobile}`
					: undefined,
				order.priceNote,
				order.note,
				order.carrier ? undefined : "Phí giao hàng cần ELIMAZ xác nhận.",
			]
				.filter(Boolean)
				.join("\n"),
		},
		channel: {
			appOrderId: order.externalRef,
			sourceName: connection.sourceName,
		},
		...(order.carrier ? { carrier: order.carrier } : {}),
		shippingAddress: order.recipient,
		...(order.invoice
			? {
					invoice: {
						tax: {
							type: order.invoice.type,
							...(order.invoice.taxCode ? { code: order.invoice.taxCode } : {}),
							name: order.invoice.name,
							address: order.invoice.address,
						},
						contact: {
							name: order.recipient.name,
							mobile: order.recipient.mobile,
							email: order.invoice.email,
						},
					},
				}
			: {}),
		// unitPrice is the VAT-inclusive (flash) price shown to the customer.
		products: order.lines.map((l) => ({
			id: l.sourceVariantId,
			quantity: l.quantity,
			price: l.unitPrice,
			priceVatMode: 1,
		})),
		// Voucher/points total as one cash order discount: exact to the đồng (per-unit line discounts could not be).
		// couponCode only records the code; Nhanh does not compute it. No deposit/transfer: no money is collected.
		...(order.orderDiscount || order.couponCode
			? {
					payment: {
						...(order.orderDiscount
							? { discountAmount: order.orderDiscount, discountType: "cash" }
							: {}),
						...(order.couponCode ? { couponCode: order.couponCode } : {}),
					},
				}
			: {}),
	};
}
