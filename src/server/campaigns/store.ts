import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import {
	type CampaignInput,
	campaignInputSchema,
	campaignDeleteSchema,
	campaignStateSchema,
} from "./rules";
export type Campaign = Omit<CampaignInput, "id" | "revision"> & {
	id: string;
	revision: number;
	state: "draft" | "enabled" | "paused";
	createdAt: string;
	updatedAt: string;
	createdBy: string;
	updatedBy: string;
};
export type CampaignSnapshot = { revision: number; campaigns: Campaign[] };
export class CampaignError extends Error {
	constructor(
		public code: string,
		public status: number,
	) {
		super(code);
	}
}
function open(dataDir: string) {
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const file = join(dataDir, "commerce.sqlite");
	const isNew = !existsSync(file);
	const db = new Database(file);
	chmodSync(file, 0o600);
	if (isNew) db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.pragma("busy_timeout = 5000");
	const schema = db
		.prepare(
			"SELECT 1 FROM sqlite_master WHERE name='discount_campaign_revision'",
		)
		.get();
	if (!schema)
		db.exec(`CREATE TABLE IF NOT EXISTS discount_campaigns(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS discount_campaign_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL);
 INSERT OR IGNORE INTO discount_campaign_revision VALUES(1,0);
 CREATE TABLE IF NOT EXISTS discount_campaign_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,payload TEXT NOT NULL);`);
	return db;
}
function revision(db: Database.Database) {
	return (
		db
			.prepare("SELECT revision FROM discount_campaign_revision WHERE id=1")
			.get() as { revision: number }
	).revision;
}
function readDatabase(dataDir: string) {
	const file = join(dataDir, "commerce.sqlite");
	if (!existsSync(file)) return null;
	const db = new Database(file, { readonly: true, fileMustExist: true });
	if (
		!db
			.prepare(
				"SELECT 1 FROM sqlite_master WHERE name='discount_campaign_revision'",
			)
			.get()
	) {
		db.close();
		return null;
	}
	return db;
}
export function campaignSnapshot(dataDir: string): CampaignSnapshot {
	const db = readDatabase(dataDir);
	if (!db) return { revision: 0, campaigns: [] };
	try {
		return db.transaction(() => ({
			revision: revision(db),
			campaigns: (
				db
					.prepare("SELECT payload FROM discount_campaigns ORDER BY id")
					.all() as { payload: string }[]
			).map((r) => JSON.parse(r.payload) as Campaign),
		}))();
	} finally {
		db.close();
	}
}
export function campaignRevision(dataDir: string) {
	const db = readDatabase(dataDir);
	if (!db) return 0;
	try {
		return revision(db);
	} finally {
		db.close();
	}
}
function mutate(
	dataDir: string,
	actor: string,
	id: string | undefined,
	expected: number | undefined,
	action: string,
	change: (
		current: Campaign | undefined,
		next: number,
		now: string,
	) => Campaign,
	reason?: string,
) {
	const db = open(dataDir);
	try {
		return db
			.transaction(() => {
				const row = id
					? (db
							.prepare("SELECT payload FROM discount_campaigns WHERE id=?")
							.get(id) as { payload: string } | undefined)
					: undefined;
				const current = row ? (JSON.parse(row.payload) as Campaign) : undefined;
				if (id && !current) throw new CampaignError("NOT_FOUND", 404);
				if (current && current.revision !== expected)
					throw new CampaignError("REVISION_CONFLICT", 409);
				const next = revision(db) + 1;
				const now = new Date().toISOString();
				const updated = change(current, next, now);
				db.prepare(
					"INSERT INTO discount_campaigns VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
				).run(updated.id, JSON.stringify(updated));
				db.prepare(
					"UPDATE discount_campaign_revision SET revision=? WHERE id=1",
				).run(next);
				db.prepare(
					"INSERT INTO discount_campaign_audit(at,actor,action,payload) VALUES(?,?,?,?)",
				).run(
					now,
					actor,
					action,
					JSON.stringify({
						before: current ?? null,
						after: updated,
						reason: reason ?? null,
					}),
				);
				return updated;
			})
			.immediate();
	} finally {
		db.close();
	}
}
export function saveCampaign(dataDir: string, raw: unknown, actor: string) {
	const parsed = campaignInputSchema.safeParse(raw);
	if (!parsed.success) throw new CampaignError("INVALID_INPUT", 400);
	const input = parsed.data;
	return mutate(
		dataDir,
		actor,
		input.id,
		input.revision,
		"campaign.save",
		(current, next, now) => {
			if (current?.state === "enabled")
				throw new CampaignError("INVALID_STATE", 409);
			return {
				...input,
				id: current?.id ?? randomUUID(),
				revision: next,
				state: current?.state ?? "draft",
				createdAt: current?.createdAt ?? now,
				updatedAt: now,
				createdBy: current?.createdBy ?? actor,
				updatedBy: actor,
			};
		},
	);
}
export function setCampaignState(dataDir: string, raw: unknown, actor: string) {
	const parsed = campaignStateSchema.safeParse(raw);
	if (!parsed.success) throw new CampaignError("INVALID_INPUT", 400);
	const input = parsed.data;
	return mutate(
		dataDir,
		actor,
		input.id,
		input.revision,
		"campaign.state",
		(current, next, now) => ({
			...current!,
			state: input.state,
			revision: next,
			updatedAt: now,
			updatedBy: actor,
		}),
		input.reason,
	);
}
/**
 * Delete a campaign that is not running (owner 28/10: "chiến dịch không có sửa/xóa à"). A running one must be paused
 * first, so no checkout in progress loses its price under it. Orders keep their own price snapshot, the audit keeps
 * the deleted campaign in full, and a home banner pointing at it simply hides.
 */
export function deleteCampaign(dataDir: string, raw: unknown, actor: string) {
	const parsed = campaignDeleteSchema.safeParse(raw);
	if (!parsed.success) throw new CampaignError("INVALID_INPUT", 400);
	const input = parsed.data;
	const db = open(dataDir);
	try {
		return db
			.transaction(() => {
				const row = db
					.prepare("SELECT payload FROM discount_campaigns WHERE id=?")
					.get(input.id) as { payload: string } | undefined;
				if (!row) throw new CampaignError("NOT_FOUND", 404);
				const current = JSON.parse(row.payload) as Campaign;
				if (current.revision !== input.revision)
					throw new CampaignError("REVISION_CONFLICT", 409);
				if (current.state === "enabled")
					throw new CampaignError("INVALID_STATE", 409);
				const next = revision(db) + 1;
				db.prepare("DELETE FROM discount_campaigns WHERE id=?").run(input.id);
				db.prepare(
					"UPDATE discount_campaign_revision SET revision=? WHERE id=1",
				).run(next);
				db.prepare(
					"INSERT INTO discount_campaign_audit(at,actor,action,payload) VALUES(?,?,?,?)",
				).run(
					new Date().toISOString(),
					actor,
					"campaign.delete",
					JSON.stringify({
						before: current,
						after: null,
						reason: input.reason,
					}),
				);
				return { id: input.id, revision: next };
			})
			.immediate();
	} finally {
		db.close();
	}
}
export function campaignAudit(dataDir: string, limit = 100) {
	const db = readDatabase(dataDir);
	if (!db) return [];
	try {
		const rows = db
			.prepare(
				"SELECT at,actor,action,payload FROM discount_campaign_audit ORDER BY id DESC LIMIT ?",
			)
			.all(limit) as {
			at: string;
			actor: string;
			action: string;
			payload: string;
		}[];
		return rows.map(({ payload, ...row }) => ({
			...row,
			detail: JSON.parse(payload) as Record<string, unknown>,
		}));
	} finally {
		db.close();
	}
}
