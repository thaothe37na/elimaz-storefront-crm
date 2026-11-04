import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";

/**
 * Customer feedback ("Góp ý cho ELIMAZ", owner 05/11): a public form on /gop-y stores here; staff read it in the
 * admin ("Góp ý khách hàng"), add an internal note and move it Mới → Đã xem → Đã phản hồi. Own SQLite file, nothing
 * goes to Nhanh. Only topic and text are required; name, contact and order code are optional.
 */
export class FeedbackError extends Error {
	constructor(
		public code: string,
		public status = 400,
	) {
		super(code);
	}
}
export const FEEDBACK_TOPICS = [
	"product",
	"delivery",
	"website",
	"service",
	"other",
] as const;
export const topicLabel: Record<(typeof FEEDBACK_TOPICS)[number], string> = {
	product: "Sản phẩm",
	delivery: "Giao hàng",
	website: "Trang web",
	service: "Tư vấn, chăm sóc",
	other: "Khác",
};
export const FEEDBACK_STATES = ["new", "seen", "answered"] as const;
export type FeedbackState = (typeof FEEDBACK_STATES)[number];
/** Per client (hashed address), at most this many in an hour. */
export const FEEDBACK_PER_HOUR = 5;

const optionalText = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.optional()
		.transform((v) => (v ? v : undefined));
export const feedbackInput = z.strictObject({
	topic: z.enum(FEEDBACK_TOPICS),
	mood: z.number().int().min(1).max(5).optional(),
	body: z.string().trim().min(10).max(1000),
	name: optionalText(80),
	contact: optionalText(120),
	orderRef: optionalText(64),
	consent: z.literal(true),
	/** Page the shopper came from (same-site path only). */
	page: z
		.string()
		.max(300)
		.regex(/^\/[^\s]*$/)
		.optional(),
	/** Honeypot: a hidden field people never fill. */
	website: z.string().max(200).optional(),
});
export type FeedbackInput = z.input<typeof feedbackInput>;
export type Feedback = {
	id: string;
	topic: (typeof FEEDBACK_TOPICS)[number];
	mood?: number;
	body: string;
	name?: string;
	contact?: string;
	orderRef?: string;
	page?: string;
	device?: string;
	state: FeedbackState;
	note?: string;
	createdAt: string;
	updatedAt: string;
};
export const feedbackUpdate = z.strictObject({
	id: z.string().uuid(),
	state: z.enum(FEEDBACK_STATES).optional(),
	note: z.string().trim().max(1000).optional(),
});

type Row = {
	id: string;
	topic: Feedback["topic"];
	mood: number | null;
	body: string;
	name: string | null;
	contact: string | null;
	order_ref: string | null;
	page: string | null;
	device: string | null;
	state: FeedbackState;
	note: string | null;
	created_at: number;
	updated_at: number;
};
const toFeedback = (r: Row): Feedback => ({
	id: r.id,
	topic: r.topic,
	...(r.mood ? { mood: r.mood } : {}),
	body: r.body,
	...(r.name ? { name: r.name } : {}),
	...(r.contact ? { contact: r.contact } : {}),
	...(r.order_ref ? { orderRef: r.order_ref } : {}),
	...(r.page ? { page: r.page } : {}),
	...(r.device ? { device: r.device } : {}),
	state: r.state,
	...(r.note ? { note: r.note } : {}),
	createdAt: new Date(r.created_at).toISOString(),
	updatedAt: new Date(r.updated_at).toISOString(),
});
const hash = (v: string) => createHash("sha256").update(v).digest("hex");

export function createFeedback({ dataDir }: { dataDir: string }) {
	const dir = resolve(/*turbopackIgnore: true*/ dataDir),
		file = join(dir, "feedback.sqlite");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	function withDb<T>(fn: (db: Database.Database) => T): T {
		const db = new Database(file, { timeout: 5000 });
		try {
			chmodSync(file, 0o600);
			db.pragma("journal_mode=WAL");
			db.exec(`CREATE TABLE IF NOT EXISTS feedback(id TEXT PRIMARY KEY,topic TEXT NOT NULL,mood INTEGER,body TEXT NOT NULL,name TEXT,contact TEXT,order_ref TEXT,page TEXT,device TEXT,client_hash TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'new' CHECK(state IN ('new','seen','answered')),note TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS feedback_state ON feedback(state,created_at);
CREATE INDEX IF NOT EXISTS feedback_client ON feedback(client_hash,created_at);`);
			return fn(db);
		} finally {
			db.close();
		}
	}
	return {
		/** Stores one feedback. A filled honeypot is accepted silently and dropped. */
		submit(
			input: unknown,
			meta: { client: string; device?: string },
			now = Date.now(),
		) {
			const data = feedbackInput.parse(input);
			if (data.website) return { ok: true as const };
			const client = hash(meta.client);
			return withDb((db) => {
				const recent = db
					.prepare(
						"SELECT COUNT(*) n FROM feedback WHERE client_hash=? AND created_at>?",
					)
					.get(client, now - 3_600_000) as { n: number };
				if (recent.n >= FEEDBACK_PER_HOUR)
					throw new FeedbackError("TOO_MANY", 429);
				db.prepare(
					"INSERT INTO feedback(id,topic,mood,body,name,contact,order_ref,page,device,client_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
				).run(
					randomUUID(),
					data.topic,
					data.mood ?? null,
					data.body,
					data.name ?? null,
					data.contact ?? null,
					data.orderRef ?? null,
					data.page ?? null,
					meta.device?.slice(0, 200) ?? null,
					client,
					now,
					now,
				);
				return { ok: true as const };
			});
		},
		list(filter: { state?: FeedbackState; topic?: string } = {}, limit = 200) {
			return withDb((db) => {
				const where: string[] = [],
					args: unknown[] = [];
				if (filter.state) {
					where.push("state=?");
					args.push(filter.state);
				}
				if (filter.topic) {
					where.push("topic=?");
					args.push(filter.topic);
				}
				const rows = db
					.prepare(
						`SELECT * FROM feedback ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`,
					)
					.all(...args, limit) as Row[];
				const counts = Object.fromEntries(
					(
						db
							.prepare("SELECT state,COUNT(*) n FROM feedback GROUP BY state")
							.all() as { state: FeedbackState; n: number }[]
					).map((r) => [r.state, r.n]),
				) as Partial<Record<FeedbackState, number>>;
				return { items: rows.map(toFeedback), counts };
			});
		},
		update(input: unknown, now = Date.now()) {
			const data = feedbackUpdate.parse(input);
			return withDb((db) => {
				const row = db
					.prepare("SELECT * FROM feedback WHERE id=?")
					.get(data.id) as Row | undefined;
				if (!row) throw new FeedbackError("NOT_FOUND", 404);
				db.prepare(
					"UPDATE feedback SET state=?,note=?,updated_at=? WHERE id=?",
				).run(
					data.state ?? row.state,
					data.note === undefined ? row.note : data.note || null,
					now,
					data.id,
				);
				return toFeedback(
					db.prepare("SELECT * FROM feedback WHERE id=?").get(data.id) as Row,
				);
			});
		},
	};
}
export function readFeedback() {
	return createFeedback({
		dataDir: resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data"),
	});
}
