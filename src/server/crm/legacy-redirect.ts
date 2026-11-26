// Old product URLs after the move from Nhanh to the CRM (Task 215, M5-32; QĐ20). In Nhanh mode a product lived at
// "/san-pham/<slugify(name)>-<Nhanh model id>"; in CRM mode its page is "/san-pham/<name>-<code>". src/proxy.ts asks
// here for every product URL in CRM mode: a slug that is EXACTLY an old Nhanh slug in crm-id-map.json (written by
// scripts/crm-id-map.ts) answers 301 to the CRM product's slug; anything else goes on to the page as today (404 when
// nothing is there). Exact match only, so a CRM slug that ends in digits ("…-ea26-150") is never taken for a Nhanh id.
// Categories (Task 215b): "/san-pham?categoryId=nhanh-cat-<id>" whose Nhanh category is in the map's `categories`
// (matched by name path) answers 301 to the same URL with "categoryId=crm-cat-<uuid>", every other parameter kept;
// a category not in the map goes on to the page as today (the page treats it as a removed category).
// Only in CRM mode: with Nhanh or fixtures the old URLs are the live ones and nothing changes.
// Light on purpose (node:fs and the env only): it runs in the proxy, in front of every page.
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { commerceMode } from "./settings";

/** Old Nhanh slug → CRM slug. */
export type LegacyIdMap = Map<string, string>;
/** Nhanh category id ("123") → CRM category id (uuid). */
export type LegacyCategoryMap = Map<string, string>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9-]{1,200}$/;
const record = (x: unknown): Record<string, unknown> =>
	x && typeof x === "object" && !Array.isArray(x)
		? (x as Record<string, unknown>)
		: {};

/** Old slug → new slug for every Nhanh model with a CRM product and a slug; null when not a version 1 map. */
export function parseLegacyIdMap(raw: unknown): LegacyIdMap | null {
	const m = record(raw);
	if (m.version !== 1) return null;
	const products = record(m.products);
	const productSlugs = record(m.productSlugs);
	const out: LegacyIdMap = new Map();
	for (const [nhanhId, old] of Object.entries(record(m.nhanhSlugs))) {
		const crmId = products[nhanhId];
		if (!/^\d{1,15}$/.test(nhanhId) || typeof crmId !== "string") continue;
		if (!UUID.test(crmId)) continue;
		const to = productSlugs[crmId];
		if (typeof old !== "string" || !SLUG.test(old)) continue;
		if (typeof to !== "string" || !SLUG.test(to) || to === old) continue;
		out.set(old, to);
	}
	return out;
}

/** Nhanh category id → CRM category id for every well-formed entry; null when not a version 1 map. */
export function parseLegacyCategoryMap(raw: unknown): LegacyCategoryMap | null {
	const m = record(raw);
	if (m.version !== 1) return null;
	const out: LegacyCategoryMap = new Map();
	for (const [nhanhId, crmId] of Object.entries(record(m.categories)))
		if (
			/^\d{1,15}$/.test(nhanhId) &&
			typeof crmId === "string" &&
			UUID.test(crmId)
		)
			out.set(nhanhId, crmId); // as mapping.ts writes crm-cat-<id>: the page compares exactly
	return out;
}

const NHANH_CATEGORY = /^nhanh-cat-(\d{1,15})$/;
export const CRM_CATEGORY_PARAM_PREFIX = "crm-cat-";

/**
 * The new query for an old category listing ("/san-pham?categoryId=nhanh-cat-<id>"): the same parameters, in the same
 * order, with categoryId set to the CRM category. Null when there is nothing to move (not the listing, no or several
 * categoryId, not a Nhanh category, not in the map): the request goes on.
 */
export function legacyCategorySearch(
	pathname: string,
	search: URLSearchParams,
	map: LegacyCategoryMap | null,
): URLSearchParams | null {
	if (!map?.size) return null;
	if (pathname !== "/san-pham" && pathname !== "/san-pham/") return null;
	const values = search.getAll("categoryId");
	if (values.length !== 1) return null;
	const id = NHANH_CATEGORY.exec(values[0])?.[1];
	const to = id ? map.get(id) : undefined;
	if (!to) return null;
	const out = new URLSearchParams(search);
	out.set("categoryId", CRM_CATEGORY_PARAM_PREFIX + to);
	return out;
}

/** The new product path for an old product path ("/san-pham/<slug>"), query kept by the caller; else null. */
export function legacyProductPath(
	pathname: string,
	map: LegacyIdMap | null,
): string | null {
	if (!map?.size) return null;
	const m = /^\/san-pham\/([^/]+)\/?$/.exec(pathname);
	if (!m) return null;
	let slug: string;
	try {
		slug = decodeURIComponent(m[1]);
	} catch {
		return null;
	}
	const to = map.get(slug);
	return to && to !== slug ? `/san-pham/${to}` : null;
}

type Loaded = { products: LegacyIdMap; categories: LegacyCategoryMap };
// One parsed map per file, read again when the file changes (it is written once, on opening night).
let cached: { file: string; mtimeMs: number; map: Loaded | null } | null = null;
let warned = false;

/** crm-id-map.json from CRM_ID_MAP_FILE or <FIXTURE_DATA_DIR>/crm-id-map.json; null when absent or unreadable. */
export function loadLegacyIdMap(
	env: Record<string, string | undefined> = process.env,
): LegacyIdMap | null {
	return loadLegacyMaps(env)?.products ?? null;
}

/** The category part of the same file; null when absent or unreadable. */
export function loadLegacyCategoryMap(
	env: Record<string, string | undefined> = process.env,
): LegacyCategoryMap | null {
	return loadLegacyMaps(env)?.categories ?? null;
}

function loadLegacyMaps(
	env: Record<string, string | undefined>,
): Loaded | null {
	const file = resolve(
		/*turbopackIgnore: true*/ env.CRM_ID_MAP_FILE?.trim() ||
			join(env.FIXTURE_DATA_DIR ?? ".fixture-data", "crm-id-map.json"),
	);
	let mtimeMs: number;
	try {
		mtimeMs = statSync(file).mtimeMs;
	} catch {
		return null;
	}
	if (cached?.file === file && cached.mtimeMs === mtimeMs) return cached.map;
	let map: Loaded | null = null;
	try {
		const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
		const products = parseLegacyIdMap(raw);
		const categories = parseLegacyCategoryMap(raw);
		map = products && categories ? { products, categories } : null;
	} catch {
		map = null;
	}
	if (map) warned = false;
	else if (!warned) {
		warned = true;
		console.warn(
			"[crm-id-map] file is not a version 1 map; old product and category URLs are not moved",
		);
	}
	cached = { file, mtimeMs, map };
	return map;
}

/** For src/proxy.ts: where an old Nhanh product URL now lives (CRM mode only), else null (the request goes on). */
export function movedProductPath(
	pathname: string,
	env: Record<string, string | undefined> = process.env,
): string | null {
	if (!pathname.startsWith("/san-pham/")) return null;
	if (commerceMode(env) !== "crm") return null;
	return legacyProductPath(pathname, loadLegacyIdMap(env));
}

/** For src/proxy.ts: the new query of an old Nhanh category listing (CRM mode only), else null (the request goes on). */
export function movedCategorySearch(
	pathname: string,
	search: URLSearchParams,
	env: Record<string, string | undefined> = process.env,
): URLSearchParams | null {
	if (pathname !== "/san-pham" && pathname !== "/san-pham/") return null;
	if (!search.get("categoryId")?.startsWith("nhanh-cat-")) return null;
	if (commerceMode(env) !== "crm") return null;
	return legacyCategorySearch(pathname, search, loadLegacyCategoryMap(env));
}
