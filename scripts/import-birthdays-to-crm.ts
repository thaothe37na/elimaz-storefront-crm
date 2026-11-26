// Send the website's birthday sign-ups to the CRM, stop codes and "stopped" state kept (webImportBirthdays, CRM Task
// 491): an old "Hủy nhận quà sinh nhật" link then still works at the CRM, and a customer who stopped stays stopped.
// One step of the opening night (Task 213b), with the owner's OK at that moment: dry run by default (reads and checks
// everything, sends nothing); --apply sends 500 profiles per call. Reads birthday.sqlite (and, for "already had a
// delivered web order", commerce.sqlite, crm.sqlite and nhanh.sqlite through src/server/birthday/delivered.ts) from a
// private copy, never the live files, never Nhanh. Prints counts and item positions only: no phone, name, email or
// stop code. CRM_SERVICE_KEY is read from the environment and never printed.
//
//   node scripts/import-birthdays-to-crm.ts [--data-dir <dir>] [--nhanh-dir <dir>]            (dry run)
//   CRM_API_URL=… CRM_SERVICE_KEY=… node scripts/import-birthdays-to-crm.ts --apply [--data-dir <dir>] [--nhanh-dir <dir>]
//
// Safe to run again: a profile the CRM already has with the same stop code is skipped; one the CRM has with another
// code (the first registration wins) is reported by position in conflicts and not changed, except that a stop on the
// website still stops it. "Không, cảm ơn" rows (declined) are not sign-ups: counted, not sent. A profile whose stop code
// already belongs to another customer's profile is rejected by the CRM (Task 510, reason stop_token_taken: no customer,
// no profile written): counted by reason with row positions, the other batches still go, and --apply then ends with
// exit code 3 (1 stays "failed, run again", 2 a usage error) so the owner looks at those rows.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";

/** One row of birthday.sqlite's birthdays table, as the export of Task 466 reads it. */
export type BirthdayRow = {
	phone: string;
	name: string;
	email: string | null;
	day: number | null;
	month: number | null;
	zalo: number;
	mail: number;
	state: string;
	created_at: number;
	stop_token: string;
	stopped_at: number | null;
};
/** WebBirthdayImportItem of the CRM contract. */
export type BirthdayImportItem = {
	phone: string;
	fullName?: string;
	day: number;
	month: number;
	zalo: boolean;
	mail: boolean;
	email?: string;
	stopToken: string;
	savedAt: string;
	stoppedAt?: string;
	legacyDelivered?: boolean;
};
export type BuiltImport = {
	items: BirthdayImportItem[];
	/** Rows the CRM would refuse: their position among the saved rows (from 1) and why; no personal data. */
	leftOut: string[];
	declined: number;
	/** rowOf[i]: the row position (as in leftOut) of items[i], to name a conflict the same way. */
	rowOf: number[];
};
export type BirthdayImportReport = {
	batches: number;
	sent: number;
	inserted: number;
	skipped: number;
	stopped: number;
	/** Positions (from 1) in the item list. */
	conflicts: number[];
	/** Items the CRM refused, nothing written (Task 510): position (from 1) in the item list and the CRM's reason. */
	rejected: Rejection[];
};
export type Rejection = { at: number; reason: string };
type Answer = {
	inserted: number;
	skipped: number;
	stopped: number;
	conflicts: number[];
	/** Index from 0 in the batch, as the CRM sends it. */
	rejected: { index: number; reason: string }[];
};
/** One CRM call: the answer, or why not (status 0: no answer). */
export type PostBirthdays = (
	body: { items: BirthdayImportItem[] },
	idempotencyKey: string,
) => Promise<
	| { ok: true; data: Answer }
	| { ok: false; status: number; error: string; retryAfterMs?: number }
>;

/** As the CRM's customer.NormalizePhone: 0, 84 or +84, then 9 or 10 digits not starting with 0. */
const PHONE = /^(?:\+84|84|0)[1-9]\d{8,9}$/;
const STOP = /^[A-Za-z0-9_-]{16,100}$/;
/** What Go's mail.ParseAddress gives back unchanged (the CRM's check): dot-atom local part and domain. */
const ATOM = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const EMAIL = new RegExp(`^${ATOM}(?:\\.${ATOM})*@${ATOM}(?:\\.${ATOM})*$`);
const iso = (ms: number) => new Date(ms).toISOString();
/** 29/02 is a real birthday; 31/04 is not. */
const realDay = (day: number, month: number) =>
	day >= 1 && month >= 1 && month <= 12 && day <= new Date(Date.UTC(2024, month, 0)).getUTCDate();

/** Pure: the CRM items of the website's rows (order kept), with the rows the CRM would refuse left out and counted. */
export function buildBirthdayImport(rows: BirthdayRow[], delivered: ReadonlySet<string>): BuiltImport {
	const out: BuiltImport = { items: [], leftOut: [], declined: 0, rowOf: [] };
	let position = 0;
	/** Phones as the CRM keys them (+84…): two rows of one phone would make the CRM refuse the whole batch. */
	const phones = new Set<string>();
	for (const r of rows) {
		if (r.state === "declined") {
			out.declined++;
			continue;
		}
		position++;
		const why = (reason: string) => out.leftOut.push(`row ${position}: ${reason}`);
		if (r.state !== "saved") {
			why("state unknown");
			continue;
		}
		const digits = String(r.phone ?? "").replace(/[ \t.-]/g, "");
		if (!PHONE.test(digits)) {
			why("phone");
			continue;
		}
		const crmPhone = digits.replace(/^(?:\+84|84|0)/, "+84");
		if (phones.has(crmPhone)) {
			why("phone appears twice");
			continue;
		}
		phones.add(crmPhone);
		if (!Number.isInteger(r.day) || !Number.isInteger(r.month) || !realDay(r.day as number, r.month as number)) {
			why("day or month");
			continue;
		}
		if (!STOP.test(String(r.stop_token ?? ""))) {
			why("stop code");
			continue;
		}
		if (!Number.isFinite(r.created_at) || (r.stopped_at !== null && !Number.isFinite(r.stopped_at))) {
			why("dates");
			continue;
		}
		const email = typeof r.email === "string" && r.email.length <= 200 && EMAIL.test(r.email) ? r.email : undefined;
		const name = String(r.name ?? "").trim().slice(0, 200);
		out.rowOf.push(position);
		out.items.push({
			phone: r.phone,
			...(name ? { fullName: name } : {}),
			day: r.day as number,
			month: r.month as number,
			zalo: r.zalo === 1,
			// Mail without a usable address cannot be sent (and the CRM refuses it): Zalo consent alone is kept.
			mail: r.mail === 1 && !!email,
			...(email ? { email } : {}),
			stopToken: r.stop_token,
			savedAt: iso(r.created_at),
			...(r.stopped_at !== null ? { stoppedAt: iso(r.stopped_at) } : {}),
			legacyDelivered: delivered.has(r.phone),
		});
	}
	return out;
}

export async function importBirthdays(
	items: BirthdayImportItem[],
	options: {
		apply: boolean;
		post?: PostBirthdays;
		batchSize?: number;
		log?: (line: string) => void;
		sleep?: (ms: number) => Promise<void>;
		/** Part of each batch key: a resend inside one run reuses its key; random so the key says nothing of the batch. */
		runId?: string;
	},
): Promise<BirthdayImportReport> {
	const size = options.batchSize ?? 500;
	const log = options.log ?? (() => {});
	const runId = options.runId ?? randomUUID();
	const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
	const report: BirthdayImportReport = {
		batches: Math.ceil(items.length / size),
		sent: 0,
		inserted: 0,
		skipped: 0,
		stopped: 0,
		conflicts: [],
		rejected: [],
	};
	for (let i = 0; i < items.length; i += size) {
		const chunk = items.slice(i, i + size);
		const n = i / size + 1;
		if (!options.apply) {
			log(`Batch ${n}/${report.batches}: ${chunk.length} profiles (dry run, not sent)`);
			continue;
		}
		if (!options.post) throw new Error("no CRM connection");
		const key = `bimp-${createHash("sha256").update(`${runId}\n${n}\n${JSON.stringify(chunk)}`).digest("hex").slice(0, 60)}`;
		let answer = await options.post({ items: chunk }, key);
		// Busy (503, 429) or no answer: wait and resend the same batch with the same key, at most 5 times.
		for (let tries = 1; !answer.ok && answer.retryAfterMs !== undefined && tries <= 5; tries++) {
			await sleep(Math.min(answer.retryAfterMs, 30_000));
			answer = await options.post({ items: chunk }, key);
		}
		if (!answer.ok)
			throw new Error(
				`batch ${n}/${report.batches} not imported: ${answer.status || "no answer"} ${answer.error} (run again: imported profiles are skipped)`,
			);
		report.sent++;
		report.inserted += answer.data.inserted;
		report.skipped += answer.data.skipped;
		report.stopped += answer.data.stopped;
		report.conflicts.push(...answer.data.conflicts.map((at) => i + at + 1));
		report.rejected.push(...answer.data.rejected.map((r) => ({ at: i + r.index + 1, reason: r.reason })));
		log(
			`Batch ${n}/${report.batches}: Inserted ${answer.data.inserted}, Skipped ${answer.data.skipped}, Stopped ${answer.data.stopped}, Conflicts ${answer.data.conflicts.length}, Rejected ${answer.data.rejected.length}`,
		);
	}
	return report;
}

/** The CRM's reason as a short code (it is printed): anything else becomes "unknown". */
const reasonCode = (reason: unknown) =>
	typeof reason === "string" && /^[a-z_]{1,40}$/.test(reason) ? reason : "unknown";

/** "stop_token_taken: rows 3, 7; other: row 9", rows named as in "Left out" (rowOf maps item positions to rows). */
export function rejectedByReason(rejected: Rejection[], rowOf: number[]): string {
	const by = new Map<string, number[]>();
	for (const r of rejected) by.set(r.reason, [...(by.get(r.reason) ?? []), rowOf[r.at - 1] ?? r.at]);
	return [...by]
		.map(([reason, rows]) => `${reason} ${rows.length}: row${rows.length > 1 ? "s" : ""} ${rows.join(", ")}`)
		.join("; ");
}

/** webImportBirthdays over fetch; the key goes in the Authorization header only. */
export function crmPostBirthdays(baseUrl: string, serviceKey: string): PostBirthdays {
	const url = `${baseUrl.replace(/\/+$/, "")}/api/v1/web/birthdays/import`;
	return async (body, idempotencyKey) => {
		let res: Response;
		try {
			res = await fetch(url, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${serviceKey}`,
					"Content-Type": "application/json",
					Accept: "application/json",
					"Idempotency-Key": idempotencyKey,
				},
				body: JSON.stringify(body),
				redirect: "error",
				signal: AbortSignal.timeout(30_000),
			});
		} catch (e) {
			return { ok: false, status: 0, error: e instanceof Error ? e.name : "network", retryAfterMs: 5_000 };
		}
		const data = (await res.json().catch(() => null)) as (Partial<Answer> & { error?: string }) | null;
		if (res.ok && data && Array.isArray(data.conflicts))
			return {
				ok: true,
				data: {
					inserted: Number(data.inserted ?? 0),
					skipped: Number(data.skipped ?? 0),
					stopped: Number(data.stopped ?? 0),
					conflicts: data.conflicts.map(Number).filter(Number.isInteger),
					// A CRM before Task 510 sends no rejected (it reported those items in conflicts).
					rejected: (Array.isArray(data.rejected) ? data.rejected : [])
						.filter((r) => Number.isInteger(r?.index) && r.index >= 0 && r.index < body.items.length)
						.map((r) => ({ index: r.index, reason: reasonCode(r.reason) })),
				},
			};
		const retry = res.status === 503 || res.status === 429;
		const after = Number(res.headers.get("retry-after"));
		return {
			ok: false,
			status: res.status,
			// The CRM's error code only: never the body (it could echo an item).
			error: typeof data?.error === "string" ? data.error.slice(0, 60) : `http_${res.status}`,
			...(retry ? { retryAfterMs: Number.isFinite(after) && after > 0 ? after * 1000 : 2_000 } : {}),
		};
	};
}

/** Reads the rows and the delivered phones from a private copy of the data folder (removed afterwards). */
export async function readBirthdays(dataDir: string, nhanhDir: string) {
	const { copySqlite } = (await import(
		new URL("./export-admin-data-for-crm.ts", import.meta.url).href
	)) as typeof import("./export-admin-data-for-crm");
	const { deliveredPhones } = (await import(
		new URL("../src/server/birthday/delivered.ts", import.meta.url).href
	)) as typeof import("../src/server/birthday/delivered");
	if (!existsSync(join(dataDir, "birthday.sqlite"))) throw new Error(`no birthday.sqlite in ${dataDir}`);
	const work = mkdtempSync(join(tmpdir(), "birthday-import-"));
	try {
		copySqlite(dataDir, join(work, "data"), ["birthday.sqlite", "commerce.sqlite", "crm.sqlite"]);
		copySqlite(nhanhDir, join(work, "nhanh"), ["nhanh.sqlite"]);
		const db = new Database(join(work, "data", "birthday.sqlite"), { readonly: true, fileMustExist: true });
		let rows: BirthdayRow[];
		try {
			const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='birthdays'").get();
			rows = has
				? (db
						.prepare(
							"SELECT phone,name,email,day,month,zalo,mail,state,created_at,stop_token,stopped_at FROM birthdays ORDER BY created_at, phone",
						)
						.all() as BirthdayRow[])
				: [];
		} finally {
			db.close();
		}
		let delivered = new Set<string>();
		if (existsSync(join(work, "data", "commerce.sqlite"))) {
			const c = new Database(join(work, "data", "commerce.sqlite"), { readonly: true, fileMustExist: true });
			const hasOrders = !!c.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='orders'").get();
			c.close();
			if (hasOrders)
				delivered = deliveredPhones(
					rows.filter((r) => r.state === "saved").map((r) => r.phone),
					join(work, "data"),
					join(work, "nhanh"),
				);
		}
		return { rows, delivered };
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

async function main(argv: string[]) {
	const apply = argv.includes("--apply");
	const flag = (name: string) => {
		const at = argv.indexOf(name);
		return at >= 0 ? argv[at + 1] : undefined;
	};
	const known = new Set(["--apply", "--dry-run", "--data-dir", "--nhanh-dir"]);
	const bad = argv.find((a, i) => a.startsWith("--") && !known.has(a) && !["--data-dir", "--nhanh-dir"].includes(argv[i - 1]));
	if (bad || (apply && argv.includes("--dry-run"))) {
		process.stderr.write(
			"usage: node scripts/import-birthdays-to-crm.ts [--dry-run|--apply] [--data-dir <dir>] [--nhanh-dir <dir>]\n",
		);
		process.exitCode = 2;
		return;
	}
	const dataDir = resolve(flag("--data-dir") ?? process.env.FIXTURE_DATA_DIR ?? ".fixture-data");
	const nhanhDir = resolve(flag("--nhanh-dir") ?? process.env.NHANH_DATA_DIR ?? dataDir);
	const baseUrl = process.env.CRM_API_URL?.trim();
	const serviceKey = process.env.CRM_SERVICE_KEY?.trim();
	if (apply && (!baseUrl || !serviceKey)) throw new Error("CRM_API_URL and CRM_SERVICE_KEY are needed for --apply");
	const { rows, delivered } = await readBirthdays(dataDir, nhanhDir);
	const built = buildBirthdayImport(rows, delivered);
	const say = (line: string) => process.stdout.write(`${line}\n`);
	say(
		`Read ${rows.length} rows: ${built.items.length} to send (${built.items.filter((i) => i.stoppedAt).length} stopped, ${built.items.filter((i) => i.legacyDelivered).length} with a delivered web order), ${built.declined} declined left out, ${built.leftOut.length} refused here`,
	);
	for (const line of built.leftOut) say(`Left out: ${line}`);
	const report = await importBirthdays(built.items, {
		apply,
		...(apply ? { post: crmPostBirthdays(baseUrl as string, serviceKey as string) } : {}),
		log: say,
	});
	say(
		`${apply ? "Imported" : "Dry run, nothing sent:"} ${built.items.length} profiles in ${report.batches} batches. Inserted ${report.inserted}, Skipped ${report.skipped}, Stopped ${report.stopped}, Conflicts ${report.conflicts.length}${report.conflicts.length ? ` (rows ${report.conflicts.map((at) => built.rowOf[at - 1]).join(", ")})` : ""}, Rejected ${report.rejected.length}${report.rejected.length ? ` (${rejectedByReason(report.rejected, built.rowOf)})` : ""}`,
	);
	if (!apply) say("--apply only on the opening night, with the owner's OK (docs/tasks/task-213b.md).");
	if (report.rejected.length) {
		// The rest is imported (a rerun skips it); these rows are not: the owner decides what to do with them.
		process.stderr.write(
			`${report.rejected.length} profiles rejected by the CRM, nothing written for them (docs/tasks/task-213c.md)\n`,
		);
		process.exitCode = 3;
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main(process.argv.slice(2)).catch((e) => {
		process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
		process.exitCode = 1;
	});
