import { createHash, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";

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
	return db;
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
): Promise<{ status: number; duplicate?: boolean; event?: string }> {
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
	const db = inbox(config.dataDir);
	try {
		// Retries carry the same body: dedupe by content hash. Order of events is resolved later by updatedAt.
		const id = createHash("sha256").update(text).digest("hex");
		const r = db
			.prepare(
				"INSERT INTO nhanh_webhook_inbox(id,event,business_id,payload,received_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
			)
			.run(id, event, businessId ?? null, text, (config.now ?? Date.now)());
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
		db.prepare(
			"UPDATE nhanh_webhook_inbox SET processed_at=?, error=? WHERE id=?",
		).run(Date.now(), error ?? null, id);
	} finally {
		db.close();
	}
}
