import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

// Server-only Nhanh POS Open API v3 settings. Business values (fee, depot, carriers) come from Nhanh itself;
// only identifiers, secrets and the website-side freeship threshold are configured here.
const id = z.coerce.number().int().positive();
const settingsSchema = z.object({
	appId: id,
	businessId: id,
	secretKey: z.string().min(8),
	depotId: id,
	shipConnection: z.coerce.number().pipe(z.union([z.literal(1), z.literal(2)])),
	locationVersion: z.enum(["v1", "v2"]).default("v2"),
	sourceName: z.string().min(1).max(100).default("Website"),
	freeShipThreshold: z.coerce
		.number()
		.int()
		.nonnegative()
		.nullable()
		.default(null),
	webhookToken: z.string().min(24).nullable().default(null),
	baseUrl: z.url().default("https://pos.open.nhanh.vn"),
	// Only these Nhanh price lists are web flash sales; other lists (wholesale, agents) are never applied.
	flashPriceListIds: z.array(id).default([]),
	// Read-only trial against the real CRM: order/add is refused locally and checkout stays paused.
	readOnly: z.boolean().default(false),
	// Dry run (only with readOnly): checkout builds the exact order/add payload and saves it locally, never sends it.
	dryRunOrders: z.boolean().optional(),
	// Hide models without any photo from the web catalog (default on).
	requireImages: z.boolean().optional(),
	// One delivery choice: first available of these carriers (empty = list every service Nhanh returns).
	preferredCarriers: z.array(z.string().min(1)).optional(),
	// Shop carrier account per carrier id (type 2) when a carrier has several accounts. order/list does not
	// expose it; staff use BEST_ElimazFS1 (709) on every Best order in the CRM (checked 22/10, read-only).
	carrierAccounts: z.record(z.string(), id).optional(),
	// Trial of real order creation: this text leads every web order's note in the CRM (e.g. "ĐƠN TEST …").
	testOrderNote: z.string().min(1).max(200).optional(),
	dataDir: z.string(),
});
export type NhanhSettings = z.infer<typeof settingsSchema>;
export type StoredToken = {
	accessToken: string;
	expiredAt: number;
	businessId: number;
	depotIds: unknown[];
	permissions: unknown[];
};

export function readNhanhSettings(
	env: Record<string, string | undefined> = process.env,
): { ok: true; settings: NhanhSettings } | { ok: false; missing: string[] } {
	const raw = {
		appId: env.NHANH_APP_ID,
		businessId: env.NHANH_BUSINESS_ID,
		secretKey: env.NHANH_SECRET_KEY,
		depotId: env.NHANH_DEPOT_ID,
		shipConnection: env.NHANH_SHIP_CONNECTION,
		locationVersion: env.NHANH_LOCATION_VERSION || undefined,
		sourceName: env.NHANH_SOURCE_NAME || undefined,
		freeShipThreshold: env.NHANH_FREE_SHIP_THRESHOLD || null,
		webhookToken: env.NHANH_WEBHOOK_TOKEN || null,
		baseUrl: env.NHANH_BASE_URL || undefined,
		flashPriceListIds: (env.NHANH_FLASH_PRICE_LIST_IDS ?? "")
			.split(",")
			.map((x) => x.trim())
			.filter(Boolean),
		readOnly: env.NHANH_READ_ONLY === "1",
		requireImages: env.NHANH_REQUIRE_IMAGES !== "0",
		preferredCarriers: (
			env.NHANH_PREFERRED_CARRIERS ?? "Best Express,SPX,Viettel Post"
		)
			.split(",")
			.map((x) => x.trim())
			.filter(Boolean),
		carrierAccounts: Object.fromEntries(
			(env.NHANH_CARRIER_ACCOUNTS ?? "26:709")
				.split(",")
				.map((x) => x.split(":").map((v) => v.trim()))
				.filter((x) => x.length === 2 && x[0] && x[1]),
		),
		dryRunOrders:
			env.NHANH_READ_ONLY === "1" && env.NHANH_DRY_RUN_ORDERS === "1",
		testOrderNote: env.NHANH_TEST_ORDER_NOTE?.trim() || undefined,
		dataDir: resolve(
			/*turbopackIgnore: true*/ env.NHANH_DATA_DIR ??
				env.FIXTURE_DATA_DIR ??
				".fixture-data",
		),
	};
	const parsed = settingsSchema.safeParse(raw);
	if (parsed.success) return { ok: true, settings: parsed.data };
	return {
		ok: false,
		missing: [...new Set(parsed.error.issues.map((i) => String(i.path[0])))],
	};
}

// The access token is issued by the OAuth exchange and lasts one year; keep it in a private file, never in the browser.
const tokenSchema = z.object({
	accessToken: z.string().min(32),
	expiredAt: z.number().int().positive(),
	businessId: z.number().int().positive(),
	depotIds: z.array(z.unknown()).default([]),
	permissions: z.array(z.unknown()).default([]),
});
function tokenFile(dataDir: string) {
	return join(dataDir, "nhanh-token.json");
}
export function readStoredToken(dataDir: string): StoredToken | null {
	const file = tokenFile(dataDir);
	if (!existsSync(file)) return null;
	const parsed = tokenSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
	return parsed.success ? parsed.data : null;
}
export function writeStoredToken(dataDir: string, token: StoredToken) {
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const file = tokenFile(dataDir);
	writeFileSync(file, JSON.stringify(tokenSchema.parse(token)), {
		mode: 0o600,
	});
	chmodSync(file, 0o600);
}
