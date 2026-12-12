// Moves the storefront's own references from Nhanh ids to CRM ids with crm-id-map.json (Task 215, M5-32; QĐ20 as
// changed by Task 450): only the wishlist and the reviews in engagement.sqlite. Campaigns, looks, banners and
// feedback are not changed here; the admin export (Task 466) uses the map when they go to the CRM.
//
//   node scripts/apply-crm-id-map.ts --dry-run|--apply [--data-dir .fixture-data] [--map <crm-id-map.json>]
//
// --dry-run (the default when neither is given) opens the database read only and prints what would change.
// --apply first copies engagement.sqlite next to itself (engagement.sqlite.bak-crm-id-map-<time>, 0600), then changes
// every row in one transaction. Run it with the website stopped (RUNBOOK, opening night): a row written between the
// backup and the change would not be in the backup. A row is a Nhanh row while its variant id is "nhanh-<id>"; changed rows carry
// "crm-<uuid>", so a second run changes nothing. Rows whose SKU is not in the map stay as they are and are counted
// ("SKU missing" when the product matched: give the SKU a code, make the map again and rerun).
// To undo: stop the website and put the backup back in place of engagement.sqlite.
// Prints counts only: no customer id, name or review text.
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";

const NHANH_VARIANT = "nhanh-";
const CRM_VARIANT = "crm-";

/** The parts of crm-id-map.json this script reads. */
export type IdMapForApply = {
	/** Nhanh model id → CRM product id (to tell "product matched, SKU not" from "nothing matched"). */
	products: Record<string, string>;
	variants: Record<string, string>;
	productSlugs: Record<string, string>;
	variantProducts: Record<string, string>;
};
export type KindReport = {
	/** Rows still on Nhanh ids before the run. */
	nhanhRows: number;
	changed: number;
	/** Product not in the map either: row left as it is. */
	unmatched: number;
	/** Product matched but this SKU did not (no or wrong SKU): row left as it is; fix the SKU, map and run again. */
	skuMissing: number;
	/** Wishlist only: the customer already saved the CRM product, so the old row is removed instead. */
	merged: number;
	/** Reviews only: the customer already reviewed the CRM product, so the old row is left as it is. */
	conflicts: number;
};
export type ApplyReport = {
	apply: boolean;
	backup: string | null;
	wishlist: KindReport;
	reviews: KindReport;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NHANH_ID = /^\d{1,15}$/;
// The engagement store accepts slugs of this shape only (src/server/engagement/store.ts).
const SLUG = /^[a-z0-9-]{1,120}$/;

/** Refuses the whole file when any entry is malformed (a hand-edited map must not write bad rows). */
export function checkMap(raw: unknown): IdMapForApply {
	const m = raw as Partial<IdMapForApply> & { version?: unknown };
	const isRecord = (
		x: unknown,
		key: RegExp,
		value: RegExp,
	): x is Record<string, string> =>
		!!x &&
		typeof x === "object" &&
		!Array.isArray(x) &&
		Object.entries(x).every(
			([k, v]) => key.test(k) && typeof v === "string" && value.test(v),
		);
	if (
		!m ||
		m.version !== 1 ||
		!isRecord(m.products, NHANH_ID, UUID) ||
		!isRecord(m.variants, NHANH_ID, UUID) ||
		!isRecord(m.productSlugs, UUID, SLUG) ||
		!isRecord(m.variantProducts, UUID, UUID) ||
		// Task 215b: categories (Nhanh category id → CRM category id) are optional (maps written before them), checked
		// like the rest when present: one bad entry refuses the whole file.
		("categories" in m &&
			!isRecord((m as { categories?: unknown }).categories, NHANH_ID, UUID))
	)
		throw new Error("not a crm-id-map.json (version 1) file");
	return {
		products: m.products,
		variants: m.variants,
		productSlugs: m.productSlugs,
		variantProducts: m.variantProducts,
	};
}

const empty = (): KindReport => ({
	nhanhRows: 0,
	changed: 0,
	unmatched: 0,
	skuMissing: 0,
	merged: 0,
	conflicts: 0,
});

/** CRM variant id and slug for a Nhanh variant id ("nhanh-123"), or null when the map has no answer. */
function target(map: IdMapForApply, variantId: string) {
	const crmVariant = map.variants[variantId.slice(NHANH_VARIANT.length)];
	if (!crmVariant) return null;
	const product = map.variantProducts[crmVariant];
	const slug = product ? map.productSlugs[product] : undefined;
	return slug ? { variantId: CRM_VARIANT + crmVariant, slug } : null;
}
/** A Nhanh slug ends in its model id: is that model's product in the map? */
const productMatched = (map: IdMapForApply, slug: string) => {
	const id = /-(\d{1,15})$/.exec(slug)?.[1];
	return !!id && !!map.products[id];
};

/** Plans (and with apply: true, makes) the changes on an open engagement database. */
export function applyIdMapTo(
	db: Database.Database,
	map: IdMapForApply,
	apply: boolean,
) {
	const like = `${NHANH_VARIANT}%`;
	const wishlist = empty();
	const reviews = empty();
	const run = () => {
		const wishRows = db
			.prepare(
				"SELECT rowid AS r, customer_id AS c, slug, variant_id AS v FROM wishlist WHERE variant_id LIKE ? ORDER BY rowid",
			)
			.all(like) as { r: number; c: string; slug: string; v: string }[];
		const wishHas = db.prepare(
			"SELECT 1 FROM wishlist WHERE customer_id=? AND slug=?",
		);
		const wishMove = db.prepare(
			"UPDATE wishlist SET slug=?, variant_id=? WHERE rowid=?",
		);
		const wishDrop = db.prepare("DELETE FROM wishlist WHERE rowid=?");
		// Slugs taken in this run (dry run included), so two old rows of one customer for one CRM product merge.
		const wishTaken = new Set<string>();
		for (const row of wishRows) {
			wishlist.nhanhRows++;
			const to = target(map, row.v);
			if (!to) {
				if (productMatched(map, row.slug)) wishlist.skuMissing++;
				else wishlist.unmatched++;
				continue;
			}
			const key = `${row.c}\n${to.slug}`;
			if (
				wishTaken.has(key) ||
				(to.slug !== row.slug && wishHas.get(row.c, to.slug))
			) {
				wishlist.merged++;
				if (apply) wishDrop.run(row.r);
				continue;
			}
			wishTaken.add(key);
			wishlist.changed++;
			if (apply) wishMove.run(to.slug, to.variantId, row.r);
		}
		const reviewRows = db
			.prepare(
				"SELECT id, customer_id AS c, slug, variant_id AS v FROM reviews WHERE variant_id LIKE ? ORDER BY rowid",
			)
			.all(like) as { id: string; c: string; slug: string; v: string }[];
		const reviewHas = db.prepare(
			"SELECT 1 FROM reviews WHERE customer_id=? AND slug=?",
		);
		const reviewMove = db.prepare(
			"UPDATE reviews SET slug=?, variant_id=? WHERE id=?",
		);
		const reviewTaken = new Set<string>();
		for (const row of reviewRows) {
			reviews.nhanhRows++;
			const to = target(map, row.v);
			if (!to) {
				if (productMatched(map, row.slug)) reviews.skuMissing++;
				else reviews.unmatched++;
				continue;
			}
			const key = `${row.c}\n${to.slug}`;
			if (
				reviewTaken.has(key) ||
				(to.slug !== row.slug && reviewHas.get(row.c, to.slug))
			) {
				reviews.conflicts++;
				continue;
			}
			reviewTaken.add(key);
			reviews.changed++;
			if (apply) reviewMove.run(to.slug, to.variantId, row.id);
		}
	};
	if (apply) db.transaction(run).immediate();
	else run();
	return { wishlist, reviews };
}

/** Opens <dataDir>/engagement.sqlite, backs it up on --apply, and moves the rows. */
export async function applyCrmIdMap(options: {
	dataDir: string;
	map: IdMapForApply;
	apply: boolean;
	now?: () => Date;
}): Promise<ApplyReport> {
	const file = join(resolve(options.dataDir), "engagement.sqlite");
	if (!existsSync(file)) throw new Error(`${file} not found`);
	const db = new Database(file, {
		readonly: !options.apply,
		fileMustExist: true,
		timeout: 5000,
	});
	try {
		let backup: string | null = null;
		if (options.apply) {
			const stamp = (options.now?.() ?? new Date())
				.toISOString()
				.replace(/[:.]/g, "-");
			backup = `${file}.bak-crm-id-map-${stamp}`;
			if (existsSync(backup)) throw new Error(`${backup} already exists`);
			// SQLite's online backup: a consistent copy even with the website running (WAL). The file holds
			// customer data (newsletter e-mails too): created 0600 from the first byte, not chmod-ed afterwards.
			const umask = process.umask(0o077);
			try {
				await db.backup(backup);
			} finally {
				process.umask(umask);
			}
			chmodSync(backup, 0o600);
		}
		return { apply: options.apply, backup, ...applyIdMapTo(db, options.map, options.apply) };
	} finally {
		db.close();
	}
}

export function reportLines(r: ApplyReport) {
	const verb = r.apply ? "Changed" : "Would change";
	return [
		...(r.backup ? [`Backup: ${r.backup}`] : []),
		`Wishlist: ${r.wishlist.nhanhRows} Nhanh rows; ${verb} ${r.wishlist.changed}, merged ${r.wishlist.merged}, SKU missing ${r.wishlist.skuMissing}, unmatched ${r.wishlist.unmatched}`,
		`Reviews: ${r.reviews.nhanhRows} Nhanh rows; ${verb} ${r.reviews.changed}, conflicts ${r.reviews.conflicts}, SKU missing ${r.reviews.skuMissing}, unmatched ${r.reviews.unmatched}`,
		r.apply ? "Applied." : "Dry run: nothing changed.",
	];
}

function arg(argv: string[], name: string) {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : undefined;
}

async function main(argv: string[]) {
	const apply = argv.includes("--apply");
	let bad = false;
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--data-dir" || argv[i] === "--map") i++;
		else if (argv[i] !== "--apply" && argv[i] !== "--dry-run") bad = true;
	}
	if (bad || (apply && argv.includes("--dry-run"))) {
		process.stderr.write(
			"usage: node scripts/apply-crm-id-map.ts --dry-run|--apply [--data-dir <dir>] [--map <file>]\n",
		);
		process.exitCode = 2;
		return;
	}
	const dataDir = resolve(
		arg(argv, "--data-dir") ?? process.env.FIXTURE_DATA_DIR ?? ".fixture-data",
	);
	const mapFile = resolve(arg(argv, "--map") ?? join(dataDir, "crm-id-map.json"));
	const map = checkMap(JSON.parse(readFileSync(mapFile, "utf8")));
	const report = await applyCrmIdMap({ dataDir, map, apply });
	for (const line of reportLines(report)) process.stdout.write(`${line}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main(process.argv.slice(2)).catch((e) => {
		process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
		process.exitCode = 1;
	});
