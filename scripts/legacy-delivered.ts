// Task 222 (M5-39): the website no longer reads the old POS copy (nhanh.sqlite), but the opening-night export scripts
// (export-admin-data-for-crm.ts, import-birthdays-to-crm.ts) must still count orders the old POS delivered when they
// decide which birthdays reached a delivered order. This is src/server/birthday/delivered.ts as it was on crm/m5
// (c720a46), kept here for those scripts only; the website itself uses the CRM order feed (src/server/birthday/delivered.ts).
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

/**
 * Phones with at least one website order that reached the customer (owner 02/11/2026: "phải thành công mới ghi nhận").
 * A birthday gift goes only to these, so cancelled or never-collected COD orders made with many numbers earn nothing.
 * Nhanh mode reads the status Nhanh reported for the order (webhook or the 10-minute order list); a fixture order has
 * no Nhanh projection and keeps its own status. A deleted order never counts. An order placed through the CRM (Task
 * 212) counts when the CRM order feed (crm.sqlite in the same data folder) reports it delivered: a delivery date and a
 * status that is not returned or cancelled. Read-only: no file is created here.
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
	const crmFile = join(resolve(dataDir), "crm.sqlite");
	const crm = existsSync(crmFile)
		? new Database(crmFile, { readonly: true, fileMustExist: true })
		: null;
	try {
		const projection = nhanh?.prepare(
			"SELECT value FROM nhanh_state WHERE key=?",
		);
		const hasCrmOrders = !!crm
			?.prepare(
				"SELECT 1 FROM sqlite_master WHERE type='table' AND name='crm_orders'",
			)
			.get();
		const crmProjection = hasCrmOrders
			? crm?.prepare(
					"SELECT status, delivered_at FROM crm_orders WHERE external_ref=?",
				)
			: undefined;
		// 500 phones per query keeps well under SQLite's bound-parameter limit.
		for (let i = 0; i < phones.length; i += 500) {
			const chunk = phones.slice(i, i + 500);
			const rows = db
				.prepare(
					`SELECT json_extract(payload,'$.order.publicRef') ref, json_extract(payload,'$.order.recipient.mobile') phone,
 json_extract(payload,'$.order.status') status, json_extract(payload,'$.order.source') source FROM orders
 WHERE json_extract(payload,'$.order.recipient.mobile') IN (${chunk.map(() => "?").join(",")})`,
				)
				.all(...chunk) as {
				ref: string;
				phone: string;
				status: string;
				source: string | null;
			}[];
			for (const r of rows) {
				if (out.has(r.phone)) continue;
				if (r.source === "crm") {
					const p = crmProjection?.get(r.ref) as
						| { status: string; delivered_at: string | null }
						| undefined;
					if (
						p?.delivered_at &&
						p.status !== "returned" &&
						p.status !== "cancelled"
					)
						out.add(r.phone);
					continue;
				}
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
		crm?.close();
	}
	return out;
}
