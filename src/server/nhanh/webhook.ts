import { createHash, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { partialReturnOrderId } from "./orders";

// Nhanh webhooks (POST JSON, header Authorization = verify token set on the app). Docs advise: store first,
// answer 200 fast, process later; Nhanh retries up to 3 times and disables slow or failing endpoints.
export const WEBHOOK_EVENTS = [
	"webhooksEnabled",
	"appUninstalled",
	"orderAdd",
	"orderUpdate",
	"orderDelete",
	"orderPartialReturn",
	"productAdd",
	"productUpdate",
	"productDelete",
	"inventoryChange",
] as const;
const MAX_BYTES = 2 * 1024 * 1024;
// Processed events are kept (payload cleared) only long enough to dedupe Nhanh's retries.
const KEEP_PROCESSED_MS = 7 * 24 * 3600_000;
// Nhanh retries within seconds. The same body arriving later is a new event: stock that goes back to a value it had
// before ("còn 1" again) sends a byte-identical inventoryChange, which must not be dropped as a retry.
const RETRY_WINDOW_MS = 2 * 60_000;

// Nhanh sends order events for every order of the business (Live, Facebook, POS…). The website tracks only the
// orders it created (appOrderId "ELIMAZ-…"), so other orders and their customers' details are never stored.
const ORDER_EVENTS: ReadonlySet<string> = new Set(["orderAdd", "orderUpdate"]);
export function isWebsiteOrder(data: unknown) {
	const r = z
		.object({ channel: z.object({ appOrderId: z.string() }) })
		.safeParse(data);
	return r.success && r.data.channel.appOrderId.startsWith("ELIMAZ-");
}

const bodySchema = z.object({
	event: z.enum(WEBHOOK_EVENTS),
	businessId: z.coerce.number().int().positive().optional(),
	data: z.unknown().optional(),
});

function inbox(dataDir: string) {
	const dir = resolve(/*turbopackIgnore: true*/ dataDir);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, "nhanh.sqlite");
	const db = new Database(file, { timeout: 5000 });
	chmodSync(file, 0o600);
	db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.exec(
		"CREATE TABLE IF NOT EXISTS nhanh_webhook_inbox(id TEXT PRIMARY KEY, event TEXT NOT NULL, business_id INTEGER, payload TEXT NOT NULL CHECK(json_valid(payload)), received_at INTEGER NOT NULL, processed_at INTEGER, error TEXT); CREATE INDEX IF NOT EXISTS nhanh_inbox_pending ON nhanh_webhook_inbox(processed_at, received_at)",
	);
	// Rows stored before the retry window used the body hash as their id.
	const columns = db
		.prepare("PRAGMA table_info(nhanh_webhook_inbox)")
		.all() as { name: string }[];
	if (!columns.some((c) => c.name === "hash"))
		db.exec(
			"ALTER TABLE nhanh_webhook_inbox ADD COLUMN hash TEXT; UPDATE nhanh_webhook_inbox SET hash=id",
		);
	db.exec(
		"CREATE INDEX IF NOT EXISTS nhanh_inbox_hash ON nhanh_webhook_inbox(hash, received_at)",
	);
	return db;
}

// Arrival time of the newest stored event per data dir (this process), so readers apply the inbox only when
// something new came in instead of opening it on every request.
const lastReceived = new Map<string, number>();
export function webhookReceivedAt(dataDir: string) {
	return lastReceived.get(resolve(/*turbopackIgnore: true*/ dataDir)) ?? 0;
}

function sameToken(given: string | null, expected: string) {
	if (!given) return false;
	const a = Buffer.from(given),
		b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

export async function receiveWebhook(
	request: Request,
	config: {
		token: string | null;
		businessId: number | null;
		dataDir: string;
		now?: () => number;
	},
): Promise<{
	status: number;
	duplicate?: boolean;
	event?: string;
	ignored?: boolean;
}> {
	// Not configured: behave as if the endpoint does not exist rather than accepting unauthenticated data.
	if (!config.token) return { status: 404 };
	if (!sameToken(request.headers.get("authorization"), config.token))
		return { status: 401 };
	const length = Number(request.headers.get("content-length") ?? 0);
	if (length > MAX_BYTES) return { status: 413 };
	const text = await request.text();
	if (Buffer.byteLength(text) > MAX_BYTES) return { status: 413 };
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return { status: 400 };
	}
	const parsed = bodySchema.safeParse(json);
	if (!parsed.success) return { status: 400 };
	const { event, businessId } = parsed.data;
	if (event === "webhooksEnabled") return { status: 200, event };
	if (config.businessId && businessId !== config.businessId)
		return { status: 403 };
	// Answer 200 so Nhanh does not retry, but keep nothing.
	if (
		(ORDER_EVENTS.has(event) && !isWebsiteOrder(parsed.data.data)) ||
		(event === "orderPartialReturn" && !partialReturnOrderId(parsed.data.data))
	)
		return { status: 200, event, ignored: true };
	const db = inbox(config.dataDir);
	try {
		// Retries carry the same body: an identical body inside the retry window is a duplicate. Order of events is
		// resolved later by arrival time.
		const hash = createHash("sha256").update(text).digest("hex");
		const at = (config.now ?? Date.now)();
		const r = db
			.transaction(() => {
				const seen = db
					.prepare(
						"SELECT 1 FROM nhanh_webhook_inbox WHERE hash=? AND received_at>?",
					)
					.get(hash, at - RETRY_WINDOW_MS);
				if (seen) return { changes: 0 };
				return db
					.prepare(
						"INSERT INTO nhanh_webhook_inbox(id,hash,event,business_id,payload,received_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
					)
					.run(`${hash}:${at}`, hash, event, businessId ?? null, text, at);
			})
			.immediate();
		if (r.changes)
			lastReceived.set(
				resolve(/*turbopackIgnore: true*/ config.dataDir),
				Date.now(),
			);
		return { status: 200, duplicate: r.changes === 0, event };
	} finally {
		db.close();
	}
}

export function pendingWebhooks(dataDir: string, limit = 100) {
	const db = inbox(dataDir);
	try {
		return db
			.prepare(
				"SELECT id,event,payload,received_at receivedAt FROM nhanh_webhook_inbox WHERE processed_at IS NULL ORDER BY received_at LIMIT ?",
			)
			.all(limit) as {
			id: string;
			event: string;
			payload: string;
			receivedAt: number;
		}[];
	} finally {
		db.close();
	}
}

export function markWebhook(dataDir: string, id: string, error?: string) {
	const db = inbox(dataDir);
	try {
		// Applied events no longer need their payload; failed ones keep it for review.
		db.prepare(
			"UPDATE nhanh_webhook_inbox SET processed_at=?, error=?, payload=CASE WHEN ? IS NULL THEN '{}' ELSE payload END WHERE id=?",
		).run(Date.now(), error ?? null, error ?? null, id);
	} finally {
		db.close();
	}
}

/**
 * Data minimisation for rows stored before the filters above: drop other channels' order events, clear payloads
 * of applied events, and forget processed rows once Nhanh can no longer retry them. Failed rows stay for review.
 */
export function purgeWebhooks(dataDir: string, now = Date.now()) {
	const db = inbox(dataDir);
	try {
		const isWeb = db
			.prepare(
				"SELECT id, event, payload FROM nhanh_webhook_inbox WHERE event IN ('orderAdd','orderUpdate','orderPartialReturn') AND payload <> '{}'",
			)
			.all() as { id: string; event: string; payload: string }[];
		const drop = db.prepare("DELETE FROM nhanh_webhook_inbox WHERE id=?");
		let removed = 0;
		for (const row of isWeb) {
			let data: unknown;
			try {
				data = (JSON.parse(row.payload) as { data?: unknown }).data;
			} catch {
				data = undefined;
			}
			const website =
				row.event === "orderPartialReturn"
					? partialReturnOrderId(data) !== null
					: isWebsiteOrder(data);
			if (!website) removed += drop.run(row.id).changes;
		}
		const cleared = db
			.prepare(
				"UPDATE nhanh_webhook_inbox SET payload='{}' WHERE processed_at IS NOT NULL AND error IS NULL AND payload <> '{}'",
			)
			.run().changes;
		const expired = db
			.prepare(
				"DELETE FROM nhanh_webhook_inbox WHERE processed_at IS NOT NULL AND error IS NULL AND processed_at < ?",
			)
			.run(now - KEEP_PROCESSED_MS).changes;
		return { removed, cleared, expired };
	} finally {
		db.close();
	}
}
