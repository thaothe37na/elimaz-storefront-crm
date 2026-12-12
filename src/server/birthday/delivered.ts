import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

/**
 * Phones with at least one website order that reached the customer (owner 02/11/2026: "phải thành công mới ghi nhận").
 * A birthday gift goes only to these, so cancelled or never-collected COD orders made with many numbers earn nothing.
 * A fixture order (and one left from before the CRM, Task 222) counts by its own stored status. An order placed
 * through the CRM (Task 212) counts when the CRM order feed (crm.sqlite in the same data folder) reports it delivered:
 * a delivery date and a status that is not returned or cancelled. Read-only: no file is created here.
 */
export function deliveredPhones(
	phones: readonly string[],
	dataDir: string,
): Set<string> {
	const out = new Set<string>();
	const commerce = join(resolve(dataDir), "commerce.sqlite");
	if (!phones.length || !existsSync(commerce)) return out;
	const db = new Database(commerce, { readonly: true, fileMustExist: true });
	const crmFile = join(resolve(dataDir), "crm.sqlite");
	const crm = existsSync(crmFile)
		? new Database(crmFile, { readonly: true, fileMustExist: true })
		: null;
	try {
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
				if (r.status === "Delivered") out.add(r.phone);
			}
		}
	} finally {
		db.close();
		crm?.close();
	}
	return out;
}
