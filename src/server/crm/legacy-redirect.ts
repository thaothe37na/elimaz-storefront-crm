// Old product URLs after the move from Nhanh to the CRM (Task 215, M5-32; QĐ20). In Nhanh mode a product lived at
// "/san-pham/<slugify(name)>-<Nhanh model id>"; in CRM mode its page is "/san-pham/<name>-<code>". src/proxy.ts asks
// here for every product URL in CRM mode: a slug that is EXACTLY an old Nhanh slug in crm-id-map.json (written by
// scripts/crm-id-map.ts) answers 301 to the CRM product's slug; anything else goes on to the page as today (404 when
// nothing is there). Exact match only, so a CRM slug that ends in digits ("…-ea26-150") is never taken for a Nhanh id.
// Only in CRM mode: with Nhanh or fixtures the old URLs are the live ones and nothing changes.
// Light on purpose (node:fs and the env only): it runs in the proxy, in front of every page.
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { commerceMode } from "./settings";

/** Old Nhanh slug → CRM slug. */
export type LegacyIdMap = Map<string, string>;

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

// One parsed map per file, read again when the file changes (it is written once, on opening night).
let cached: { file: string; mtimeMs: number; map: LegacyIdMap | null } | null =
	null;
let warned = false;

/** crm-id-map.json from CRM_ID_MAP_FILE or <FIXTURE_DATA_DIR>/crm-id-map.json; null when absent or unreadable. */
export function loadLegacyIdMap(
	env: Record<string, string | undefined> = process.env,
): LegacyIdMap | null {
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
	let map: LegacyIdMap | null = null;
	try {
		map = parseLegacyIdMap(JSON.parse(readFileSync(file, "utf8")));
	} catch {
		map = null;
	}
	if (map) warned = false;
	else if (!warned) {
		warned = true;
		console.warn(
			"[crm-id-map] file is not a version 1 map; old product URLs stay 404",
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
