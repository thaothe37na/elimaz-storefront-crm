import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
/**
 * Website-owned engagement data (spec 22/Q02): wishlist, reviews, newsletter sign-ups.
 * Separate SQLite file so it never touches commerce/order tables owned by Task 9a.
 */
export class EngagementError extends Error {
	constructor(
		public code: string,
		public status = 400,
	) {
		super(code);
	}
}
export const wishlistItem = z.strictObject({
	slug: z.string().regex(/^[a-z0-9-]{1,120}$/),
	variantId: z.string().min(1).max(80),
});
export const reviewInput = z.strictObject({
	slug: z.string().regex(/^[a-z0-9-]{1,120}$/),
	variantId: z.string().min(1).max(80),
	rating: z.number().int().min(1).max(5),
	fit: z.enum(["SMALL", "TRUE", "LARGE"]),
	heightCm: z.number().int().min(130).max(200).optional(),
	weightKg: z.number().int().min(30).max(150).optional(),
	body: z.string().trim().min(10).max(1000),
});
export const newsletterInput = z.strictObject({
	email: z.email().max(254),
	consent: z.literal(true),
});
export type Review = {
	id: string;
	slug: string;
	rating: number;
	fit: "SMALL" | "TRUE" | "LARGE";
	size: string;
	color: string;
	heightCm?: number;
	weightKg?: number;
	body: string;
	authorName: string;
	createdAt: string;
};
export type ReviewSummary = {
	/** Sample reviews for a demo (DEMO_REVIEWS=1): the page labels them as samples. */
	demo?: boolean;
	count: number;
	average: number | null;
	fit: { SMALL: number; TRUE: number; LARGE: number };
	reviews: Review[];
};
const hash = (value: string) =>
	createHash("sha256").update(value).digest("hex");
const shortName = (name: string) => {
	const parts = name.trim().split(/\s+/);
	const last = parts.at(-1) ?? "Khách";
	return parts.length > 1 ? `${parts[0][0]}. ${last}` : last;
};
export function createEngagement({ dataDir }: { dataDir: string }) {
	const dir = resolve(dataDir),
		file = join(dir, "engagement.sqlite");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	function withDb<T>(fn: (db: Database.Database) => T): T {
		const db = new Database(file, { timeout: 5000 });
		try {
			chmodSync(file, 0o600);
			db.pragma("journal_mode=WAL");
			db.exec(`CREATE TABLE IF NOT EXISTS wishlist(customer_id TEXT NOT NULL,slug TEXT NOT NULL,variant_id TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(customer_id,slug));
CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,slug TEXT NOT NULL,customer_id TEXT NOT NULL,order_ref TEXT NOT NULL,variant_id TEXT NOT NULL,size TEXT NOT NULL,color TEXT NOT NULL,rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),fit TEXT NOT NULL CHECK(fit IN ('SMALL','TRUE','LARGE')),height_cm INTEGER,weight_kg INTEGER,body TEXT NOT NULL,author_name TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),created_at INTEGER NOT NULL,UNIQUE(customer_id,slug));
CREATE INDEX IF NOT EXISTS reviews_slug ON reviews(slug,status,created_at);
CREATE TABLE IF NOT EXISTS newsletter(email_hash TEXT PRIMARY KEY,email TEXT NOT NULL,consent_at INTEGER NOT NULL,unsubscribe_token TEXT NOT NULL UNIQUE,unsubscribed_at INTEGER);`);
			return fn(db);
		} finally {
			db.close();
		}
	}
	return {
		wishlist(customerId: string) {
			return withDb(
				(db) =>
					db
						.prepare(
							"SELECT slug,variant_id variantId FROM wishlist WHERE customer_id=? ORDER BY created_at DESC LIMIT 50",
						)
						.all(customerId) as { slug: string; variantId: string }[],
			);
		},
		addWishlist(customerId: string, input: unknown, now = Date.now()) {
			const items = z
				.array(wishlistItem)
				.max(50)
				.parse(Array.isArray(input) ? input : [input]);
			return withDb((db) => {
				const insert = db.prepare(
					"INSERT INTO wishlist(customer_id,slug,variant_id,created_at) VALUES(?,?,?,?) ON CONFLICT(customer_id,slug) DO NOTHING",
				);
				db.transaction(() => {
					items.forEach((item, i) =>
						insert.run(customerId, item.slug, item.variantId, now - i),
					);
					// Bounded list: keep the newest 50.
					db.prepare(
						"DELETE FROM wishlist WHERE customer_id=? AND slug NOT IN (SELECT slug FROM wishlist WHERE customer_id=? ORDER BY created_at DESC LIMIT 50)",
					).run(customerId, customerId);
				})();
				return this.wishlist(customerId);
			});
		},
		removeWishlist(customerId: string, slug: string) {
			const parsed = wishlistItem.shape.slug.parse(slug);
			withDb((db) =>
				db
					.prepare("DELETE FROM wishlist WHERE customer_id=? AND slug=?")
					.run(customerId, parsed),
			);
			return this.wishlist(customerId);
		},
		reviewSummary(slug: string): ReviewSummary {
			const parsed = wishlistItem.shape.slug.parse(slug);
			return withDb((db) => {
				const rows = db
					.prepare(
						"SELECT id,slug,rating,fit,size,color,height_cm heightCm,weight_kg weightKg,body,author_name authorName,created_at createdAt,order_ref orderRef FROM reviews WHERE slug=? AND status='APPROVED' ORDER BY created_at DESC LIMIT 100",
					)
					.all(parsed) as (Omit<Review, "createdAt"> & {
					createdAt: number;
					orderRef?: string;
					heightCm: number | null;
					weightKg: number | null;
				})[];
				const fit = { SMALL: 0, TRUE: 0, LARGE: 0 };
				for (const r of rows) fit[r.fit]++;
				// Dev sample rows (order MAU-BAN-THU, 04/11) are samples too: labelled like the demo reviews.
				const demo = rows.some((r) => r.orderRef === "MAU-BAN-THU");
				return {
					...(demo ? { demo } : {}),
					count: rows.length,
					average: rows.length
						? Math.round(
								(rows.reduce((s, r) => s + r.rating, 0) / rows.length) * 10,
							) / 10
						: null,
					fit,
					reviews: rows.map(({ orderRef: _ref, ...r }) => ({
						...r,
						heightCm: r.heightCm ?? undefined,
						weightKg: r.weightKg ?? undefined,
						createdAt: new Date(r.createdAt).toISOString(),
					})),
				};
			});
		},
		/** Purchase proof (order ref, size, colour, delivered) is resolved by the caller from the order source. */
		createReview(
			customer: { id: string; name: string },
			input: unknown,
			proof: {
				orderRef: string;
				size: string;
				color: string;
				delivered: boolean;
			},
			now = Date.now(),
		) {
			const body = reviewInput.parse(input);
			if (!proof.delivered) throw new EngagementError("NOT_ELIGIBLE", 409);
			return withDb((db) => {
				const id = randomUUID();
				const result = db
					.prepare(
						"INSERT INTO reviews(id,slug,customer_id,order_ref,variant_id,size,color,rating,fit,height_cm,weight_kg,body,author_name,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'PENDING',?) ON CONFLICT(customer_id,slug) DO NOTHING",
					)
					.run(
						id,
						body.slug,
						customer.id,
						proof.orderRef,
						body.variantId,
						proof.size,
						proof.color,
						body.rating,
						body.fit,
						body.heightCm ?? null,
						body.weightKg ?? null,
						body.body,
						shortName(customer.name),
						now,
					);
				if (!result.changes) throw new EngagementError("ALREADY_REVIEWED", 409);
				return { id, status: "PENDING" as const };
			});
		},
		/** Staff moderation (Task 11 admin / CLI). */
		moderateReview(id: string, status: "APPROVED" | "REJECTED") {
			const changes = withDb(
				(db) =>
					db.prepare("UPDATE reviews SET status=? WHERE id=?").run(status, id)
						.changes,
			);
			if (!changes) throw new EngagementError("NOT_FOUND", 404);
		},
		subscribe(input: unknown, now = Date.now()) {
			const { email } = newsletterInput.parse(input);
			const normalized = email.trim().toLowerCase();
			withDb((db) =>
				db
					.prepare(
						"INSERT INTO newsletter(email_hash,email,consent_at,unsubscribe_token) VALUES(?,?,?,?) ON CONFLICT(email_hash) DO UPDATE SET consent_at=excluded.consent_at,unsubscribed_at=NULL",
					)
					.run(
						hash(normalized),
						normalized,
						now,
						randomBytes(24).toString("base64url"),
					),
			);
			// Same answer whether the address was new or known: no account enumeration.
			return { subscribed: true as const };
		},
		unsubscribe(token: string, now = Date.now()) {
			if (!/^[A-Za-z0-9_-]{32}$/.test(token))
				throw new EngagementError("INVALID_TOKEN", 400);
			const changes = withDb(
				(db) =>
					db
						.prepare(
							"UPDATE newsletter SET unsubscribed_at=? WHERE unsubscribe_token=? AND unsubscribed_at IS NULL",
						)
						.run(now, token).changes,
			);
			return { unsubscribed: changes > 0 };
		},
	};
}
export function readEngagement() {
	return createEngagement({
		dataDir: resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data"),
	});
}
