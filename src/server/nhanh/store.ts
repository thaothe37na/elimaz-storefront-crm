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
};
export type VariantRow = SourceVariant & { syncedAt: number };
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
// Bumped on every write in this process (sync, webhooks, admin): readers cache derived data per revision.
const revisions = new Map<string, number>();
export function catalogRevision(dataDir: string) {
	return revisions.get(resolve(/*turbopackIgnore: true*/ dataDir)) ?? 0;
}

export function createNhanhStore(dataDir: string) {
	const key = resolve(/*turbopackIgnore: true*/ dataDir);
	function use<T>(fn: (db: Database.Database) => T): T {
		let db = connections.get(key);
		if (!db?.open) {
			db = open(dataDir);
			connections.set(key, db);
		}
		return fn(db);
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
		// One transaction per page: a failed sync never leaves half a page written.
		upsertCatalog(
			models: ModelRow[],
			variants: { modelId: number; variant: SourceVariant }[],
			syncedAt: number,
		) {
			bump();
			use((db) =>
				db.transaction(() => {
					const m = db.prepare(
						"INSERT INTO nhanh_models(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
					);
					for (const row of models) m.run(row.id, JSON.stringify(row));
					const v = db.prepare(
						"INSERT INTO nhanh_variants(id,model_id,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET model_id=excluded.model_id,payload=excluded.payload",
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
		hideVariants(ids: number[]) {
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
						if (row)
							put.run(
								JSON.stringify({
									...JSON.parse(row.payload),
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
