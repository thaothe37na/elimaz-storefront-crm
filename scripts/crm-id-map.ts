// Nhanh → CRM id map for the storefront's own data (Task 215, M5-32; QĐ20). Reads the last Nhanh snapshot in the
// website's database (nhanh.sqlite: model code, SKU, Nhanh ids) and the CRM catalogue (webCatalogProducts, or the
// website's local CRM copy with --crm-copy), matches models by product code and SKUs by SKU, and writes
// crm-id-map.json. Never calls Nhanh; changes nothing but the output file. Prints every Nhanh row it could not match.
//
//   CRM_API_URL=… CRM_SERVICE_KEY=… node scripts/crm-id-map.ts [--data-dir .fixture-data] [--out <file>] [--crm-copy]
//
// Categories (Task 215b): a Nhanh category matches the CRM category with the same name path ("Áo > Áo sơ mi", names
// compared without case or extra spaces); a path that two CRM categories share is never guessed (unmatched).
// The map is read by src/server/crm/legacy-redirect.ts (src/proxy.ts: 301 for old product and category URLs in CRM
// mode), by scripts/apply-crm-id-map.ts (wishlist and reviews) and by the admin export (Task 466).
// Self-contained (node built-ins and better-sqlite3) so Node runs it as is; slugify and productCode are copies
// of src/features/text.ts and src/server/nhanh/naming.ts, kept equal by scripts/crm-id-map.test.ts.
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";

export const MAP_VERSION = 1;
export type UnmatchedReason =
	| "no_code"
	| "not_found"
	| "ambiguous"
	| "product_unmatched"
	| "other_product";
export type CategoryUnmatchedReason = "not_found" | "ambiguous" | "parent_loop";
export type CrmIdMap = {
	version: 1;
	generatedAt: string;
	/** Nhanh model id → CRM product id. */
	products: Record<string, string>;
	/** Nhanh SKU (variant) id → CRM variant id. */
	variants: Record<string, string>;
	/** CRM product id → its storefront slug as src/server/crm/mapping.ts builds it (left out when two share it). */
	productSlugs: Record<string, string>;
	/** Nhanh model id → the slug the website served it at in Nhanh mode (nhanh-projection.ts): old URLs match it exactly. */
	nhanhSlugs: Record<string, string>;
	/** CRM variant id → CRM product id, for the variants in `variants`. */
	variantProducts: Record<string, string>;
	/** Nhanh category id → CRM category id (same name path). Old "?categoryId=nhanh-cat-<id>" URLs move there. */
	categories: Record<string, string>;
	unmatched: {
		products: {
			nhanhId: number;
			code: string;
			name: string;
			shown: boolean;
			reason: UnmatchedReason;
		}[];
		variants: {
			nhanhId: number;
			nhanhProductId: number;
			sku: string;
			shown: boolean;
			reason: UnmatchedReason;
		}[];
		categories: {
			nhanhId: number;
			path: string[];
			reason: CategoryUnmatchedReason;
		}[];
	};
};

/** What the map needs from the Nhanh snapshot. */
export type NhanhModel = { id: number; name: string; code: string };
export type NhanhSku = {
	id: number;
	modelId: number;
	code: string;
	/** On the website now (not hidden, has colour and size): the rows that matter most when unmatched. */
	shown: boolean;
};
export type NhanhCategory = { id: number; name: string; parentId: number | null };
/** What the map needs from a CRM WebCategory (webCatalogTaxonomy). */
export type CrmCategoryLite = { id: string; name: string; parentId?: string };
/** What the map needs from a CRM WebProduct. */
export type CrmProductLite = {
	id: string;
	code: string;
	name: string;
	status: string;
	variants: {
		id: string;
		sku: string;
		status: string;
		sellable: boolean;
		color: string;
		size: string;
	}[];
};

// Copy of src/features/text.ts slugify (product slugs depend on it).
const stripAccents = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
export const slugify = (s: string, max = 80) =>
	stripAccents(s)
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, max);
// Copy of src/server/nhanh/naming.ts productCode: the code shoppers and staff see ("EA26.150").
const codePrefix = /^\s*(E[A-Z]{0,3})\s?(\d{2})\.?(\d{3})\s*[-–:]?\s*/i;
export function productCode(name: string, code?: string | null) {
	const fromCode = code?.trim().replace(/\s+/g, "");
	const m = name.match(codePrefix);
	const derived = m ? `${m[1]}${m[2]}.${m[3]}` : undefined;
	const raw = fromCode || derived;
	if (!raw) return undefined;
	const n = raw.toUpperCase().match(/^(E[A-Z]{0,3})(\d{2})\.?(\d{3})$/);
	return n ? `${n[1]}${n[2]}.${n[3]}` : raw.toUpperCase();
}
const skuKey = (s: string) => s.trim().replace(/\s+/g, "").toUpperCase();

/** The slug src/server/crm/mapping.ts gives a CRM product (without its rare same-slug suffix, see buildIdMap). */
export function crmSlug(p: { id: string; name: string; code: string }) {
	const name = p.name.replace(/\s+/g, " ").trim();
	const code = p.code.trim().slice(0, 100);
	return `${slugify(name) || "san-pham"}-${code ? slugify(code) || p.id.slice(0, 8) : p.id.slice(0, 8)}`;
}

const nameKey = (s: string) =>
	s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");

/**
 * Name path from the top of a category tree, as the website lists it (nhanh-projection.ts, mapping.ts): a parent
 * that is not in the tree, or the category itself, means top level. Null on a parent loop.
 */
function categoryPath<K>(
	start: K,
	byId: Map<K, { name: string; parent: K | null | undefined }>,
): string[] | null {
	const path: string[] = [];
	const seen = new Set<K>();
	for (let at: K | null = start; at !== null; ) {
		const c = byId.get(at);
		if (!c || seen.has(at) || seen.size >= 20) return null;
		seen.add(at);
		path.unshift(c.name.replace(/\s+/g, " ").trim());
		at =
			c.parent !== null &&
			c.parent !== undefined &&
			c.parent !== at &&
			byId.has(c.parent)
				? c.parent
				: null;
	}
	return path;
}

/** Pure: Nhanh category id → CRM category id by name path; a path two CRM categories share stays unmatched. */
export function matchCategories(
	nhanh: NhanhCategory[],
	crmAll: CrmCategoryLite[],
): Pick<CrmIdMap, "categories"> & {
	unmatched: CrmIdMap["unmatched"]["categories"];
} {
	// A malformed CRM entry (no id or name) is left out, so it can neither match nor stop the run.
	const crm = crmAll.filter(
		(c) =>
			!!c &&
			typeof c.id === "string" &&
			typeof c.name === "string" &&
			(c.parentId === undefined || typeof c.parentId === "string"),
	);
	const crmById = new Map(
		crm.map((c) => [c.id, { name: c.name, parent: c.parentId }]),
	);
	const byPath = new Map<string, string[]>();
	for (const c of crm) {
		const path = categoryPath(c.id, crmById);
		if (!path) continue;
		const key = path.map(nameKey).join("\u0000");
		byPath.set(key, [...(byPath.get(key) ?? []), c.id]);
	}
	const nhanhById = new Map(
		nhanh.map((c) => [c.id, { name: c.name, parent: c.parentId }]),
	);
	const out: ReturnType<typeof matchCategories> = {
		categories: {},
		unmatched: [],
	};
	for (const c of nhanh) {
		const path = categoryPath(c.id, nhanhById);
		if (!path) {
			out.unmatched.push({
				nhanhId: c.id,
				path: [c.name.trim().slice(0, 120)],
				reason: "parent_loop",
			});
			continue;
		}
		const hits = byPath.get(path.map(nameKey).join("\u0000")) ?? [];
		if (hits.length === 1) out.categories[String(c.id)] = hits[0];
		else
			out.unmatched.push({
				nhanhId: c.id,
				path: path.map((n) => n.slice(0, 120)),
				reason: hits.length ? "ambiguous" : "not_found",
			});
	}
	return out;
}

/** Pure: matches the Nhanh snapshot to the CRM catalogue. Models by product code, SKUs by SKU inside the matched model. */
export function buildIdMap(
	nhanh: { models: NhanhModel[]; skus: NhanhSku[]; categories?: NhanhCategory[] },
	crm: CrmProductLite[],
	now = new Date(),
	crmCategories: CrmCategoryLite[] = [],
): CrmIdMap {
	const cats = matchCategories(nhanh.categories ?? [], crmCategories);
	const byCode = new Map<string, CrmProductLite[]>();
	for (const p of crm) {
		const key = productCode(p.name, p.code);
		if (!key) continue;
		byCode.set(key, [...(byCode.get(key) ?? []), p]);
	}
	const bySku = new Map<string, { productId: string; variantId: string }[]>();
	for (const p of crm)
		for (const v of p.variants) {
			const key = skuKey(v.sku);
			if (!key) continue;
			bySku.set(key, [
				...(bySku.get(key) ?? []),
				{ productId: p.id, variantId: v.id },
			]);
		}
	// The storefront adds "-<8 hex>" when two shown products share a slug; which one gets it depends on the copy's
	// order, so a shared slug is left out of productSlugs (rows that need it stay as they are and are counted).
	const slugCount = new Map<string, number>();
	const shownCrm = crm.filter((p) =>
		p.variants.some(
			(v) =>
				p.status === "active" &&
				v.status === "active" &&
				v.sellable &&
				v.color.trim() &&
				v.size.trim(),
		),
	);
	for (const p of shownCrm)
		slugCount.set(crmSlug(p), (slugCount.get(crmSlug(p)) ?? 0) + 1);

	const map: CrmIdMap = {
		version: MAP_VERSION,
		generatedAt: now.toISOString(),
		products: {},
		variants: {},
		productSlugs: {},
		nhanhSlugs: {},
		variantProducts: {},
		categories: cats.categories,
		unmatched: { products: [], variants: [], categories: cats.unmatched },
	};
	const shownModels = new Set(
		nhanh.skus.filter((s) => s.shown).map((s) => s.modelId),
	);
	for (const m of nhanh.models) {
		// An old slug that is also a CRM page on sale is left out: the proxy would hide that page.
		const old = `${slugify(m.name) || "san-pham"}-${m.id}`;
		if (!slugCount.has(old)) map.nhanhSlugs[String(m.id)] = old;
		const key = productCode(m.name, m.code);
		let hits = key ? (byCode.get(key) ?? []) : [];
		// An old copy (draft, discontinued) next to the one on sale: the one on sale wins; two on sale stay ambiguous.
		if (hits.length > 1 && hits.filter((p) => p.status === "active").length === 1)
			hits = hits.filter((p) => p.status === "active");
		if (hits.length === 1) {
			map.products[String(m.id)] = hits[0].id;
			continue;
		}
		map.unmatched.products.push({
			nhanhId: m.id,
			code: key ?? "",
			name: m.name.trim().slice(0, 120),
			shown: shownModels.has(m.id),
			reason: !key ? "no_code" : hits.length ? "ambiguous" : "not_found",
		});
	}
	for (const s of nhanh.skus) {
		const product = map.products[String(s.modelId)];
		const key = skuKey(s.code);
		const hits = key ? (bySku.get(key) ?? []) : [];
		let reason: UnmatchedReason | null = null;
		if (!key) reason = "no_code";
		else if (!product) reason = "product_unmatched";
		else if (hits.length === 0) reason = "not_found";
		else if (hits.length > 1) reason = "ambiguous";
		else if (hits[0].productId !== product) reason = "other_product";
		if (reason) {
			map.unmatched.variants.push({
				nhanhId: s.id,
				nhanhProductId: s.modelId,
				sku: s.code.trim().slice(0, 100),
				shown: s.shown,
				reason,
			});
			continue;
		}
		map.variants[String(s.id)] = hits[0].variantId;
		map.variantProducts[hits[0].variantId] = hits[0].productId;
	}
	const used = new Set(Object.values(map.products));
	for (const p of crm)
		if (used.has(p.id) && (slugCount.get(crmSlug(p)) ?? 0) <= 1)
			map.productSlugs[p.id] = crmSlug(p);
	return map;
}

/** The last Nhanh snapshot in the website's nhanh.sqlite (read only). */
export function readNhanhSnapshot(dataDir: string) {
	const db = new Database(join(resolve(dataDir), "nhanh.sqlite"), {
		readonly: true,
		fileMustExist: true,
	});
	try {
		const models = (
			db.prepare("SELECT id, payload FROM nhanh_models ORDER BY id").all() as {
				id: number;
				payload: string;
			}[]
		).map((r) => {
			const p = JSON.parse(r.payload) as { name?: string; code?: string };
			return { id: r.id, name: String(p.name ?? ""), code: String(p.code ?? "") };
		});
		const skus = (
			db
				.prepare("SELECT id, model_id, payload FROM nhanh_variants ORDER BY id")
				.all() as { id: number; model_id: number; payload: string }[]
		).map((r) => {
			const p = JSON.parse(r.payload) as {
				code?: string;
				publication?: string;
				color?: string | null;
				size?: string | null;
			};
			return {
				id: r.id,
				modelId: r.model_id,
				code: String(p.code ?? ""),
				shown: p.publication !== "HIDDEN" && !!p.color && !!p.size,
			};
		});
		const hasCategories = !!db
			.prepare(
				"SELECT 1 FROM sqlite_master WHERE type='table' AND name='nhanh_categories'",
			)
			.get();
		const categories: NhanhCategory[] = hasCategories
			? (
					db
						.prepare(
							"SELECT id, name, parent_id FROM nhanh_categories ORDER BY id",
						)
						.all() as { id: number; name: string; parent_id: number | null }[]
				).map((r) => ({
					id: r.id,
					name: String(r.name ?? ""),
					parentId: r.parent_id ?? null,
				}))
			: [];
		return { models, skus, categories };
	} finally {
		db.close();
	}
}

/** The website's local CRM catalogue copy (crm.sqlite, kept by catalog-sync in CRM mode), read only. */
export function readCrmCopy(dataDir: string): CrmProductLite[] {
	const db = new Database(join(resolve(dataDir), "crm.sqlite"), {
		readonly: true,
		fileMustExist: true,
	});
	try {
		return (
			db.prepare("SELECT payload FROM crm_products ORDER BY id").all() as {
				payload: string;
			}[]
		).map((r) => JSON.parse(r.payload) as CrmProductLite);
	} finally {
		db.close();
	}
}

/** The CRM taxonomy the website keeps in its copy (crm_state "taxonomy"); null when the copy has none yet. */
export function readCrmCopyCategories(dataDir: string): CrmCategoryLite[] | null {
	const db = new Database(join(resolve(dataDir), "crm.sqlite"), {
		readonly: true,
		fileMustExist: true,
	});
	try {
		const row = db
			.prepare("SELECT value FROM crm_state WHERE key='taxonomy'")
			.get() as { value: string } | undefined;
		if (!row) return null;
		const t = JSON.parse(row.value) as { categories?: CrmCategoryLite[] };
		return Array.isArray(t.categories) ? t.categories : null;
	} finally {
		db.close();
	}
}

type Fetched<T> = { body: T | null };
/** One GET with the service key in the Authorization header only; busy (429, 503, no answer) is sent again 4 times. */
async function getJson<T>(
	url: string,
	serviceKey: string,
	label: string,
	sleep: (ms: number) => Promise<void>,
): Promise<Fetched<T>> {
	for (let tries = 0; ; tries++) {
		let res: Response | null = null;
		try {
			res = await fetch(url, {
				headers: {
					Authorization: `Bearer ${serviceKey}`,
					Accept: "application/json",
				},
				redirect: "error",
				signal: AbortSignal.timeout(30_000),
			});
		} catch {
			res = null;
		}
		if (res?.ok) return { body: (await res.json().catch(() => null)) as T | null };
		const busy = !res || res.status === 429 || res.status === 503;
		if (!busy || tries >= 4)
			throw new Error(`${label}: ${res ? `http_${res.status}` : "no answer"}`);
		await sleep(2_000 * (tries + 1));
	}
}

/** The CRM category tree (webCatalogTaxonomy). */
export async function fetchCrmCategories(
	baseUrl: string,
	serviceKey: string,
	options: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<CrmCategoryLite[]> {
	const sleep =
		options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
	const { body } = await getJson<{ categories?: CrmCategoryLite[] }>(
		`${baseUrl.replace(/\/+$/, "")}/api/v1/web/catalog/taxonomy`,
		serviceKey,
		"CRM taxonomy",
		sleep,
	);
	if (!body || !Array.isArray(body.categories))
		throw new Error("CRM taxonomy: not a taxonomy");
	return body.categories;
}

/** Every product page of webCatalogProducts. The key goes in the Authorization header only. */
export async function fetchCrmCatalog(
	baseUrl: string,
	serviceKey: string,
	options: { sleep?: (ms: number) => Promise<void>; maxPages?: number } = {},
): Promise<CrmProductLite[]> {
	const sleep =
		options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
	const base = `${baseUrl.replace(/\/+$/, "")}/api/v1/web/catalog/products`;
	const out: CrmProductLite[] = [];
	let cursor: string | undefined;
	for (let page = 1; page <= (options.maxPages ?? 1000); page++) {
		const url = `${base}?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
		type Page = { items?: CrmProductLite[]; nextCursor?: string };
		const { body } = await getJson<Page>(
			url,
			serviceKey,
			`CRM catalogue page ${page}`,
			sleep,
		);
		if (!body || !Array.isArray(body.items))
			throw new Error(`CRM catalogue page ${page}: not a product page`);
		out.push(...body.items);
		cursor = body.nextCursor;
		if (!cursor) return out;
	}
	throw new Error("CRM catalogue: too many pages");
}

export function writeMap(file: string, map: CrmIdMap) {
	const tmp = `${file}.tmp-${process.pid}`;
	try {
		writeFileSync(tmp, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o644 });
		renameSync(tmp, file);
	} finally {
		rmSync(tmp, { force: true });
	}
}

export function summary(
	map: CrmIdMap,
	nhanh: { models: number; skus: number; categories?: number },
) {
	const lines = [
		`Products: ${Object.keys(map.products).length}/${nhanh.models} matched, ${map.unmatched.products.length} unmatched (${map.unmatched.products.filter((p) => p.shown).length} on the website now)`,
		`SKUs: ${Object.keys(map.variants).length}/${nhanh.skus} matched, ${map.unmatched.variants.length} unmatched (${map.unmatched.variants.filter((v) => v.shown).length} on the website now)`,
		`Categories: ${Object.keys(map.categories).length}/${nhanh.categories ?? 0} matched, ${map.unmatched.categories.length} unmatched`,
	];
	for (const p of map.unmatched.products)
		lines.push(
			`  product nhanh ${p.nhanhId} "${p.code}" ${p.name}${p.shown ? " [shown]" : ""}: ${p.reason}`,
		);
	for (const v of map.unmatched.variants)
		lines.push(
			`  sku nhanh ${v.nhanhId} (model ${v.nhanhProductId}) "${v.sku}"${v.shown ? " [shown]" : ""}: ${v.reason}`,
		);
	for (const c of map.unmatched.categories)
		lines.push(
			`  category nhanh ${c.nhanhId} "${c.path.join(" > ")}": ${c.reason}`,
		);
	return lines;
}

function arg(argv: string[], name: string) {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : undefined;
}

const FLAGS = new Set(["--data-dir", "--out", "--crm-copy"]);

async function main(argv: string[]) {
	for (let i = 0; i < argv.length; i++) {
		if (!FLAGS.has(argv[i])) {
			process.stderr.write(
				`unknown argument ${argv[i]}\nusage: node scripts/crm-id-map.ts [--data-dir <dir>] [--out <file>] [--crm-copy]\n`,
			);
			process.exitCode = 2;
			return;
		}
		if (argv[i] !== "--crm-copy") i++;
	}
	const dataDir = resolve(
		arg(argv, "--data-dir") ?? process.env.FIXTURE_DATA_DIR ?? ".fixture-data",
	);
	const out = resolve(arg(argv, "--out") ?? join(dataDir, "crm-id-map.json"));
	const nhanh = readNhanhSnapshot(dataDir);
	let crm: CrmProductLite[];
	let crmCategories: CrmCategoryLite[] | null;
	if (argv.includes("--crm-copy")) {
		crm = readCrmCopy(dataDir);
		crmCategories = readCrmCopyCategories(dataDir);
	} else {
		const baseUrl = process.env.CRM_API_URL?.trim();
		const serviceKey = process.env.CRM_SERVICE_KEY?.trim();
		if (!baseUrl || !serviceKey)
			throw new Error(
				"CRM_API_URL and CRM_SERVICE_KEY are needed (or --crm-copy to read the website's CRM copy)",
			);
		crm = await fetchCrmCatalog(baseUrl, serviceKey);
		crmCategories = await fetchCrmCategories(baseUrl, serviceKey);
	}
	if (!crmCategories)
		process.stdout.write(
			"No CRM taxonomy in the copy yet: no category is matched (old category URLs keep today's behaviour)\n",
		);
	const map = buildIdMap(nhanh, crm, new Date(), crmCategories ?? []);
	writeMap(out, map);
	for (const line of summary(map, {
		models: nhanh.models.length,
		skus: nhanh.skus.length,
		categories: nhanh.categories.length,
	}))
		process.stdout.write(`${line}\n`);
	process.stdout.write(`Wrote ${out} (CRM products read: ${crm.length})\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main(process.argv.slice(2)).catch((e) => {
		process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
		process.exitCode = 1;
	});
