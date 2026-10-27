import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import {
	type CatalogFilter,
	catalogFilterSchema,
	filterValues,
} from "../../features/catalog/filters";
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";
import { delivery } from "../../features/content/config";
import { checkoutPause, hiddenSlugs } from "../admin/store";
import { resolveBanners } from "../banners/rules";
import { bannerSnapshot } from "../banners/store";
import { campaignPrograms, campaignWindows } from "../campaigns/rules";
import { campaignRevision, campaignSnapshot } from "../campaigns/store";
import { NhanhError, NhanhUnknownOutcome } from "../nhanh/client";
import { type NhanhSettings, readNhanhSettings } from "../nhanh/config";
import { mapProduct } from "../nhanh/mapping";
import { createNhanhSource, VARIANT_PREFIX } from "../nhanh/source";
import { notifyStaff, vnd } from "../notify/telegram";
import {
	applyPromotions,
	type Coupon,
	cheapestProgram,
	enabledPrograms,
	type FlashProgram,
} from "../promotions/engine";
import { promoFlags, promotionSource } from "../promotions/source";
import { searchMatcher } from "./search";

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
});
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
	const result = schema.safeParse(value);
	if (!result.success) throw new CommerceError("INVALID_INPUT");
	return result.data;
}
export type Config = {
	mode: "fixture" | "nhanh";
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
	// Published freeship threshold (VND, on merchandise after discounts). Defaults to SITE_/NHANH_FREE_SHIP_THRESHOLD.
	freeShipThreshold?: number | null;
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
			mode: z.enum(["fixture", "nhanh"]),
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
export type Variant = {
	id: string;
	color: string;
	size: string;
	unitPrice: number;
	available: number;
};
type Product = {
	id: string;
	slug: string;
	name: string;
	categoryId: string;
	variants: Variant[];
	mediaStatus: "AVAILABLE" | "MISSING";
	/** Nhanh "Xuất xứ" in live data; set on one fixture model so both product-page cases are tested. */
	origin?: string;
};
const categories = [
	{ id: "test-shirts", name: "Sơ mi nữ" },
	{ id: "test-pants", name: "Quần dài nữ" },
	{ id: "test-skirts", name: "Chân váy nữ" },
	{ id: "test-nightwear", name: "Đồ mặc nhà và đồ ngủ nữ" },
];
// Categories that exist in the CRM but have nothing on sale yet.
const upcomingCategories = [
	{ id: "test-dresses", name: "Đầm công sở nữ" },
	{ id: "test-vests", name: "Áo vest nữ" },
];
// Fixture-only IDs, prices, stock and address codes. Not live source mappings.
const products: Product[] = [
	{
		id: "test-skirt",
		slug: "chan-vay-chu-a-xoe",
		name: "Chân váy chữ A xòe",
		categoryId: "test-skirts",
		mediaStatus: "AVAILABLE",
		origin: "Việt Nam",
		variants: [
			{
				id: "test-skirt-navy-xl",
				color: "Xanh than",
				size: "XL",
				unitPrice: 499000,
				available: 3,
			},
			{
				id: "test-skirt-navy-l",
				color: "Xanh than",
				size: "L",
				unitPrice: 499000,
				available: 0,
			},
			{
				id: "test-skirt-black-m",
				color: "Đen",
				size: "M",
				unitPrice: 499000,
				available: 5,
			},
		],
	},
	{
		id: "test-shirt",
		slug: "so-mi-co-duc-dai-tay",
		name: "Sơ mi cổ đức dài tay",
		categoryId: "test-shirts",
		mediaStatus: "AVAILABLE",
		variants: [
			{
				id: "test-shirt-pink-m",
				color: "Hồng",
				size: "M",
				unitPrice: 399000,
				available: 5,
			},
			{
				id: "test-shirt-orange-l",
				color: "Cam",
				size: "L",
				unitPrice: 399000,
				available: 2,
			},
		],
	},
	{
		id: "test-pants",
		slug: "quan-suong-khoa-suon",
		name: "Quần suông khóa sườn",
		categoryId: "test-pants",
		mediaStatus: "AVAILABLE",
		variants: [
			{
				id: "test-pants-brown-m",
				color: "Nâu",
				size: "M",
				unitPrice: 499000,
				available: 4,
			},
		],
	},
	{
		id: "test-nightwear",
		slug: "bo-do-ngu-cao-cap",
		name: "Bộ đồ ngủ cao cấp",
		categoryId: "test-nightwear",
		mediaStatus: "MISSING",
		variants: [],
	},
];
// Additional staging models reuse the CRM-observed design catalog and local photos.
// IDs, quantity and availability below are fixture-only, never source inventory.
products.push(
	...[
		{
			id: "test-shirt-collar",
			slug: "so-mi-co-sen-mau-be",
			name: "Sơ mi cổ sen màu be",
			categoryId: "test-shirts",
			colors: ["Be"],
			unitPrice: 399000,
		},
		{
			id: "test-shirt-brown",
			slug: "so-mi-co-duc-mau-nau",
			name: "Sơ mi cổ đức màu nâu",
			categoryId: "test-shirts",
			colors: ["Nâu"],
			unitPrice: 399000,
		},
		{
			id: "test-shirt-147",
			slug: "so-mi-co-duc-ea26-147",
			name: "Sơ mi cổ đức EA26.147",
			categoryId: "test-shirts",
			colors: ["Xanh", "Vàng", "Cam"],
			unitPrice: 399000,
		},
		{
			id: "test-pants-plain",
			slug: "quan-suong-tron",
			name: "Quần suông trơn",
			categoryId: "test-pants",
			colors: ["Nâu", "Ghi", "Đen", "Trắng kem"],
			unitPrice: 499000,
		},
		{
			id: "test-skirt-long",
			slug: "chan-vay-dang-dai-cap-cao",
			name: "Chân váy dáng dài cạp cao",
			categoryId: "test-skirts",
			colors: ["Xanh than", "Đen"],
			unitPrice: 499000,
		},
	].map((model) => ({
		id: model.id,
		slug: model.slug,
		name: model.name,
		categoryId: model.categoryId,
		mediaStatus: "AVAILABLE" as const,
		variants: model.colors.flatMap((color, index) =>
			["S", "M", "L"].map((size) => ({
				id: `${model.id}-${index}-${size.toLowerCase()}`,
				color,
				size,
				unitPrice: model.unitPrice,
				available: 5,
			})),
		),
	})),
);
// Photo numbers per colour; EA26.147 has 3, 2 and 1 photos so the gallery is tested with several per colour.
const productPhotos: Record<string, Record<string, number | number[]>> = {
	"test-skirt": { "Xanh than": 4, Đen: 5 },
	"test-shirt-collar": { Be: 2 },
	"test-shirt-brown": { Nâu: 3 },
	"test-shirt-147": { Xanh: [8, 2, 3], Vàng: [9, 4], Cam: 10 },
	"test-pants-plain": { Nâu: 11, Ghi: 12, Đen: 13, "Trắng kem": 14 },
	"test-skirt-long": { "Xanh than": 15, Đen: 16 },
	"test-shirt": { Hồng: 1, Cam: 6 },
	"test-pants": { Nâu: 7 },
};
const productCodes: Record<string, string> = {
	"test-skirt": "ECV26.002",
	"test-shirt": "EA26.150",
	"test-pants": "EQ26.002",
	"test-nightwear": "BD2026",
	"test-shirt-collar": "EA26.149",
	"test-shirt-brown": "EA26.148",
	"test-shirt-147": "EA26.147",
	"test-pants-plain": "EQ26.001",
	"test-skirt-long": "ECV26.001",
};
function publicProduct(p: Product) {
	const galleryByColor: Record<string, { url: string; alt: string }[]> = {};
	for (const [color, photos] of Object.entries(productPhotos[p.id] ?? {}))
		galleryByColor[color] = [photos].flat().map((index) => ({
			url: `/media/fixture/product-${index}.jpg`,
			alt: `${p.name} · ${color}`,
		}));
	return { ...structuredClone(p), code: productCodes[p.id], galleryByColor };
}
const locations = [
	{ id: 101, parentId: null, name: "Tỉnh/thành thử nghiệm A" },
	{ id: 10101, parentId: 101, name: "Phường thử nghiệm A" },
	{ id: 202, parentId: null, name: "Tỉnh/thành thử nghiệm B" },
	{ id: 20201, parentId: 202, name: "Phường thử nghiệm B" },
];
const normalize = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/đ/g, "d");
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
	carrier: z.infer<typeof carrierSchema>;
	// Customer fee before freeship; freeship is applied on merchandise after discounts at quote time.
	fullFee?: number;
};
type Recipient = z.infer<typeof recipientSchema>;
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
	source: "fixture" | "nhanh";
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
	lines: PricedLine[];
	shippingFee: ShippingFee;
	shipping?: ShippingOption;
	merchandiseTotal: number;
	payableTotal: number | null;
	createdAt: string;
	source: "fixture" | "nhanh";
	// Nhanh mode: row exists before order/add returns; hidden until the source order is confirmed created.
	pendingSource?: boolean;
	sourceOrderId?: number;
};
type Store = {
	shipping: Record<string, ShippingRecord>;
	quotes: Record<string, { owner: string; quote: Quote }>;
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
		}
	>;
	orders: Record<string, { owner: string; customerId?: string; order: Order }>;
};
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
function openNhanh(config: Config) {
	const read = config.nhanh
		? { ok: true as const, settings: config.nhanh }
		: readNhanhSettings();
	if (!read.ok) throw new CommerceError("CRM_UNAVAILABLE", 503);
	const source = sourceRead(() =>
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
export function createCommerce(config: Config) {
	validateConfig(config);
	const nhanh = config.mode === "nhanh" ? openNhanh(config) : null;
	const store = sqliteStore(config.dataDir);
	function campaignCatalog(): PublicProduct[] {
		return nhanh
			? sourceRead(() =>
					nhanh.catalog().products.map(({ sourceModelId, ...p }) => p),
				)
			: products.map(readProduct);
	}
	// Operator publication overrides also prevent buying hidden models.
	function listProducts() {
		const hidden = hiddenSlugs(config.dataDir);
		return withSalePrices(campaignCatalog().filter((p) => !hidden.has(p.slug)));
	}

	function variantHidden(variantId: string) {
		const hidden = hiddenSlugs(config.dataDir);
		if (!hidden.size) return false;
		const all: { slug: string; variants: { id: string }[] }[] = nhanh
			? sourceRead(() => nhanh.catalog().products)
			: products;
		return all.some(
			(p) => hidden.has(p.slug) && p.variants.some((v) => v.id === variantId),
		);
	}
	// Operator pause stops new orders only; recovery of already-sent intents keeps working.
	function assertCheckoutOpen() {
		if (
			(nhanh?.readOnly && !nhanh.dryRunOrders) ||
			checkoutPause(config.dataDir).paused
		)
			throw new CommerceError("CHECKOUT_PAUSED", 503);
	}
	function withSalePrices<
		T extends { variants: { id: string; unitPrice: number }[] },
	>(items: T[]) {
		const flags = promoFlags();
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
					? campaignPrograms(
							campaignSnapshot(config.dataDir),
							campaignCatalog(),
							Date.now(),
						)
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
	function inventory(variantId: string) {
		if (variantHidden(variantId))
			throw new CommerceError("VARIANT_UNAVAILABLE", 409);
		return rawInventory(variantId);
	}
	// Listing already excludes hidden models, so product reads skip the per-variant override lookup.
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
	function readProduct(p: Product) {
		const result = publicProduct(p);
		return {
			...result,
			variants: result.variants.map((v) => rawInventory(v.id)),
		};
	}
	function priced(lines: z.infer<typeof lineSchema>[]) {
		const merged = new Map<string, number>();
		for (const l of lines)
			merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + l.quantity);
		return [...merged].map(([variantId, quantity]) => {
			const variant = inventory(variantId);
			if (quantity > variant.available)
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
		input: { couponCode?: string; usePoints?: number },
	) {
		const flags = promoFlags();
		const now = Date.now();
		const source = promoSource();
		const code = input.couponCode?.trim().toUpperCase();
		let lookupFailed = false;
		const snapshot = flags.campaigns
			? campaignSnapshot(config.dataDir)
			: undefined;
		const [crmFlash, coupon] = await Promise.all([
			flags.flash
				? sourceAsync(() => source.flashPrograms(now))
				: Promise.resolve([]),
			flags.voucher && code
				? source.coupon(code).catch((): Coupon | undefined => {
						lookupFailed = true;
						return undefined;
					})
				: Promise.resolve(undefined),
		]);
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
				findCoupon: (c) => (coupon && coupon.code === c ? coupon : undefined),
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
								couponError:
									lookupFailed && r.couponError === "NOT_FOUND"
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
			// Called inside the order's SQLite transaction: campaigns are re-read there, so a campaign paused or
			// edited after the quote was priced is caught before the order is accepted.
			validAtCommit: () =>
				JSON.stringify(promoFlags()) === JSON.stringify(flags) &&
				fingerprint(
					snapshot && campaignSnapshot(config.dataDir),
					Date.now(),
				) === pricingFingerprint &&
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
			return await promote(base, {
				couponCode: q.promotion?.couponCode,
				usePoints: q.promotion?.usePoints,
			});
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
			...(p.trackingUrl ? { trackingUrl: p.trackingUrl } : {}),
			...(p.deliveredAt ? { deliveredAt: p.deliveredAt } : {}),
			...(p.sourceUpdatedAt
				? { statusUpdatedAt: new Date(p.sourceUpdatedAt * 1000).toISOString() }
				: {}),
		};
	}
	type Repo = Parameters<Parameters<typeof store.transaction>[0]>[0];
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
			!shipment ||
			shipment.fingerprint !== shippingFingerprint(current, q.recipient) ||
			Date.parse(shipment.option.expiresAt) <= Date.now() ||
			applyFree(
				shipment.fullFee ?? shipment.option.customerFee,
				fresh.merchandiseTotal,
			) !== q.shippingFee.amount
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
		const fresh = await freshForLive(source, owner, body.quoteId);
		// A retry of an order already started (same key or same content) resumes it: no new stock check or lock.
		const replay = store.transaction(
			(repo) =>
				!!(
					repo.get("intents", key, owner) ??
					repo.findIntent(owner, "fingerprint", fingerprint)
				),
		);
		const lines = fresh?.lines ?? [];
		if (replay || !lines.length)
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
						...shipment.carrier,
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
			repo.put("orders", publicRef, {
				owner,
				...(customerId ? { customerId } : {}),
				order: {
					recipient: q.recipient,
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
				row.nhanh?.dryRun ? "(chạy thử, chưa gửi Nhanh)" : "Đã tạo trên Nhanh",
				"",
				`Khách: ${order.recipient?.name ?? ""} · ${order.recipient?.mobile ?? ""}`,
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
			store.transaction((repo) => {
				if (row.nhanh) row.nhanh.failed = code;
				repo.put("intents", key, row);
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
		if (row.nhanh.failed) throw rejected(row.nhanh.failed);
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
	return {
		/**
		 * Settles orders whose order/add answer was lost, even when the shopper closed the page: at most once a
		 * minute per data folder, up to 20 orders sent over two minutes ago (order/list first, then the single
		 * resend). One staff alert per order still unsettled after 10 minutes.
		 */
		async recoverStuck(now = Date.now()) {
			if (!nhanh) return 0;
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
		categories: () =>
			nhanh
				? sourceRead(() => nhanh.catalog().categories)
				: structuredClone(categories),
		upcomingCategories: () =>
			nhanh
				? sourceRead(() => nhanh.catalog().upcoming)
				: structuredClone(upcomingCategories),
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
		/** Home banners set in the admin, resolved against these products; null until staff first save a list. */
		homeBanners(
			products: PublicProduct[],
			categories: Category[],
			now = Date.now(),
		) {
			const { banners } = bannerSnapshot(config.dataDir);
			if (!banners) return null;
			return resolveBanners(banners, {
				products,
				categories,
				campaigns: promoFlags().campaigns
					? campaignSnapshot(config.dataDir)
					: { revision: 0, campaigns: [] },
				now,
			});
		},
		inventory,
		// Same source as quote/checkout: Nhanh read-only promotions in nhanh mode, fixture otherwise.
		promotions: promoSource,
		async previewPromotion(input: {
			lines: { variantId: string; quantity: number }[];
			couponCode: string;
		}) {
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
					size,
					filter.color ?? "",
					filter.variantSize ?? "",
					filter.minPrice ?? null,
					filter.maxPrice ?? null,
					filter.sort ?? "default",
					...(promoFlags().campaigns
						? [
								campaignRevision(config.dataDir),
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
				sizes = filterValues(filter.variantSize);
			const categoryNames = new Map(
				(nhanh ? sourceRead(() => nhanh.catalog().categories) : categories).map(
					(c) => [c.id, c.name],
				),
			);
			const effectivePrice = (v: ListedProduct["variants"][number]) =>
				v.saleUnitPrice ?? v.unitPrice;
			const matchesVariant = (v: ListedProduct["variants"][number]) =>
				(!(colors.length || sizes.length) || v.available > 0) &&
				(!colors.length || colors.includes(v.color)) &&
				(!sizes.length || sizes.includes(v.size)) &&
				(filter.minPrice === undefined ||
					effectivePrice(v) >= filter.minPrice) &&
				(filter.maxPrice === undefined || effectivePrice(v) <= filter.maxPrice);
			const rows = catalogRows.filter(
				(p) =>
					(!matches || matches(p, categoryNames.get(p.categoryId))) &&
					(!filter.categoryId || p.categoryId === filter.categoryId) &&
					(!constrained || p.variants.some(matchesVariant)),
			);
			const price = (p: ListedProduct) =>
				Math.min(...p.variants.filter(matchesVariant).map(effectivePrice));

			// Newest first: Nhanh model id (creation order); fixture models were appended over time.
			// Default order is newest first (design: "Mới nhất" is the initial sort); "default" keeps editorial order.
			if (!filter.sort || filter.sort === "newest") {
				const rank = (p: ListedProduct, i: number) =>
					p.id.startsWith("nhanh-model-") ? Number(p.id.slice(12)) : i;
				const order = new Map(rows.map((p, i) => [p.id, rank(p, i)]));
				rows.sort((a, b) => (order.get(b.id) ?? 0) - (order.get(a.id) ?? 0));
			}
			// Units sold in the last 30 days (all channels), for the search panel's best sellers.
			if (filter.sort === "best-selling")
				rows.sort((a, b) => (b.soldRecently ?? 0) - (a.soldRecently ?? 0));
			if (filter.sort === "name-asc")
				rows.sort((a, b) => a.name.localeCompare(b.name, "vi"));
			if (filter.sort === "price-asc" || filter.sort === "price-desc")
				rows.sort((a, b) =>
					!a.variants.length
						? 1
						: !b.variants.length
							? -1
							: filter.sort === "price-asc"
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
		async shippingOptions(owner: string, input: unknown) {
			const body = parse(
				quoteInput
					.omit({
						shippingOptionRef: true,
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
				store.transaction((repo) => {
					for (const row of live) repo.put("shipping", row.option.ref, row);
				});
				return { options: live.map((r) => r.option), expiresAt };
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
			store.transaction((repo) => {
				for (const row of records) repo.put("shipping", row.option.ref, row);
			});
			return { options: records.map((r) => r.option), expiresAt };
		},
		async quote(owner: string, input: unknown) {
			const body = parse(quoteInput, input);
			if (
				body.invoice &&
				!["1", "true"].includes(process.env.INVOICE_ENABLED ?? "")
			)
				throw new CommerceError("INVOICE_NOT_READY", 409);
			validateRecipient(body.recipient);
			const lines = priced(body.lines);
			const promo = await promote(lines, {
				couponCode: body.couponCode,
				usePoints: body.usePoints,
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
					...(body.note ? { note: body.note } : {}),
					...(shipment && fee !== null
						? { shipping: { ...shipment.option, customerFee: fee } }
						: {}),
					...(promo.promotion ? { promotion: promo.promotion } : {}),
					...(body.invoice ? { invoice: body.invoice } : {}),
				};
				repo.put("quotes", q.id, { owner, quote: q });
				return q;
			});
		},
		async checkout(owner: string, input: unknown, customerId?: string) {
			const body = parse(checkoutInput, input),
				key = sha(owner + ":" + body.idempotencyKey),
				fingerprint = sha(
					JSON.stringify({
						quoteId: body.quoteId,
						quoteVersion: body.quoteVersion,
					}),
				);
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
				return result;
			});
		},
		async intent(owner: string, ref: string, customerId?: string) {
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
					order: projectOrder(row.order),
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
			return store.transaction((repo) => {
				const row = repo.getOrder(ref, owner, customerId);
				if (!row || row.order.pendingSource)
					throw new CommerceError("NOT_FOUND", 404);
				const { recovered, pendingSource, sourceOrderId, ...visible } =
					projectOrder(row.order);
				return visible;
			});
		},
	};
}

// "+84 912 345 678", "0912.345.678" → "0912345678"; anything else → "".
function normalizeMobile(value: string) {
	const digits = value.replace(/\D/g, "").replace(/^84(?=\d{9}$)/, "0");
	return /^0\d{9}$/.test(digits) ? digits : "";
}

// Mapping only: not a live transport. Public DTO never includes costs or credentials.
export function normalizeNhanhProduct(input: unknown, depotId: number) {
	try {
		const v = mapProduct(input, depotId);
		return {
			sourceVariantId: v.sourceVariantId,
			sourceParentId: v.sourceParentId,
			code: v.code,
			name: v.name,
			retailPrice: v.unitPrice,
			available: v.available,
			images: v.images,
		};
	} catch (e) {
		if (e instanceof NhanhError)
			throw new CommerceError(
				e.code === "INVALID_SOURCE_PRODUCT" ? "INVALID_INPUT" : e.code,
				e.code === "INVALID_SOURCE_PRODUCT" ? 400 : 503,
			);
		throw e;
	}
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
