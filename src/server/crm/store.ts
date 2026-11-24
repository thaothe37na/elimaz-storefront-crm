// Local copy of the CRM web catalogue (Task 211, M5-28): crm.sqlite in the data folder. Products are kept as the CRM
// sent them (WebProduct JSON); a variant index lets checkout find one SKU without loading the catalogue. Sync state
// (change-feed mark, ETags, taxonomy, sold 30 days, locations, last good sync) lives in crm_state. No personal data.
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import type { CrmSchemas } from "./client";

export type CrmWebProduct = CrmSchemas["WebProduct"];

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
