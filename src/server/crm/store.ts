// Local copy of the CRM web catalogue (Task 211, M5-28): crm.sqlite in the data folder. Products are kept as the CRM
// sent them (WebProduct JSON); a variant index lets checkout find one SKU without loading the catalogue. Sync state
// (change-feed mark, ETags, taxonomy, sold 30 days, locations, last good sync) lives in crm_state. Task 212 adds
// crm_orders: the status of each website order as the CRM order feed reports it (externalRef, statuses, dates; no
// personal data). Writing it never changes the catalogue revision.
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import type { CrmSchemas } from "./client";

export type CrmWebProduct = CrmSchemas["WebProduct"];

/**
 * One flash-sale buy (Task 217), kept on the website server per browser session and item: the Idempotency-Key and
 * externalRef made on the first click, the last X-Attempt sent, and the CRM's final answer once it came. The phone is
 * the shopper's own (needed again to complete the order); this file is 0600 like commerce.sqlite and never logged.
 */
export type FlashRecord = {
	itemId: string;
	saleId: string;
	key: string;
	externalRef: string;
	phone: string;
	attempt: number;
	/** Item as it was offered when the buy started (shown on the hold page). */
	variantId: string;
	productId: string;
	salePrice: number;
	regularPrice: number;
	saleName: string;
	result?: "bought" | "sold_out" | "over_limit" | "not_open";
	code?: string;
	expiresAt?: string;
	/** Set once webFlashComplete answered 200 (the order is in the CRM) or 422 hold_expired. */
	completed?: { code: string; grandTotal: number };
	expired?: boolean;
	/** The last "Hoàn tất" sent, kept before it goes out: when its answer is lost and the time runs out, the website asks
	 * the CRM again with exactly this (29/12/2026). `order` is the website's own copy of the order, for the order page. */
	completing?: { key: string; body: unknown; order: unknown };
};

function open(dir: string) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, "crm.sqlite");
	const db = new Database(file, { timeout: 5000 });
	chmodSync(file, 0o600);
	db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.exec(`
CREATE TABLE IF NOT EXISTS crm_products(id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)));
CREATE TABLE IF NOT EXISTS crm_variants(id TEXT PRIMARY KEY, product_id TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS crm_variants_product ON crm_variants(product_id);
CREATE TABLE IF NOT EXISTS crm_state(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS crm_orders(external_ref TEXT PRIMARY KEY, status TEXT NOT NULL, display_status TEXT NOT NULL,
 shipment_status TEXT, delivered_at TEXT, changed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS crm_flash(owner TEXT NOT NULL, item_id TEXT NOT NULL, external_ref TEXT NOT NULL UNIQUE,
 payload TEXT NOT NULL CHECK(json_valid(payload)), updated_at INTEGER NOT NULL, PRIMARY KEY(owner, item_id));
CREATE TABLE IF NOT EXISTS crm_clicks(click_id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)),
 created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL);
`);
	return db;
}

// One connection per data folder for the life of the process (createCommerce runs per request).
const connections = new Map<string, Database.Database>();
const revisions = new Map<string, number>();
function connection(key: string) {
	let db = connections.get(key);
	if (!db?.open) {
		db = open(key);
		connections.set(key, db);
	}
	return db;
}
/** Closes every cached connection (tests). */
export function closeCrmStores() {
	for (const db of connections.values()) if (db.open) db.close();
	connections.clear();
	revisions.clear();
}

export function createCrmStore(dataDir: string) {
	const key = resolve(/*turbopackIgnore: true*/ dataDir);
	const db = () => connection(key);
	const bump = () => revisions.set(key, (revisions.get(key) ?? 0) + 1);

	function write(d: Database.Database, items: CrmWebProduct[]) {
		const product = d.prepare(
			"INSERT INTO crm_products(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
		);
		const dropVariants = d.prepare(
			"DELETE FROM crm_variants WHERE product_id=?",
		);
		const variant = d.prepare(
			"INSERT INTO crm_variants(id,product_id) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET product_id=excluded.product_id",
		);
		for (const p of items) {
			product.run(p.id, JSON.stringify(p));
			dropVariants.run(p.id);
			for (const v of p.variants) variant.run(v.id, p.id);
		}
	}
	function drop(d: Database.Database, ids: string[]) {
		const product = d.prepare("DELETE FROM crm_products WHERE id=?");
		const variants = d.prepare("DELETE FROM crm_variants WHERE product_id=?");
		for (const id of ids) {
			product.run(id);
			variants.run(id);
		}
	}

	return {
		count(): number {
			return (
				db().prepare("SELECT count(*) AS n FROM crm_products").get() as {
					n: number;
				}
			).n;
		},
		all(): CrmWebProduct[] {
			return (
				db().prepare("SELECT payload FROM crm_products ORDER BY id").all() as {
					payload: string;
				}[]
			).map((r) => JSON.parse(r.payload));
		},
		/** The product holding this CRM variant id, or null. */
		productOfVariant(variantId: string): CrmWebProduct | null {
			const row = db()
				.prepare(
					"SELECT p.payload FROM crm_variants v JOIN crm_products p ON p.id=v.product_id WHERE v.id=?",
				)
				.get(variantId) as { payload: string } | undefined;
			return row ? JSON.parse(row.payload) : null;
		},
		/** Whole catalogue in one transaction (first copy, reload): readers never see half of it. */
		replaceAll(items: CrmWebProduct[], state: Record<string, string> = {}) {
			const d = db();
			d.transaction(() => {
				d.exec("DELETE FROM crm_products; DELETE FROM crm_variants;");
				write(d, items);
				for (const [k, v] of Object.entries(state)) setState(d, k, v);
			})();
			bump();
		},
		/** Changed products: upsert those the CRM returned, remove the ids it did not (deleted, seller stopped). */
		apply(
			upserts: CrmWebProduct[],
			removals: string[],
			state: Record<string, string> = {},
		) {
			const d = db();
			d.transaction(() => {
				write(d, upserts);
				drop(d, removals);
				for (const [k, v] of Object.entries(state)) setState(d, k, v);
			})();
			// A round with no product change (only the feed mark moved) keeps the built catalogue.
			if (upserts.length || removals.length) bump();
		},
		getState(k: string): string | null {
			const row = db()
				.prepare("SELECT value FROM crm_state WHERE key=?")
				.get(k) as { value: string } | undefined;
			return row?.value ?? null;
		},
		/** Bookkeeping (schedule, feed mark, alert): the built catalogue stays valid. */
		setState(k: string, v: string) {
			setState(db(), k, v);
		},
		/** Data the catalogue is built from (taxonomy, sold 30 days): readers rebuild. */
		setData(k: string, v: string) {
			setState(db(), k, v);
			bump();
		},
		/** Order feed rows written over by externalRef, with the feed mark, in one transaction. */
		putOrders(
			rows: {
				externalRef: string;
				status: string;
				displayStatus: string;
				shipmentStatus?: string;
				deliveredAt?: string;
				changedAt: string;
			}[],
			state: Record<string, string> = {},
		) {
			const d = db();
			const put = d.prepare(
				"INSERT INTO crm_orders(external_ref,status,display_status,shipment_status,delivered_at,changed_at) VALUES(?,?,?,?,?,?) ON CONFLICT(external_ref) DO UPDATE SET status=excluded.status,display_status=excluded.display_status,shipment_status=excluded.shipment_status,delivered_at=excluded.delivered_at,changed_at=excluded.changed_at WHERE excluded.changed_at>=crm_orders.changed_at",
			);
			d.transaction(() => {
				for (const r of rows)
					put.run(
						r.externalRef,
						r.status,
						r.displayStatus,
						r.shipmentStatus ?? null,
						r.deliveredAt ?? null,
						r.changedAt,
					);
				for (const [k, v] of Object.entries(state)) setState(d, k, v);
			})();
		},
		/** The feed's last word on one website order, or null when the feed has not reported it. */
		orderProjection(externalRef: string) {
			const row = db()
				.prepare(
					"SELECT external_ref, status, display_status, shipment_status, delivered_at, changed_at FROM crm_orders WHERE external_ref=?",
				)
				.get(externalRef) as
				| {
						external_ref: string;
						status: string;
						display_status: string;
						shipment_status: string | null;
						delivered_at: string | null;
						changed_at: string;
				  }
				| undefined;
			if (!row) return null;
			return {
				externalRef: row.external_ref,
				status: row.status,
				displayStatus: row.display_status,
				...(row.shipment_status ? { shipmentStatus: row.shipment_status } : {}),
				...(row.delivered_at ? { deliveredAt: row.delivered_at } : {}),
				changedAt: row.changed_at,
			};
		},
		/** Task 217: the shopper's flash-sale buy of one item (key, attempt, result), per browser session. */
		flashGet(owner: string, itemId: string): FlashRecord | null {
			const row = db()
				.prepare("SELECT payload FROM crm_flash WHERE owner=? AND item_id=?")
				.get(owner, itemId) as { payload: string } | undefined;
			return row ? (JSON.parse(row.payload) as FlashRecord) : null;
		},
		/** The buy behind a hold page, only for the session that made it. */
		flashByRef(owner: string, externalRef: string): FlashRecord | null {
			const row = db()
				.prepare(
					"SELECT payload FROM crm_flash WHERE owner=? AND external_ref=?",
				)
				.get(owner, externalRef) as { payload: string } | undefined;
			return row ? (JSON.parse(row.payload) as FlashRecord) : null;
		},
		flashPut(owner: string, r: FlashRecord, now = Date.now()) {
			const d = db();
			d.transaction(() => {
				// Old rows go (a sale lasts at most 7 days; holds 30 minutes): the table stays small.
				d.prepare("DELETE FROM crm_flash WHERE updated_at<?").run(
					now - 14 * 86_400_000,
				);
				d.prepare(
					"INSERT INTO crm_flash(owner,item_id,external_ref,payload,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(owner,item_id) DO UPDATE SET external_ref=excluded.external_ref,payload=excluded.payload,updated_at=excluded.updated_at",
				).run(owner, r.itemId, r.externalRef, JSON.stringify(r), now);
			})();
		},
		/** Affiliate clicks the CRM has not taken yet (webAffiliateRecordClick body, resent under the same clickId). */
		clickPut(clickId: string, payload: unknown, now = Date.now()) {
			db()
				.prepare(
					"INSERT OR IGNORE INTO crm_clicks(click_id,payload,created_at,next_at) VALUES(?,?,?,?)",
				)
				.run(clickId, JSON.stringify(payload), now, now + 30_000);
		},
		/** Due clicks (oldest first); rows older than maxAgeMs are dropped first. */
		clickDue(now: number, maxAgeMs: number, limit = 20) {
			const d = db();
			d.prepare("DELETE FROM crm_clicks WHERE created_at<?").run(
				now - maxAgeMs,
			);
			return (
				d
					.prepare(
						"SELECT click_id, payload, attempts FROM crm_clicks WHERE next_at<=? ORDER BY created_at LIMIT ?",
					)
					.all(now, limit) as {
					click_id: string;
					payload: string;
					attempts: number;
				}[]
			).map((r) => ({
				clickId: r.click_id,
				body: JSON.parse(r.payload),
				attempts: r.attempts,
			}));
		},
		clickDone(clickId: string) {
			db().prepare("DELETE FROM crm_clicks WHERE click_id=?").run(clickId);
		},
		clickRetryAt(clickId: string, nextAt: number) {
			db()
				.prepare(
					"UPDATE crm_clicks SET attempts=attempts+1, next_at=? WHERE click_id=?",
				)
				.run(nextAt, clickId);
		},
		/** Changes on every write here and on commits from any other connection. */
		revision(): string {
			const external = db().pragma("data_version", { simple: true });
			return `${revisions.get(key) ?? 0}:${external}`;
		},
	};
}
function setState(d: Database.Database, k: string, v: string) {
	d.prepare(
		"INSERT INTO crm_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
	).run(k, v);
}
export type CrmStore = ReturnType<typeof createCrmStore>;
