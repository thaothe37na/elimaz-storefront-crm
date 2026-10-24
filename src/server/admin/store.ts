import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

// Website-side operator settings (spec 07/S10): publication overrides, checkout pause, audit, login throttling.
// Nhanh stays the owner of products/stock/orders; nothing here changes CRM data.
function open(dataDir: string) {
	const dir = resolve(/*turbopackIgnore: true*/ dataDir);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, "admin.sqlite");
	const db = new Database(file, { timeout: 5000 });
	chmodSync(file, 0o600);
	db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.exec(`
CREATE TABLE IF NOT EXISTS admin_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admin_hidden_products(slug TEXT PRIMARY KEY, reason TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL CHECK(json_valid(detail)));
CREATE TABLE IF NOT EXISTS admin_login_attempts(key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS admin_login_attempts_key ON admin_login_attempts(key, at);
`);
	return db;
}
function use<T>(dataDir: string, fn: (db: Database.Database) => T): T {
	const db = open(dataDir);
	try {
		return fn(db);
	} finally {
		db.close();
	}
}

export type CheckoutPause = {
	paused: boolean;
	reason?: string;
	at?: number;
	by?: string;
};
export function checkoutPause(dataDir: string): CheckoutPause {
	return use(dataDir, (db) => {
		const row = db
			.prepare("SELECT value FROM admin_settings WHERE key='checkoutPause'")
			.get() as { value: string } | undefined;
		return row ? (JSON.parse(row.value) as CheckoutPause) : { paused: false };
	});
}
export function hiddenSlugs(dataDir: string): Set<string> {
	return use(
		dataDir,
		(db) =>
			new Set(
				(
					db.prepare("SELECT slug FROM admin_hidden_products").all() as {
						slug: string;
					}[]
				).map((r) => r.slug),
			),
	);
}
export function hiddenProducts(dataDir: string) {
	return use(
		dataDir,
		(db) =>
			db
				.prepare(
					"SELECT slug, reason, at, by FROM admin_hidden_products ORDER BY at DESC",
				)
				.all() as {
				slug: string;
				reason: string;
				at: number;
				by: string;
			}[],
	);
}

// Every operator change is written together with its audit row.
export function setCheckoutPause(
	dataDir: string,
	actor: string,
	paused: boolean,
	reason?: string,
) {
	use(dataDir, (db) =>
		db.transaction(() => {
			const value: CheckoutPause = paused
				? { paused, reason, at: Date.now(), by: actor }
				: { paused: false };
			db.prepare(
				"INSERT INTO admin_settings(key,value) VALUES('checkoutPause',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
			).run(JSON.stringify(value));
			audit(db, actor, paused ? "checkout.pause" : "checkout.resume", {
				reason: reason ?? null,
			});
		})(),
	);
}
export function setHidden(
	dataDir: string,
	actor: string,
	slug: string,
	hidden: boolean,
	reason = "",
) {
	use(dataDir, (db) =>
		db.transaction(() => {
			if (hidden)
				db.prepare(
					"INSERT INTO admin_hidden_products(slug,reason,at,by) VALUES(?,?,?,?) ON CONFLICT(slug) DO UPDATE SET reason=excluded.reason,at=excluded.at,by=excluded.by",
				).run(slug, reason, Date.now(), actor);
			else
				db.prepare("DELETE FROM admin_hidden_products WHERE slug=?").run(slug);
			audit(db, actor, hidden ? "product.hide" : "product.show", {
				slug,
				reason,
			});
		})(),
	);
}
export function recordAudit(
	dataDir: string,
	actor: string,
	action: string,
	detail: Record<string, unknown> = {},
) {
	use(dataDir, (db) => audit(db, actor, action, detail));
}
function audit(
	db: Database.Database,
	actor: string,
	action: string,
	detail: Record<string, unknown>,
) {
	db.prepare(
		"INSERT INTO admin_audit(at,actor,action,detail) VALUES(?,?,?,?)",
	).run(Date.now(), actor, action, JSON.stringify(detail));
}
export function auditLog(dataDir: string, limit = 100) {
	return use(dataDir, (db) =>
		(
			db
				.prepare(
					"SELECT at, actor, action, detail FROM admin_audit ORDER BY id DESC LIMIT ?",
				)
				.all(limit) as {
				at: number;
				actor: string;
				action: string;
				detail: string;
			}[]
		).map((r) => ({
			...r,
			at: new Date(r.at).toISOString(),
			detail: JSON.parse(r.detail),
		})),
	);
}
// Database-backed throttle: `limit` failures per key (5 by default) per 15 minutes.
export function loginAllowed(
	dataDir: string,
	key: string,
	now = Date.now(),
	limit = 5,
) {
	return use(dataDir, (db) => {
		db.prepare("DELETE FROM admin_login_attempts WHERE at < ?").run(
			now - 15 * 60000,
		);
		const n = db
			.prepare("SELECT count(*) n FROM admin_login_attempts WHERE key=?")
			.get(key) as { n: number };
		return n.n < limit;
	});
}
export function recordFailedLogin(dataDir: string, key: string) {
	use(dataDir, (db) =>
		db
			.prepare("INSERT INTO admin_login_attempts(key,at) VALUES(?,?)")
			.run(key, Date.now()),
	);
}
