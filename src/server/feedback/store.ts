import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import type { CrmClient } from "../crm/client";
import { type CrmFeedbackBody, sendFeedback } from "../crm/feedback";

/**
 * Customer feedback ("Góp ý cho ELIMAZ", owner 05/11): a public form on /gop-y stores here; staff read it in the
 * admin ("Góp ý khách hàng"), add an internal note and move it Mới → Đã xem → Đã phản hồi. Own SQLite file
 * (crm mode: sent to the CRM, below). Only topic and text are required; name, contact and order code are optional.
 *
 * COMMERCE_SOURCE=crm (Task 465): the feedback goes to the CRM (webSubmitFeedback) instead. Each one waits in
 * `crm_outbox` under its own Idempotency-Key until the CRM has it (CRM down or answer lost → sent again later with the
 * same key: one row at the CRM). Once sent, the text, name and contact are removed here; only the client hash and
 * time stay, for the 5-an-hour limit. Rows from before the switch stay readable in the admin.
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
/** crm mode: at most this many waiting for the CRM (a public form must not grow the queue forever). */
export const FEEDBACK_QUEUE_MAX = 1000;
/** crm mode: rows sent (or refused) are kept this long for the hourly limit, then removed. */
const SENT_KEEP_MS = 2 * 3_600_000;
/** crm mode: rows sent per flush (fewest attempts, then oldest, first). */
const FLUSH_BATCH = 50;
/** crm mode: a feedback the CRM has not taken in 7 days is given up (its text removed; the count is logged). */
const GIVE_UP_MS = 7 * 86_400_000;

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
/** crm mode: the CRM's own limits (WebFeedbackRequest) where they are tighter than the form's: an order code over 60
 * characters is refused here, before it is queued, not by the CRM after the shopper was told "sent". */
const crmFeedbackInput = feedbackInput.extend({ orderRef: optionalText(60) });
/** WebFeedbackRequest.device maxLength. */
const CRM_DEVICE_MAX = 120;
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

const resends = new Map<string, Promise<unknown>>();
const timers = new Map<string, NodeJS.Timeout>();
/** crm mode: every minute, feedbacks still waiting go to the CRM again. */
export const FEEDBACK_RESEND_MS = 60_000;
/**
 * crm mode: starts the resend timer for this data folder (once; at boot and on each submit). `client` is asked on
 * every tick, so a new key or URL takes effect without a restart; null (not crm, settings missing) → nothing sent.
 */
export function startFeedbackResend(
	dataDir: string,
	client: () => Pick<CrmClient, "post"> | null,
) {
	const dir = resolve(/*turbopackIgnore: true*/ dataDir);
	if (timers.has(dir)) return;
	const t = setInterval(() => {
		try {
			const c = client();
			if (!c) return;
			const f = createFeedback({ dataDir: dir });
			if (f.waitingForCrm() === 0) return;
			void f
				.resendToCrm(c)
				.catch((e) =>
					console.error("[crm] feedback resend", (e as Error)?.name),
				);
		} catch (e) {
			console.error("[crm] feedback resend", (e as Error)?.name);
		}
	}, FEEDBACK_RESEND_MS);
	t.unref();
	timers.set(dir, t);
}
/** Tests: stops the resend timers. */
export function stopFeedbackResend() {
	for (const t of timers.values()) clearInterval(t);
	timers.clear();
}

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
CREATE INDEX IF NOT EXISTS feedback_client ON feedback(client_hash,created_at);
CREATE TABLE IF NOT EXISTS crm_outbox(key TEXT PRIMARY KEY,payload TEXT,client_hash TEXT NOT NULL,created_at INTEGER NOT NULL,sent_at INTEGER,crm_id TEXT,failed TEXT,attempts INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS crm_outbox_client ON crm_outbox(client_hash,created_at);
CREATE TABLE IF NOT EXISTS crm_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
			return fn(db);
		} finally {
			db.close();
		}
	}
	// The clientHash sent to the CRM: an HMAC under a random secret that never leaves this file, so the CRM cannot
	// turn it back into an address (a plain hash of an IPv4 address can be reversed by trying them all).
	function crmClientHash(db: Database.Database, client: string) {
		let row = db
			.prepare("SELECT value FROM crm_meta WHERE key='client_secret'")
			.get() as { value: string } | undefined;
		if (!row) {
			db.prepare(
				"INSERT OR IGNORE INTO crm_meta(key,value) VALUES('client_secret',?)",
			).run(randomBytes(32).toString("hex"));
			row = db
				.prepare("SELECT value FROM crm_meta WHERE key='client_secret'")
				.get() as { value: string };
		}
		return createHmac("sha256", row.value).update(client).digest("hex");
	}
	// Both tables count: a client that sent 5 just before the switch is still at 5.
	function sentLastHour(db: Database.Database, client: string, now: number) {
		const since = now - 3_600_000;
		const a = db
			.prepare(
				"SELECT COUNT(*) n FROM feedback WHERE client_hash=? AND created_at>?",
			)
			.get(client, since) as { n: number };
		const b = db
			.prepare(
				"SELECT COUNT(*) n FROM crm_outbox WHERE client_hash=? AND created_at>?",
			)
			.get(client, since) as { n: number };
		return a.n + b.n;
	}
	/** Sends what waits for the CRM (one row, or the oldest ones), and stops at the first "no answer" so a CRM that
	 * is down costs one wait, not one per row. */
	async function flushToCrm(
		client: Pick<CrmClient, "post">,
		now: number,
		onlyKey?: string,
	): Promise<{ sent: number; refused: number; waiting: number }> {
		const out = { sent: 0, refused: 0, waiting: 0 };
		const rows = withDb((db) => {
			db.prepare(
				"DELETE FROM crm_outbox WHERE payload IS NULL AND created_at<?",
			).run(now - SENT_KEEP_MS);
			const expired = db
				.prepare(
					"UPDATE crm_outbox SET payload=NULL,failed='gave_up' WHERE payload IS NOT NULL AND created_at<?",
				)
				.run(now - GIVE_UP_MS).changes;
			if (expired) console.error("[crm] feedback gave up", expired);
			return onlyKey
				? (db
						.prepare(
							"SELECT key,payload FROM crm_outbox WHERE key=? AND payload IS NOT NULL",
						)
						.all(onlyKey) as { key: string; payload: string }[])
				: (db
						.prepare(
							"SELECT key,payload FROM crm_outbox WHERE payload IS NOT NULL ORDER BY attempts,created_at LIMIT ?",
						)
						.all(FLUSH_BATCH) as { key: string; payload: string }[]);
		});
		for (const row of rows) {
			let body: CrmFeedbackBody;
			try {
				body = JSON.parse(row.payload) as CrmFeedbackBody;
			} catch {
				withDb((db) =>
					db
						.prepare(
							"UPDATE crm_outbox SET payload=NULL,failed='bad_payload' WHERE key=?",
						)
						.run(row.key),
				);
				out.refused++;
				continue;
			}
			const r = await sendFeedback(client, row.key, body);
			withDb((db) => {
				if (r.kind === "sent")
					db.prepare(
						"UPDATE crm_outbox SET payload=NULL,sent_at=?,crm_id=?,attempts=attempts+1 WHERE key=?",
					).run(Date.now(), r.id, row.key);
				else if (r.kind === "refused")
					db.prepare(
						"UPDATE crm_outbox SET payload=NULL,failed=?,attempts=attempts+1 WHERE key=?",
					).run(r.error, row.key);
				else
					db.prepare(
						"UPDATE crm_outbox SET attempts=attempts+1 WHERE key=?",
					).run(row.key);
			});
			if (r.kind === "sent") out.sent++;
			else if (r.kind === "refused") {
				out.refused++;
				console.error("[crm] feedback refused", r.error);
			} else {
				out.waiting++;
				console.warn("[crm] feedback waits", r.cause);
				// The CRM itself is not answering: one wait per round, not one per row. A row that only fails on its own
				// (an odd 4xx/5xx) does not stop the others; with more attempts it goes behind them next round.
				if (r.crmDown) break;
			}
		}
		return out;
	}
	return {
		/**
		 * crm mode: the same checks as submit (form, honeypot, 5 an hour), then queued under a new key and sent to the
		 * CRM at once. The CRM not answering is not the shopper's problem: the feedback is kept and sent later. A
		 * feedback the CRM refuses for good → INVALID_INPUT.
		 */
		async submitToCrm(
			input: unknown,
			meta: { client: string; device?: string },
			client: Pick<CrmClient, "post">,
			now = Date.now(),
		) {
			const data = crmFeedbackInput.parse(input);
			if (data.website) return { ok: true as const };
			const clientHash = hash(meta.client);
			const key = `fb_${randomUUID()}`;
			const crmHash = withDb((db) => crmClientHash(db, meta.client));
			const body: CrmFeedbackBody = {
				topic: data.topic,
				...(data.mood ? { mood: data.mood } : {}),
				body: data.body,
				...(data.name ? { name: data.name } : {}),
				...(data.contact ? { contact: data.contact } : {}),
				...(data.orderRef ? { orderRef: data.orderRef } : {}),
				...(data.page ? { page: data.page } : {}),
				...(meta.device
					? { device: meta.device.slice(0, CRM_DEVICE_MAX) }
					: {}),
				clientHash: crmHash,
			};
			withDb((db) =>
				db.transaction(() => {
					if (sentLastHour(db, clientHash, now) >= FEEDBACK_PER_HOUR)
						throw new FeedbackError("TOO_MANY", 429);
					const waiting = db
						.prepare(
							"SELECT COUNT(*) n FROM crm_outbox WHERE payload IS NOT NULL",
						)
						.get() as { n: number };
					if (waiting.n >= FEEDBACK_QUEUE_MAX)
						throw new FeedbackError("UNAVAILABLE", 503);
					db.prepare(
						"INSERT INTO crm_outbox(key,payload,client_hash,created_at) VALUES(?,?,?,?)",
					).run(key, JSON.stringify(body), clientHash, now);
				})(),
			);
			// Only this row now (the shopper waits at most one CRM call); older ones go with the timer. The timer may pick
			// this row up at the same moment: same key, so the CRM still keeps one.
			await flushToCrm(client, now, key);
			const failed = withDb(
				(db) =>
					db.prepare("SELECT failed FROM crm_outbox WHERE key=?").get(key) as
						| { failed: string | null }
						| undefined,
			);
			if (failed?.failed) throw new FeedbackError("INVALID_INPUT", 400);
			return { ok: true as const };
		},
		/** crm mode: sends what is still waiting (timer and tests). */
		resendToCrm(client: Pick<CrmClient, "post">, now = Date.now()) {
			// One resend at a time per file: the next one starts after the last has finished.
			const run = (resends.get(file) ?? Promise.resolve())
				.catch(() => {})
				.then(() => flushToCrm(client, now));
			resends.set(file, run);
			void run
				.finally(() => {
					if (resends.get(file) === run) resends.delete(file);
				})
				.catch(() => {});
			return run;
		},
		/** crm mode: how many feedbacks wait for the CRM. */
		waitingForCrm() {
			return withDb(
				(db) =>
					(
						db
							.prepare(
								"SELECT COUNT(*) n FROM crm_outbox WHERE payload IS NOT NULL",
							)
							.get() as { n: number }
					).n,
			);
		},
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
				if (sentLastHour(db, client, now) >= FEEDBACK_PER_HOUR)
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
export const feedbackDataDir = () =>
	resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data");
export function readFeedback() {
	return createFeedback({ dataDir: feedbackDataDir() });
}
