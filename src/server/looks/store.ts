import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { type Look, lookListSchema } from "./rules";

/**
 * "Hôm nay mặc gì?" looks live in commerce.sqlite beside the home banners, the same way: one ordered list with a
 * revision (two staff saving at once get REVISION_CONFLICT, not a silent overwrite) and an audit row per save. Before
 * the first save there is no list and the home keeps its category circles.
 */
export class LookError extends Error {
	constructor(
		public code: string,
		public status: number,
	) {
		super(code);
	}
}
const schema = `CREATE TABLE IF NOT EXISTS home_looks(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS home_look_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT NOT NULL,actor TEXT NOT NULL,payload TEXT NOT NULL);`;
export type LookSnapshot = { revision: number; looks: Look[] | null };
export function lookSnapshot(dataDir: string): LookSnapshot {
	const file = join(dataDir, "commerce.sqlite");
	if (!existsSync(file)) return { revision: 0, looks: null };
	const db = new Database(file, { readonly: true, fileMustExist: true });
	try {
		if (
			!db.prepare("SELECT 1 FROM sqlite_master WHERE name='home_looks'").get()
		)
			return { revision: 0, looks: null };
		const row = db
			.prepare("SELECT revision,payload FROM home_looks WHERE id=1")
			.get() as { revision: number; payload: string } | undefined;
		return row
			? { revision: row.revision, looks: JSON.parse(row.payload) as Look[] }
			: { revision: 0, looks: null };
	} finally {
		db.close();
	}
}
export function saveLooks(dataDir: string, raw: unknown, actor: string) {
	const parsed = lookListSchema.safeParse(raw);
	if (!parsed.success) throw new LookError("INVALID_INPUT", 400);
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const file = join(dataDir, "commerce.sqlite");
	const isNew = !existsSync(file);
	const db = new Database(file);
	chmodSync(file, 0o600);
	if (isNew) db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.pragma("busy_timeout = 5000");
	try {
		db.exec(schema);
		return db
			.transaction(() => {
				const current =
					(
						db.prepare("SELECT revision FROM home_looks WHERE id=1").get() as
							| { revision: number }
							| undefined
					)?.revision ?? 0;
				if (current !== parsed.data.revision)
					throw new LookError("REVISION_CONFLICT", 409);
				const next = current + 1;
				const payload = JSON.stringify(parsed.data.looks);
				db.prepare(
					"INSERT INTO home_looks VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload",
				).run(next, payload);
				db.prepare(
					"INSERT INTO home_look_audit(at,actor,payload) VALUES(?,?,?)",
				).run(new Date().toISOString(), actor, payload);
				return { revision: next, looks: parsed.data.looks };
			})
			.immediate();
	} finally {
		db.close();
	}
}
