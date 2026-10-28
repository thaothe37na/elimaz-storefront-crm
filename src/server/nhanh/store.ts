import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import type { SourceVariant } from "./mapping";

// Website-side snapshot of the Nhanh catalog (spec 17: minimal, keyed reads; Nhanh stays the source of truth).
// Reads are synchronous so server components can render from the last successful sync without a network wait.
export type ModelRow = {
	id: number;
	name: string;
	code: string;
	categoryId: number | null;
	images: string[];
	/** Nhanh createdAt (unix seconds) of the model; drives the "Mới" label. */
	createdAt?: number | null;
	/** Nhanh label ids (product/list tagIds); names come from product/tags. */
	tagIds?: number[] | null;
	/** Nhanh "Xuất xứ" (product/list countryName); "" = none set, null = unknown (webhook rows). */
	origin?: string | null;
	/** Nhanh brand id (product/list brandId); 0 = none set, null = unknown (webhook rows). Names from product/brand. */
	brandId?: number | null;
};
export type VariantRow = SourceVariant & {
	syncedAt: number;
	/** Nhanh "Xuất xứ" set on this SKU; "" = none, null/absent = unknown (webhook rows keep the stored one). */
	origin?: string | null;
	/** Nhanh brand id set on this SKU; 0 = none, null/absent = unknown (webhook rows keep the stored one). */
	brandId?: number | null;
};
export type LocationRow = { id: number; parentId: number | null; name: string };

function open(dataDir: string) {
	const dir = resolve(/*turbopackIgnore: true*/ dataDir);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, "nhanh.sqlite");
	const db = new Database(file, { timeout: 5000 });
	chmodSync(file, 0o600);
	db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.exec(`
CREATE TABLE IF NOT EXISTS nhanh_models(id INTEGER PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)));
CREATE TABLE IF NOT EXISTS nhanh_variants(id INTEGER PRIMARY KEY, model_id INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)));
CREATE INDEX IF NOT EXISTS nhanh_variants_model ON nhanh_variants(model_id);
CREATE TABLE IF NOT EXISTS nhanh_categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER);
CREATE TABLE IF NOT EXISTS nhanh_locations(version TEXT NOT NULL, id INTEGER NOT NULL, parent_id INTEGER, name TEXT NOT NULL, PRIMARY KEY(version,id));
CREATE INDEX IF NOT EXISTS nhanh_locations_parent ON nhanh_locations(version,parent_id);
CREATE TABLE IF NOT EXISTS nhanh_state(key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
	return db;
}

// One connection per data dir for the life of the server process: opening the file (and its DDL) on every read
// cost more than the reads themselves. WAL keeps the sync and webhook writers compatible.
const connections = new Map<string, Database.Database>();
// Snapshot version that readers cache derived data against. Two parts: a counter bumped on every write through
// this process's connection, and SQLite's data_version, which changes when any other connection or process
// commits (a second container, a restore script). Either change invalidates caches; reading it costs microseconds.
const revisions = new Map<string, number>();
function connection(dataDir: string) {
	const key = resolve(/*turbopackIgnore: true*/ dataDir);
	let db = connections.get(key);
	if (!db?.open) {
		db = open(dataDir);
		connections.set(key, db);
	}
	return db;
}
export function catalogRevision(dataDir: string) {
	const key = resolve(/*turbopackIgnore: true*/ dataDir);
	const external = connection(dataDir).pragma("data_version", {
		simple: true,
	});
	return `${revisions.get(key) ?? 0}:${external}`;
}

export function createNhanhStore(dataDir: string) {
	const key = resolve(/*turbopackIgnore: true*/ dataDir);
	function use<T>(fn: (db: Database.Database) => T): T {
		return fn(connection(dataDir));
	}
	const bump = () => revisions.set(key, (revisions.get(key) ?? 0) + 1);
	return {
		getState(key: string): string | null {
			return use(
				(db) =>
					(
						db.prepare("SELECT value FROM nhanh_state WHERE key=?").get(key) as
							| { value: string }
							| undefined
					)?.value ?? null,
			);
		},
		setState(key: string, value: string) {
			bump();
			use((db) =>
				db
					.prepare(
						"INSERT INTO nhanh_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
					)
					.run(key, value),
			);
		},
		/** Every state row whose key starts with `prefix` (e.g. "order:"), as [key, value]. */
		stateEntries(prefix: string): [string, string][] {
			return use((db) =>
				(
					db
						.prepare(
							"SELECT key, value FROM nhanh_state WHERE key >= ? AND key < ? ORDER BY key",
						)
						.all(prefix, `${prefix}\uffff`) as { key: string; value: string }[]
				).map((r) => [r.key, r.value]),
			);
		},
		// One transaction per page: a failed sync never leaves half a page written.
		upsertCatalog(
			models: ModelRow[],
			variants: {
				modelId: number;
				variant: SourceVariant & {
					origin?: string | null;
					brandId?: number | null;
				};
			}[],
			syncedAt: number,
		) {
			bump();
			use((db) =>
				db.transaction(() => {
					const m = db.prepare(
						// Webhook payloads carry no createdAt or tagIds: keep the ones a product scan stored.
						"INSERT INTO nhanh_models(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=json_set(excluded.payload,'$.createdAt',coalesce(json_extract(excluded.payload,'$.createdAt'),json_extract(nhanh_models.payload,'$.createdAt')),'$.tagIds',coalesce(json_extract(excluded.payload,'$.tagIds'),json_extract(nhanh_models.payload,'$.tagIds')),'$.origin',coalesce(json_extract(excluded.payload,'$.origin'),json_extract(nhanh_models.payload,'$.origin')),'$.brandId',coalesce(json_extract(excluded.payload,'$.brandId'),json_extract(nhanh_models.payload,'$.brandId')))",
					);
					for (const row of models) m.run(row.id, JSON.stringify(row));
					const v = db.prepare(
						// Older news never overwrites newer: a sync that started before a webhook, a live stock check
						// or a delete keeps the newer row (stock, hidden) until a later sync.
						"INSERT INTO nhanh_variants(id,model_id,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET model_id=excluded.model_id,payload=json_set(excluded.payload,'$.origin',coalesce(json_extract(excluded.payload,'$.origin'),json_extract(nhanh_variants.payload,'$.origin')),'$.brandId',coalesce(json_extract(excluded.payload,'$.brandId'),json_extract(nhanh_variants.payload,'$.brandId'))) WHERE coalesce(json_extract(nhanh_variants.payload,'$.syncedAt'),0)<=json_extract(excluded.payload,'$.syncedAt')",
					);
					for (const row of variants)
						v.run(
							row.variant.sourceVariantId,
							row.modelId,
							JSON.stringify({ ...row.variant, syncedAt }),
						);
				})(),
			);
		},
		hideVariants(ids: number[], at: number) {
			bump();
			use((db) =>
				db.transaction(() => {
					const get = db.prepare(
						"SELECT payload FROM nhanh_variants WHERE id=?",
					);
					const put = db.prepare(
						"UPDATE nhanh_variants SET payload=? WHERE id=?",
					);
					for (const id of ids) {
						const row = get.get(id) as { payload: string } | undefined;
						if (row)
							put.run(
								JSON.stringify({
									...JSON.parse(row.payload),
									publication: "HIDDEN",
									syncedAt: Math.max(JSON.parse(row.payload).syncedAt ?? 0, at),
								}),
								id,
							);
					}
				})(),
			);
		},
		setAvailable(
			updates: { id: number; available: number }[],
			syncedAt: number,
		) {
			bump();
			use((db) =>
				db.transaction(() => {
					const get = db.prepare(
						"SELECT payload FROM nhanh_variants WHERE id=?",
					);
					const put = db.prepare(
						"UPDATE nhanh_variants SET payload=? WHERE id=?",
					);
					for (const u of updates) {
						const row = get.get(u.id) as { payload: string } | undefined;
						const prev = row ? JSON.parse(row.payload) : null;
						// Older news never overwrites newer: a late webhook or a sync that started before it.
						if (prev && (prev.syncedAt ?? 0) <= syncedAt)
							put.run(
								JSON.stringify({
									...prev,
									available: Math.max(0, Math.floor(u.available)),
									syncedAt,
								}),
								u.id,
							);
					}
				})(),
			);
		},
		replaceCategories(
			rows: { id: number; name: string; parentId: number | null }[],
		) {
			bump();
			use((db) =>
				db.transaction(() => {
					db.exec("DELETE FROM nhanh_categories");
					const ins = db.prepare(
						"INSERT INTO nhanh_categories(id,name,parent_id) VALUES(?,?,?)",
					);
					for (const r of rows) ins.run(r.id, r.name, r.parentId);
				})(),
			);
		},
		readCatalog() {
			return use((db) => {
				const models = (
					db
						.prepare("SELECT payload FROM nhanh_models ORDER BY id DESC")
						.all() as { payload: string }[]
				).map((r) => JSON.parse(r.payload) as ModelRow);
				const variants = (
					db
						.prepare(
							"SELECT model_id modelId, payload FROM nhanh_variants ORDER BY id",
						)
						.all() as {
						modelId: number;
						payload: string;
					}[]
				).map((r) => ({
					modelId: r.modelId,
					variant: JSON.parse(r.payload) as VariantRow,
				}));
				const categories = db
					.prepare(
						"SELECT id,name,parent_id parentId FROM nhanh_categories ORDER BY id",
					)
					.all() as {
					id: number;
					name: string;
					parentId: number | null;
				}[];
				const descriptions = new Map(
					(
						db
							.prepare(
								"SELECT key, value FROM nhanh_state WHERE key LIKE 'desc:%'",
							)
							.all() as { key: string; value: string }[]
					).map((r) => [Number(r.key.slice(5)), r.value]),
				);
				return { models, variants, categories, descriptions };
			});
		},
		variant(id: number): VariantRow | null {
			return use((db) => {
				const row = db
					.prepare("SELECT payload FROM nhanh_variants WHERE id=?")
					.get(id) as { payload: string } | undefined;
				return row ? (JSON.parse(row.payload) as VariantRow) : null;
			});
		},
		locations(version: string, parentId: number | null): LocationRow[] {
			return use(
				(db) =>
					db
						.prepare(
							"SELECT id,parent_id parentId,name FROM nhanh_locations WHERE version=? AND parent_id IS ? ORDER BY name",
						)
						.all(version, parentId) as LocationRow[],
			);
		},
		saveLocations(
			version: string,
			parentId: number | null,
			rows: { id: number; name: string }[],
		) {
			use((db) =>
				db.transaction(() => {
					const ins = db.prepare(
						"INSERT INTO nhanh_locations(version,id,parent_id,name) VALUES(?,?,?,?) ON CONFLICT(version,id) DO UPDATE SET parent_id=excluded.parent_id,name=excluded.name",
					);
					for (const r of rows) ins.run(version, r.id, parentId, r.name);
				})(),
			);
		},
		location(version: string, id: number): LocationRow | null {
			return use(
				(db) =>
					(db
						.prepare(
							"SELECT id,parent_id parentId,name FROM nhanh_locations WHERE version=? AND id=?",
						)
						.get(version, id) as LocationRow | undefined) ?? null,
			);
		},
	};
}
export type NhanhStore = ReturnType<typeof createNhanhStore>;
