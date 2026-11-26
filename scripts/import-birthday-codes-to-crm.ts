// Send the exported birthday codes (export-birthday-codes.ts) to the CRM, 500 per call (webImportCoupons, Task 197).
// --dry-run checks the file and prints the batches without sending anything; --apply sends them. Safe to run again:
// codes the CRM already has with the same terms are skipped, other terms are reported as conflicts (never changed);
// a busy batch is resent with the same Idempotency-Key, and a new run uses new keys so its counts are fresh. CRM_SERVICE_KEY is read from the environment and never printed.
// boundPhone (CRM Task 491): the code then works only for orders to that phone; a code the CRM already has with
// another phone (or none) is a conflict. Phones are never printed (conflicts list codes only).
//
//   CRM_API_URL=… CRM_SERVICE_KEY=… node scripts/import-birthday-codes-to-crm.ts --dry-run|--apply birthday-codes.json
//
// Self-contained (node built-ins only) so Node runs it as is.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type ImportItem = {
	code: string;
	discountKind: "fixed" | "percent";
	value: number;
	maxDiscount?: number;
	minSubtotal?: number;
	validFrom: string;
	validTo: string;
	givenAt?: string;
	used?: boolean;
	batchName?: string;
	/** The phone the code was given to (required: see checkItems). */
	boundPhone: string;
};
export type ImportReport = {
	batches: number;
	sent: number;
	inserted: number;
	skipped: number;
	conflicts: string[];
};
/** One CRM call: the answer, or why not (status 0: no answer). */
export type PostImport = (
	body: { items: ImportItem[] },
	idempotencyKey: string,
) => Promise<
	| { ok: true; data: { inserted: number; skipped: number; conflicts: string[] } }
	| { ok: false; status: number; error: string; retryAfterMs?: number }
>;

const CODE = /^[A-Za-z0-9-]{3,32}$/;
/** As the CRM's customer.NormalizePhone: 0, 84 or +84, then 9 or 10 digits not starting with 0. */
const PHONE = /^(?:\+84|84|0)[1-9]\d{8,9}$/;
const okDate = (s: unknown) =>
	typeof s === "string" && !Number.isNaN(Date.parse(s));
const money = (n: unknown) =>
	typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Checks every item before anything is sent; the first problem names the item's position, not its code. */
export function checkItems(raw: unknown): ImportItem[] {
	const items = (raw as { items?: unknown })?.items;
	if (!Array.isArray(items)) throw new Error("file has no items array");
	const seen = new Set<string>();
	items.forEach((it: ImportItem, i) => {
		const bad = (why: string) => new Error(`item ${i + 1}: ${why}`);
		if (!it || typeof it !== "object") throw bad("not an object");
		if (!CODE.test(it.code)) throw bad("code");
		const code = it.code.toUpperCase();
		if (seen.has(code)) throw bad("code appears twice");
		seen.add(code);
		if (it.discountKind !== "fixed" && it.discountKind !== "percent")
			throw bad("discountKind");
		if (!money(it.value) || it.value < 1) throw bad("value");
		if (it.discountKind === "percent" && it.value > 100) throw bad("percent");
		if (it.maxDiscount !== undefined && !money(it.maxDiscount))
			throw bad("maxDiscount");
		if (it.minSubtotal !== undefined && !money(it.minSubtotal))
			throw bad("minSubtotal");
		if (!okDate(it.validFrom) || !okDate(it.validTo)) throw bad("dates");
		if (Date.parse(it.validTo) <= Date.parse(it.validFrom))
			throw bad("validTo before validFrom");
		if (it.givenAt !== undefined && !okDate(it.givenAt)) throw bad("givenAt");
		if (it.batchName !== undefined && String(it.batchName).length > 120)
			throw bad("batchName");
		// Every birthday code was given to one phone: without it the code would work for anyone at the CRM (and a
		// later import with the phone could not fix it: other terms are a conflict).
		if (
			typeof it.boundPhone !== "string" ||
			!PHONE.test(it.boundPhone.replace(/[\s.-]/g, ""))
		)
			throw bad("boundPhone");
	});
	return items as ImportItem[];
}

export async function importBirthdayCodes(
	items: ImportItem[],
	options: {
		apply: boolean;
		post?: PostImport;
		batchSize?: number;
		log?: (line: string) => void;
		sleep?: (ms: number) => Promise<void>;
		/** Part of each batch key: a resend inside one run reuses its key, a new run gets the CRM's fresh count. */
		runId?: string;
	},
): Promise<ImportReport> {
	const size = options.batchSize ?? 500;
	const log = options.log ?? (() => {});
	// Random: the key is a hash of the batch (phones included), so it must not be guessable from the batch alone.
	const runId = options.runId ?? randomUUID();
	const sleep =
		options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
	const report: ImportReport = {
		batches: Math.ceil(items.length / size),
		sent: 0,
		inserted: 0,
		skipped: 0,
		conflicts: [],
	};
	for (let i = 0; i < items.length; i += size) {
		const chunk = items.slice(i, i + size);
		const n = i / size + 1;
		if (!options.apply) {
			log(`Batch ${n}/${report.batches}: ${chunk.length} codes (dry run, not sent)`);
			continue;
		}
		if (!options.post) throw new Error("no CRM connection");
		const key = `imp-${createHash("sha256").update(`${runId}\n${JSON.stringify(chunk)}`).digest("hex").slice(0, 60)}`;
		let answer = await options.post({ items: chunk }, key);
		// Busy (503, 429): wait and resend the same batch with the same key, at most 5 times.
		for (let tries = 1; !answer.ok && answer.retryAfterMs !== undefined && tries <= 5; tries++) {
			await sleep(Math.min(answer.retryAfterMs, 30_000));
			answer = await options.post({ items: chunk }, key);
		}
		if (!answer.ok)
			throw new Error(
				`batch ${n}/${report.batches} not imported: ${answer.status || "no answer"} ${answer.error} (run again: imported codes are skipped)`,
			);
		report.sent++;
		report.inserted += answer.data.inserted;
		report.skipped += answer.data.skipped;
		report.conflicts.push(...answer.data.conflicts);
		log(
			`Batch ${n}/${report.batches}: Inserted ${answer.data.inserted}, Skipped ${answer.data.skipped}, Conflicts ${answer.data.conflicts.length}`,
		);
	}
	return report;
}

/** webImportCoupons over fetch; the key goes in the Authorization header only. */
export function crmPost(baseUrl: string, serviceKey: string): PostImport {
	const url = `${baseUrl.replace(/\/+$/, "")}/api/v1/web/coupons/import`;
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
			return {
				ok: false,
				status: 0,
				error: e instanceof Error ? e.name : "network",
				retryAfterMs: 5_000,
			};
		}
		const data = (await res.json().catch(() => null)) as {
			inserted?: number;
			skipped?: number;
			conflicts?: string[];
			error?: string;
		} | null;
		if (res.ok && data && Array.isArray(data.conflicts))
			return {
				ok: true,
				data: {
					inserted: Number(data.inserted ?? 0),
					skipped: Number(data.skipped ?? 0),
					conflicts: data.conflicts.map(String),
				},
			};
		const retry = res.status === 503 || res.status === 429;
		const after = Number(res.headers.get("retry-after"));
		return {
			ok: false,
			status: res.status,
			error: data?.error ?? `http_${res.status}`,
			...(retry
				? { retryAfterMs: Number.isFinite(after) && after > 0 ? after * 1000 : 2_000 }
				: {}),
		};
	};
}

async function main(argv: string[]) {
	const apply = argv.includes("--apply");
	const dry = argv.includes("--dry-run");
	const file = argv.find((a) => !a.startsWith("--"));
	if (apply === dry || !file) {
		process.stderr.write(
			"usage: node scripts/import-birthday-codes-to-crm.ts --dry-run|--apply <birthday-codes.json>\n",
		);
		process.exitCode = 2;
		return;
	}
	const items = checkItems(JSON.parse(readFileSync(file, "utf8")));
	const baseUrl = process.env.CRM_API_URL?.trim();
	const serviceKey = process.env.CRM_SERVICE_KEY?.trim();
	if (apply && (!baseUrl || !serviceKey))
		throw new Error("CRM_API_URL and CRM_SERVICE_KEY are needed for --apply");
	const report = await importBirthdayCodes(items, {
		apply,
		...(apply ? { post: crmPost(baseUrl as string, serviceKey as string) } : {}),
		log: (line) => process.stdout.write(`${line}\n`),
	});
	process.stdout.write(
		`${apply ? "Imported" : "Checked"} ${items.length} codes in ${report.batches} batches. Inserted ${report.inserted}, Skipped ${report.skipped}, Conflicts ${report.conflicts.length}${report.conflicts.length ? `: ${report.conflicts.join(", ")}` : ""}\n`,
	);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main(process.argv.slice(2)).catch((e) => {
		process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
		process.exitCode = 1;
	});
