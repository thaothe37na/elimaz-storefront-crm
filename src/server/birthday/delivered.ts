import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

/**
 * Phones with at least one website order that reached the customer (owner 02/11/2026: "phải thành công mới ghi nhận").
 * A birthday gift goes only to these, so cancelled or never-collected COD orders made with many numbers earn nothing.
 * Nhanh mode reads the status Nhanh reported for the order (webhook or the 10-minute order list); a fixture order has
 * no Nhanh projection and keeps its own status. A deleted order never counts. Read-only: no file is created here.
 */
export function deliveredPhones(
	phones: readonly string[],
	dataDir: string,
	nhanhDir: string = process.env.NHANH_DATA_DIR ?? dataDir,
): Set<string> {
	const out = new Set<string>();
	const commerce = join(resolve(dataDir), "commerce.sqlite");
	if (!phones.length || !existsSync(commerce)) return out;
	const nhanhFile = join(resolve(nhanhDir), "nhanh.sqlite");
	const db = new Database(commerce, { readonly: true, fileMustExist: true });
	const nhanh = existsSync(nhanhFile)
		? new Database(nhanhFile, { readonly: true, fileMustExist: true })
		: null;
	try {
		const projection = nhanh?.prepare(
			"SELECT value FROM nhanh_state WHERE key=?",
		);
		// 500 phones per query keeps well under SQLite's bound-parameter limit.
		for (let i = 0; i < phones.length; i += 500) {
			const chunk = phones.slice(i, i + 500);
			const rows = db
				.prepare(
					`SELECT json_extract(payload,'$.order.publicRef') ref, json_extract(payload,'$.order.recipient.mobile') phone,
 json_extract(payload,'$.order.status') status FROM orders
 WHERE json_extract(payload,'$.order.recipient.mobile') IN (${chunk.map(() => "?").join(",")})`,
				)
				.all(...chunk) as { ref: string; phone: string; status: string }[];
			for (const r of rows) {
				if (out.has(r.phone)) continue;
				const raw = projection?.get(`order:${r.ref}`) as
					| { value: string }
					| undefined;
				const p = raw
					? (JSON.parse(raw.value) as { status?: string; deletedAt?: number })
					: null;
				const status = p ? (p.deletedAt ? "" : p.status) : r.status;
				if (status === "Delivered") out.add(r.phone);
			}
		}
	} finally {
		db.close();
		nhanh?.close();
	}
	return out;
}
