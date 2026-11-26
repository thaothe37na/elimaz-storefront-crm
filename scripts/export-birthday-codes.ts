// Export the birthday gift codes the website handed out that still work (Task 213, M5-30), for the CRM to import
// (import-birthday-codes-to-crm.ts → webImportCoupons). Reads birthday.sqlite only (never Nhanh), read-only.
// Expired codes are left out; used ones go with used: true so the CRM refuses them too. Each code goes with the phone
// it was given to (boundPhone, CRM Task 491): at the CRM it then works only for orders to that phone, as on the
// website. No name or email leaves here, but the file holds phones: write it outside the repository, delete it after
// the import, and never paste it in a chat or a ticket. Counts only go to stderr.
//
//   node scripts/export-birthday-codes.ts [--data-dir <dir>] > /safe/place/birthday-codes.json
//
// Self-contained (node built-ins and better-sqlite3) so Node runs it as is.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";

const DAY = 86_400_000;
const VN = 7 * 3_600_000;
/** 0:00 Vietnam time of a birthday.sqlite day number (days since 1970-01-01 in Vietnam time). */
const startOfVnDay = (day: number) => new Date(day * DAY - VN).toISOString();
const vnDay = (ms: number) => Math.floor((ms + VN) / DAY);

/** One code in the CRM's import shape (WebCouponImportItem). */
export type ExportedCode = {
	code: string;
	discountKind: "fixed";
	value: number;
	minSubtotal?: number;
	validFrom: string;
	/** The moment the code stops working: 0:00 Vietnam time after its last day. */
	validTo: string;
	givenAt?: string;
	used: boolean;
	batchName?: string;
	/** The phone the gift was given to (0xxxxxxxxx); the CRM binds the code to it. */
	boundPhone: string;
};

type Row = {
	phone: string;
	code: string;
	amount: number;
	min_order: number;
	valid_from: number;
	valid_to: number;
	created_at: number;
	used_order: string | null;
	name: string | null;
};

export function exportBirthdayCodes(file: string, now: number) {
	const db = new Database(file, { readonly: true, fileMustExist: true });
	try {
		const today = vnDay(now);
		const rows = db
			.prepare(
				`SELECT g.phone, g.code, g.amount, g.min_order, g.valid_from, g.valid_to, g.created_at, g.used_order, b.name
 FROM gifts g LEFT JOIN batches b ON b.key = g.batch_key
 WHERE g.valid_to >= ? ORDER BY g.valid_from, g.code`,
			)
			.all(today) as Row[];
		return rows.map(
			(r): ExportedCode => ({
				code: r.code.toUpperCase(),
				discountKind: "fixed",
				value: r.amount,
				...(r.min_order > 0 ? { minSubtotal: r.min_order } : {}),
				validFrom: startOfVnDay(r.valid_from),
				validTo: startOfVnDay(r.valid_to + 1),
				givenAt: new Date(r.created_at).toISOString(),
				used: r.used_order !== null,
				...(r.name ? { batchName: r.name.slice(0, 120) } : {}),
				boundPhone: r.phone,
			}),
		);
	} finally {
		db.close();
	}
}

function main(argv: string[]) {
	const at = argv.indexOf("--data-dir");
	const dir = resolve(
		at >= 0
			? (argv[at + 1] ?? "")
			: (process.env.FIXTURE_DATA_DIR ?? ".fixture-data"),
	);
	const items = exportBirthdayCodes(resolve(dir, "birthday.sqlite"), Date.now());
	process.stdout.write(
		`${JSON.stringify({ exportedAt: new Date().toISOString(), items }, null, 2)}\n`,
	);
	process.stderr.write(
		`Exported ${items.length} codes (${items.filter((i) => i.used).length} used)\n`,
	);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main(process.argv.slice(2));
