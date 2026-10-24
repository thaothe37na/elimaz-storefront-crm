import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { CommerceError } from "../commerce/service";

// General contact requests (design state Contact): stored for staff follow-up; nothing is sent to Nhanh.
export const contactInput = z.strictObject({
	name: z.string().trim().min(2).max(100),
	mobile: z.string().regex(/^0\d{9}$/),
	orderRef: z.string().trim().max(80).optional(),
	message: z.string().trim().min(10).max(1000),
	consent: z.literal(true),
});
function open(dataDir: string) {
	const dir = resolve(/*turbopackIgnore: true*/ dataDir);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, "contact.sqlite");
	const db = new Database(file, { timeout: 5000 });
	chmodSync(file, 0o600);
	db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.exec(
		"CREATE TABLE IF NOT EXISTS contact_requests(ref TEXT PRIMARY KEY, owner TEXT NOT NULL, mobile TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), created_at INTEGER NOT NULL, handled_at INTEGER); CREATE INDEX IF NOT EXISTS contact_owner ON contact_requests(owner, created_at); CREATE INDEX IF NOT EXISTS contact_mobile ON contact_requests(mobile, created_at)",
	);
	return db;
}
export function createContactRequest(
	dataDir: string,
	owner: string,
	input: unknown,
) {
	const parsed = contactInput.safeParse(input);
	if (!parsed.success) throw new CommerceError("INVALID_INPUT");
	const { consent, ...body } = parsed.data;
	const db = open(dataDir);
	try {
		return db
			.transaction(() => {
				// A retry after a lost response (same browser, same message) gets the first reference back, not a copy.
				const same = db
					.prepare(
						"SELECT ref FROM contact_requests WHERE owner=? AND payload=? AND created_at>? ORDER BY created_at DESC LIMIT 1",
					)
					.get(owner, JSON.stringify(body), Date.now() - 600000) as
					| { ref: string }
					| undefined;
				if (same)
					return { ref: same.ref, state: "RECEIVED" as const, repeated: true };
				const since = Date.now() - 86400000;
				const byOwner = db
					.prepare(
						"SELECT count(*) n FROM contact_requests WHERE owner=? AND created_at>?",
					)
					.get(owner, since) as { n: number };
				const byMobile = db
					.prepare(
						"SELECT count(*) n FROM contact_requests WHERE mobile=? AND created_at>?",
					)
					.get(body.mobile, since) as { n: number };
				if (byOwner.n >= 3 || byMobile.n >= 3)
					throw new CommerceError("RATE_LIMITED", 429);
				const ref = "LH-" + randomUUID().slice(0, 8).toUpperCase();
				db.prepare(
					"INSERT INTO contact_requests(ref,owner,mobile,payload,created_at) VALUES(?,?,?,?,?)",
				).run(ref, owner, body.mobile, JSON.stringify(body), Date.now());
				// Only the reference goes back to the browser; the message stays server-side.
				return { ref, state: "RECEIVED" as const, repeated: false };
			})
			.immediate();
	} finally {
		db.close();
	}
}
export function listContactRequests(dataDir: string, limit = 100) {
	const db = open(dataDir);
	try {
		return (
			db
				.prepare(
					"SELECT ref, payload, created_at, handled_at FROM contact_requests ORDER BY created_at DESC LIMIT ?",
				)
				.all(limit) as {
				ref: string;
				payload: string;
				created_at: number;
				handled_at: number | null;
			}[]
		).map((r) => ({
			ref: r.ref,
			...(JSON.parse(r.payload) as Omit<
				z.infer<typeof contactInput>,
				"consent"
			>),
			createdAt: new Date(r.created_at).toISOString(),
			handled: !!r.handled_at,
		}));
	} finally {
		db.close();
	}
}
export function markContactHandled(dataDir: string, ref: string) {
	const db = open(dataDir);
	try {
		return (
			db
				.prepare(
					"UPDATE contact_requests SET handled_at=? WHERE ref=? AND handled_at IS NULL",
				)
				.run(Date.now(), ref).changes === 1
		);
	} finally {
		db.close();
	}
}
