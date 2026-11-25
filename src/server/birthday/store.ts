import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import {
	DEFAULT_GIFT_SETTINGS,
	type GiftSettings,
	giftSettingsSchema,
} from "./rules";

/**
 * birthday.sqlite in the data directory: saved birthdays (one per phone, never changed), the gift each birthday year
 * received, and the Nhanh campaigns those gifts came from. Every connection uses BEGIN IMMEDIATE, so two processes
 * (an old and a new container during a rolling deploy) never hand out the same code.
 */
export type BirthdayRow = {
	phone: string;
	name: string;
	email: string | null;
	day: number | null;
	month: number | null;
	zalo: number;
	mail: number;
	state: "saved" | "declined";
	order_ref: string;
	created_at: number;
	stop_token: string;
	stopped_at: number | null;
};
export type GiftRow = {
	phone: string;
	year: number;
	code: string;
	batch_key: string;
	amount: number;
	min_order: number;
	valid_from: number;
	valid_to: number;
	created_at: number;
	zalo: string | null;
	mail: string | null;
	manual_at: number | null;
	used_order: string | null;
	used_at: number | null;
	nhanh_used: number | null;
};
export type BatchRow = {
	key: string;
	batch_id: string | null;
	name: string;
	count: number;
	amount: number;
	min_order: number;
	valid_from: number;
	valid_to: number;
	created_at: number;
};

export const birthdayDataDir = () =>
	resolve(
		/*turbopackIgnore: true*/ process.env.FIXTURE_DATA_DIR ?? ".fixture-data",
	);

export function openBirthdays(dataDir: string = birthdayDataDir()) {
	mkdirSync(dataDir, { recursive: true });
	const db = new Database(join(dataDir, "birthday.sqlite"), { timeout: 5000 });
	db.pragma("journal_mode = WAL");
	db.exec(`
CREATE TABLE IF NOT EXISTS birthdays(phone TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, day INTEGER, month INTEGER,
 zalo INTEGER NOT NULL DEFAULT 0, mail INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, order_ref TEXT NOT NULL,
 created_at INTEGER NOT NULL, stop_token TEXT NOT NULL UNIQUE, stopped_at INTEGER);
CREATE TABLE IF NOT EXISTS gifts(phone TEXT NOT NULL, year INTEGER NOT NULL, code TEXT NOT NULL UNIQUE,
 batch_key TEXT NOT NULL, amount INTEGER NOT NULL, min_order INTEGER NOT NULL, valid_from INTEGER NOT NULL,
 valid_to INTEGER NOT NULL, created_at INTEGER NOT NULL, zalo TEXT, mail TEXT, manual_at INTEGER, used_order TEXT,
 used_at INTEGER, nhanh_used INTEGER, PRIMARY KEY(phone, year));
CREATE TABLE IF NOT EXISTS batches(key TEXT PRIMARY KEY, batch_id TEXT, name TEXT NOT NULL, count INTEGER NOT NULL,
 amount INTEGER NOT NULL, min_order INTEGER NOT NULL, valid_from INTEGER NOT NULL, valid_to INTEGER NOT NULL,
 created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS codes(code TEXT PRIMARY KEY, batch_key TEXT NOT NULL, assigned INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS gifts_valid ON gifts(valid_to);`);
	const tx = <T>(fn: () => T) => db.transaction(fn).immediate();
	const kv = (key: string) =>
		(
			db.prepare("SELECT value FROM kv WHERE key=?").get(key) as
				| { value: string }
				| undefined
		)?.value;
	const setKv = (key: string, value: string | null) =>
		value === null
			? db.prepare("DELETE FROM kv WHERE key=?").run(key)
			: db
					.prepare(
						"INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
					)
					.run(key, value);
	const get = (phone: string) =>
		db.prepare("SELECT * FROM birthdays WHERE phone=?").get(phone) as
			| BirthdayRow
			| undefined;
	const gift = (phone: string, year: number) =>
		db
			.prepare("SELECT * FROM gifts WHERE phone=? AND year=?")
			.get(phone, year) as GiftRow | undefined;
	return {
		close: () => db.close(),
		settings(): GiftSettings {
			const raw = kv("settings");
			const parsed = raw
				? giftSettingsSchema.safeParse(JSON.parse(raw))
				: undefined;
			return parsed?.success ? parsed.data : DEFAULT_GIFT_SETTINGS;
		},
		saveSettings(s: GiftSettings) {
			setKv("settings", JSON.stringify(giftSettingsSchema.parse(s)));
		},
		kv,
		setKv,
		/** kv rows whose key starts with prefix (CRM queues, Task 213). */
		kvPrefix: (prefix: string) =>
			db
				.prepare(
					"SELECT key,value FROM kv WHERE substr(key,1,length(?))=? ORDER BY key",
				)
				.all(prefix, prefix) as { key: string; value: string }[],
		get,
		/** First answer wins: a saved birthday never changes, a "no thanks" can later become a birthday. */
		save(row: {
			phone: string;
			name: string;
			email: string | null;
			day: number;
			month: number;
			zalo: boolean;
			mail: boolean;
			orderRef: string;
			now: number;
		}) {
			return tx(() => {
				const old = get(row.phone);
				if (old?.state === "saved") return { row: old, created: false };
				db.prepare(
					`INSERT INTO birthdays(phone,name,email,day,month,zalo,mail,state,order_ref,created_at,stop_token)
 VALUES(@phone,@name,@email,@day,@month,@zalo,@mail,'saved',@orderRef,@now,@token)
 ON CONFLICT(phone) DO UPDATE SET name=excluded.name,email=excluded.email,day=excluded.day,month=excluded.month,
 zalo=excluded.zalo,mail=excluded.mail,state='saved',order_ref=excluded.order_ref,created_at=excluded.created_at`,
				).run({
					...row,
					zalo: row.zalo ? 1 : 0,
					mail: row.mail ? 1 : 0,
					token: randomBytes(18).toString("base64url"),
				});
				return { row: get(row.phone) as BirthdayRow, created: true };
			});
		},
		decline(phone: string, orderRef: string, now: number) {
			db.prepare(
				`INSERT INTO birthdays(phone,name,state,order_ref,created_at,stop_token) VALUES(?,'','declined',?,?,?)
 ON CONFLICT(phone) DO NOTHING`,
			).run(phone, orderRef, now, randomBytes(18).toString("base64url"));
			return get(phone) as BirthdayRow;
		},
		/** "Hủy nhận tin" link in the gift email: no further gifts for this phone. */
		stop(token: string, now: number) {
			return (
				db
					.prepare(
						"UPDATE birthdays SET stopped_at=? WHERE stop_token=? AND stopped_at IS NULL",
					)
					.run(now, token).changes > 0
			);
		},
		savedBirthdays: () =>
			db
				.prepare(
					"SELECT * FROM birthdays WHERE state='saved' AND stopped_at IS NULL",
				)
				.all() as BirthdayRow[],
		/** Staff list: everyone who left a birthday, including those who stopped the gift. */
		allSaved: () =>
			db
				.prepare(
					"SELECT * FROM birthdays WHERE state='saved' ORDER BY created_at DESC",
				)
				.all() as BirthdayRow[],
		/** Codes given from fromDay to toDay (by the day they were given) and how many were used. */
		givenBetween: (fromDay: number, toDay: number) =>
			db
				.prepare(
					"SELECT count(*) given, coalesce(sum(amount),0) amount, coalesce(sum(used_order IS NOT NULL),0) used FROM gifts WHERE valid_from BETWEEN ? AND ?",
				)
				.get(fromDay, toDay) as { given: number; amount: number; used: number },
		gift,
		giftByCode: (code: string) =>
			db
				.prepare("SELECT * FROM gifts WHERE code=?")
				.get(code.trim().toUpperCase()) as GiftRow | undefined,
		batch: (key: string) =>
			db.prepare("SELECT * FROM batches WHERE key=?").get(key) as
				| BatchRow
				| undefined,
		saveBatch(b: BatchRow) {
			db.prepare(
				`INSERT INTO batches(key,batch_id,name,count,amount,min_order,valid_from,valid_to,created_at)
 VALUES(@key,@batch_id,@name,@count,@amount,@min_order,@valid_from,@valid_to,@created_at)
 ON CONFLICT(key) DO UPDATE SET batch_id=excluded.batch_id`,
			).run(b);
		},
		addCodes(batchKey: string, codes: string[]) {
			tx(() => {
				const add = db.prepare(
					"INSERT INTO codes(code,batch_key) VALUES(?,?) ON CONFLICT(code) DO NOTHING",
				);
				for (const c of codes) add.run(c.toUpperCase(), batchKey);
			});
		},
		/** Takes a free code of the batch for this phone's birthday year; undefined when the batch has none left. */
		assign(g: {
			phone: string;
			year: number;
			batchKey: string;
			amount: number;
			minOrder: number;
			validFrom: number;
			validTo: number;
			now: number;
		}) {
			return tx(() => {
				const had = gift(g.phone, g.year);
				if (had) return had;
				const free = db
					.prepare(
						"SELECT code FROM codes WHERE batch_key=? AND assigned=0 ORDER BY code LIMIT 1",
					)
					.get(g.batchKey) as { code: string } | undefined;
				if (!free) return undefined;
				db.prepare("UPDATE codes SET assigned=1 WHERE code=?").run(free.code);
				db.prepare(
					`INSERT INTO gifts(phone,year,code,batch_key,amount,min_order,valid_from,valid_to,created_at)
 VALUES(?,?,?,?,?,?,?,?,?)`,
				).run(
					g.phone,
					g.year,
					free.code,
					g.batchKey,
					g.amount,
					g.minOrder,
					g.validFrom,
					g.validTo,
					g.now,
				);
				return gift(g.phone, g.year) as GiftRow;
			});
		},
		setSent(code: string, channel: "zalo" | "mail", status: string) {
			db.prepare(`UPDATE gifts SET ${channel}=? WHERE code=?`).run(
				status,
				code,
			);
		},
		markManual(code: string, now: number) {
			return (
				db.prepare("UPDATE gifts SET manual_at=? WHERE code=?").run(now, code)
					.changes > 0
			);
		},
		/** "Đã nhắn" for several codes at once (admin bulk action); returns how many were found. */
		markManualMany(codes: string[], now: number) {
			return tx(() => {
				const mark = db.prepare(
					"UPDATE gifts SET manual_at=? WHERE code=? AND manual_at IS NULL",
				);
				return codes.reduce((n, c) => n + mark.run(now, c).changes, 0);
			});
		},
		/** Every gift, for the staff list (one query instead of one per customer and year). */
		allGifts: () => db.prepare("SELECT * FROM gifts").all() as GiftRow[],
		/** Gifts still to message by hand: not sent by Zalo or email, not marked, not used, still valid. */
		pendingManual: (today: number) =>
			db
				.prepare(
					`SELECT g.*, b.name, b.email, b.day, b.month, b.zalo AS want_zalo, b.mail AS want_mail
 FROM gifts g JOIN birthdays b ON b.phone=g.phone
 WHERE g.manual_at IS NULL AND g.used_order IS NULL AND g.valid_to>=?
  AND coalesce(g.zalo,'')<>'sent' AND coalesce(g.mail,'')<>'sent'`,
				)
				.all(today) as (GiftRow & {
				name: string;
				email: string | null;
				day: number;
				month: number;
				want_zalo: number;
				want_mail: number;
			})[],
		/** The website order that used the code (checkout, after Nhanh accepted the order). */
		markUsed(code: string, orderRef: string, now: number) {
			return (
				db
					.prepare(
						"UPDATE gifts SET used_order=?, used_at=? WHERE code=? AND used_order IS NULL",
					)
					.run(orderRef, now, code.trim().toUpperCase()).changes > 0
			);
		},
		markNhanhUsed(code: string, now: number) {
			db.prepare("UPDATE gifts SET nhanh_used=? WHERE code=?").run(now, code);
		},
		/** Gifts used on the website but not yet marked used in Nhanh (retried by the job). */
		usedNotInNhanh: () =>
			db
				.prepare(
					"SELECT * FROM gifts WHERE used_order IS NOT NULL AND nhanh_used IS NULL",
				)
				.all() as GiftRow[],
		/** Staff list: gifts whose window touches [from, to], newest birthdays first, with the customer. */
		giftsBetween: (from: number, to: number) =>
			db
				.prepare(
					`SELECT g.*, b.name, b.email, b.day, b.month, b.zalo AS want_zalo, b.mail AS want_mail
 FROM gifts g JOIN birthdays b ON b.phone=g.phone WHERE g.valid_to>=? AND g.valid_from<=? ORDER BY g.valid_from, g.phone`,
				)
				.all(from, to) as (GiftRow & {
				name: string;
				email: string | null;
				day: number;
				month: number;
				want_zalo: number;
				want_mail: number;
			})[],
		counts: () =>
			db
				.prepare(
					"SELECT sum(state='saved') saved, sum(state='declined') declined, sum(stopped_at IS NOT NULL) stopped FROM birthdays",
				)
				.get() as { saved: number; declined: number; stopped: number },
		/** One job at a time across processes; the lock lapses after ttl if its holder died. */
		lock(name: string, now: number, ttl: number) {
			return tx(() => {
				const until = Number(kv(`lock:${name}`) ?? 0);
				if (until > now) return false;
				setKv(`lock:${name}`, String(now + ttl));
				return true;
			});
		},
		unlock: (name: string) => setKv(`lock:${name}`, null),
	};
}
export type BirthdayStore = ReturnType<typeof openBirthdays>;
