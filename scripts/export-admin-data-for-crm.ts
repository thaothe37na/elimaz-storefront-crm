// Export what staff managed in the old admin, for the CRM import (Task 466, M5-54; QĐ42; the import is Task 467,
// `crm import-website-data`). Reads the website's own data folder only, read only: discount campaigns, home banners
// and looks (commerce.sqlite), banner pictures (banner-images/), feedback (feedback.sqlite), birthdays and the gift
// settings (birthday.sqlite; never the Zalo token pair or any other kv row), the web-order pause (admin.sqlite) and
// the web carriers (carrier-settings.json), plus which birthday phones already had a delivered web order
// (src/server/birthday/delivered.ts). Nhanh ids become CRM ids with crm-id-map.json (Task 215). Never calls Nhanh or
// the CRM and writes nothing in the data folder.
//
//   node scripts/export-admin-data-for-crm.ts --out-dir <folder outside the repo> [--data-dir .fixture-data]
//        [--map <crm-id-map.json>] [--nhanh-dir <folder of nhanh.sqlite>]
//
// Writes <out-dir>/admin-export-<time>/ (0700; files 0600, it holds phones, names and feedback):
// - data.json (version 1): what the CRM imports.
// - unmatched.json: every record left out of data.json and why (a product not in the map, a photo that is not one of
//   the look's pieces, a missing banner picture…). A record is never half exported: one unknown reference keeps the
//   whole record out, so a campaign never covers fewer products and a look never loses a piece without anyone seeing.
//   Fix the map (or the data) and export again.
// - banner-images/<id>.webp: the full-size picture of each exported image banner (the website keeps no original;
//   this is the largest copy it has). The phone-size "-s" copies are not exported (the CRM makes its own).
// Categories are not in crm-id-map.json: a category goes as its Nhanh id and its name path (["Áo", "Áo sơ mi"]) for
// the import to find by name in the CRM. Run it with the website stopped, or on a copy, so every file is of one moment.
// Prints counts per kind only: no phone, name, email or feedback text.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import Database from "better-sqlite3";

export const EXPORT_VERSION = 1;

/** Copy of src/server/birthday/rules.ts DEFAULT_GIFT_SETTINGS (what the website uses before staff save any). */
export const DEFAULT_GIFT_SETTINGS = {
	enabled: true,
	amount: 50000,
	daysBefore: 7,
	validDays: 14,
	minLeadDays: 30,
	minOrder: 0,
};
/** Nhanh carrier ids the website uses (shipping/carrier-settings.ts) → the CRM carrier account code (Task 467). */
export const CARRIER_CODES: Record<number, string> = {
	2: "vtp",
	26: "best",
	29: "spx",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NHANH_MODEL = /^nhanh-model-(\d{1,15})$/;
const NHANH_CAT = /^nhanh-cat-(\d{1,15})$/;
const CRM_MODEL = /^crm-model-([0-9a-f-]{36})$/i;
const IMAGE_ID = /^[a-f0-9]{32}$/;

/** The parts of crm-id-map.json the export reads (checked by apply-crm-id-map.ts checkMap). */
export type IdMap = {
	products: Record<string, string>;
	variants: Record<string, string>;
};
export type NhanhLookup = {
	/** Nhanh model id → its photos in Nhanh's order (avatar first) and its SKUs. */
	models: Map<number, { images: string[] }>;
	variants: Map<number, { modelId: number; images: string[] }>;
	categories: Map<number, { name: string; parentId: number | null }>;
};
type Json = Record<string, unknown>;
export type Sources = {
	campaigns: Json[];
	banners: { revision: number; items: Json[] } | null;
	looks: { revision: number; items: Json[] } | null;
	feedback: FeedbackRow[];
	birthdays: BirthdayRow[];
	/** kv 'settings' of birthday.sqlite as stored, null when staff never saved. */
	giftSettings: string | null;
	/** admin_settings 'checkoutPause' as stored, null when never set. */
	checkoutPause: string | null;
	/** carrier-settings.json as read, null when there is no file (every carrier offered). */
	carriers: string | null;
	nhanh: NhanhLookup;
	/** Banner picture ids whose full-size file is in banner-images/. */
	bannerImages: Set<string>;
};
export type FeedbackRow = {
	id: string;
	topic: string;
	mood: number | null;
	body: string;
	name: string | null;
	contact: string | null;
	order_ref: string | null;
	page: string | null;
	device: string | null;
	state: string;
	note: string | null;
	created_at: number;
	updated_at: number;
};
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
export type CategoryRef = { nhanhId: number; path: string[] };
export type UnmatchedItem = {
	kind:
		| "campaign"
		| "banner"
		| "look"
		| "feedback"
		| "birthday"
		| "giftSettings"
		| "checkoutPause"
		| "carriers";
	id: string;
	reasons: string[];
	/** The record as the website keeps it, so staff can see what was left out. */
	record: unknown;
};
export type ExportResult = {
	data: {
		version: 1;
		exportedAt: string;
		idMapGeneratedAt: string | null;
		campaigns: Json[];
		banners: { revision: number; items: Json[] } | null;
		looks: { revision: number; items: Json[] } | null;
		feedback: Json[];
		birthdays: { declinedLeftOut: number; profiles: Json[] };
		giftSettings: Json;
		checkoutPause: Json;
		carriers: Json;
	};
	unmatched: { version: 1; items: UnmatchedItem[] };
	/** Banner picture ids to copy next to data.json. */
	images: string[];
};

const iso = (ms: number | null | undefined) =>
	typeof ms === "number" && Number.isFinite(ms)
		? new Date(ms).toISOString()
		: undefined;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const optional = <T>(key: string, v: T | undefined | null) =>
	v === undefined || v === null || v === "" ? {} : { [key]: v };

/** Resolves Nhanh references; every miss is written to `reasons` (the record then stays out of data.json). */
function resolver(map: IdMap, nhanh: NhanhLookup) {
	const product = (ref: unknown, reasons: string[]) => {
		const s = str(ref);
		const crm = CRM_MODEL.exec(s)?.[1];
		if (crm && UUID.test(crm)) return crm.toLowerCase();
		const id = NHANH_MODEL.exec(s)?.[1];
		if (!id) {
			reasons.push(`product ${JSON.stringify(s)}: not a Nhanh product id`);
			return undefined;
		}
		const out = map.products[id];
		if (!out) reasons.push(`product ${s}: not in crm-id-map.json`);
		return out;
	};
	const category = (ref: unknown, reasons: string[]): CategoryRef | undefined => {
		const s = str(ref);
		const id = NHANH_CAT.exec(s)?.[1];
		const start = id ? Number(id) : Number.NaN;
		if (!nhanh.categories.has(start)) {
			reasons.push(`category ${JSON.stringify(s)}: not a Nhanh category in nhanh.sqlite`);
			return undefined;
		}
		const path: string[] = [];
		const seen = new Set<number>();
		for (let at: number | null = start; at !== null; ) {
			const c = nhanh.categories.get(at);
			if (!c || seen.has(at) || seen.size >= 10) {
				reasons.push(`category ${s}: parent loop in nhanh.sqlite`);
				return undefined;
			}
			seen.add(at);
			path.unshift(c.name.trim());
			// As the website lists it (nhanh-projection.ts): a parent Nhanh does not list, or itself, = top level.
			at =
				c.parentId && c.parentId !== at && nhanh.categories.has(c.parentId)
					? c.parentId
					: null;
		}
		return { nhanhId: start, path };
	};
	return { product, category };
}

function exportCampaign(c: Json, r: ReturnType<typeof resolver>, reasons: string[]) {
	const scope = c.scope;
	const targets = Array.isArray(c.targetIds) ? c.targetIds : [];
	if (!UUID.test(str(c.id))) reasons.push("id is not a uuid");
	if (scope !== "all" && scope !== "products" && scope !== "categories")
		reasons.push(`scope ${JSON.stringify(scope)} unknown`);
	if (!["draft", "enabled", "paused"].includes(str(c.state)))
		reasons.push(`state ${JSON.stringify(c.state)} unknown`);
	if (scope !== "all" && targets.length === 0) reasons.push("no targets");
	const products =
		scope === "products" ? targets.map((t) => r.product(t, reasons)) : [];
	const categories =
		scope === "categories" ? targets.map((t) => r.category(t, reasons)) : [];
	return {
		id: str(c.id).toLowerCase(),
		name: str(c.name),
		scope,
		...(scope === "products" ? { productIds: products } : {}),
		...(scope === "categories" ? { categories } : {}),
		percent: c.percent,
		startsAt: c.startsAt,
		endsAt: c.endsAt,
		allowCoupon: c.allowCoupon === true,
		clearance: c.clearance === true,
		/** As on the website; the import brings an enabled one in paused (QĐ35). */
		state: c.state,
		revision: c.revision,
		...optional("createdAt", c.createdAt as string),
		...optional("updatedAt", c.updatedAt as string),
	};
}

function exportBanner(
	b: Json,
	position: number,
	r: ReturnType<typeof resolver>,
	campaigns: { exported: Set<string>; leftOut: Set<string> },
	images: Set<string>,
	reasons: string[],
) {
	const campaign = (id: unknown) => {
		const s = str(id).toLowerCase();
		if (campaigns.exported.has(s)) return s;
		reasons.push(
			campaigns.leftOut.has(s)
				? `campaign ${s} is in unmatched.json`
				: `campaign ${JSON.stringify(s)} not found`,
		);
		return undefined;
	};
	const picture = (id: unknown) => {
		const s = str(id);
		if (!IMAGE_ID.test(s) || !images.has(s)) {
			reasons.push(`picture ${JSON.stringify(s)} not in banner-images/`);
			return undefined;
		}
		return { file: `banner-images/${s}.webp` };
	};
	const image = b.image as Json | undefined;
	const link = b.link as Json | undefined;
	if (!UUID.test(str(b.id))) reasons.push("id is not a uuid");
	let outLink: Json | undefined;
	if (link) {
		const kind = link.kind;
		if (kind === "campaign") outLink = { kind, campaignId: campaign(link.id) };
		else if (kind === "category") outLink = { kind, category: r.category(link.id, reasons) };
		else if (kind === "product") outLink = { kind, productId: r.product(link.id, reasons) };
		else if (kind === "offers") outLink = { kind };
		else reasons.push(`link kind ${JSON.stringify(kind)} unknown`);
	}
	return {
		id: str(b.id).toLowerCase(),
		position,
		enabled: b.enabled === true,
		kind: b.kind,
		...(b.campaignId !== undefined ? { campaignId: campaign(b.campaignId) } : {}),
		...(b.categoryId !== undefined ? { category: r.category(b.categoryId, reasons) } : {}),
		kicker: str(b.kicker),
		title: str(b.title),
		cta: str(b.cta),
		...optional("startsAt", b.startsAt as string),
		...optional("endsAt", b.endsAt as string),
		theme: str(b.theme) || "auto",
		productIds: (Array.isArray(b.productIds) ? b.productIds : []).map((p) =>
			r.product(p, reasons),
		),
		...(image
			? {
					image: {
						desktop: picture(image.desktop),
						...(image.mobile !== undefined ? { mobile: picture(image.mobile) } : {}),
					},
				}
			: {}),
		alt: str(b.alt),
		...(outLink ? { link: outLink } : {}),
	};
}

/** The look photo is a Nhanh photo URL of one of its pieces → that piece's CRM product and the photo's place. */
function lookPhoto(
	photo: unknown,
	items: Json[],
	map: IdMap,
	nhanh: NhanhLookup,
	reasons: string[],
) {
	const url = str(photo).trim();
	for (const item of items) {
		const modelId = Number(NHANH_MODEL.exec(str(item.productId))?.[1]);
		const productId = map.products[String(modelId)];
		const model = nhanh.models.get(modelId);
		if (!model || !productId) continue;
		const at = model.images.indexOf(url);
		if (at >= 0) return { productId, imagePosition: at };
		for (const [variantId, v] of nhanh.variants) {
			if (v.modelId !== modelId) continue;
			const vAt = v.images.indexOf(url);
			if (vAt < 0) continue;
			const crmVariant = map.variants[String(variantId)];
			if (!crmVariant) {
				reasons.push(`photo: on Nhanh SKU ${variantId}, which is not in crm-id-map.json`);
				return undefined;
			}
			return { productId, variantId: crmVariant, imagePosition: vAt };
		}
	}
	reasons.push("photo: not a Nhanh photo of the look's (matched) pieces");
	return undefined;
}

function exportLook(
	l: Json,
	position: number,
	r: ReturnType<typeof resolver>,
	map: IdMap,
	nhanh: NhanhLookup,
	reasons: string[],
) {
	const items = (Array.isArray(l.items) ? l.items : []) as Json[];
	if (!UUID.test(str(l.id))) reasons.push("id is not a uuid");
	if (items.length === 0) reasons.push("no pieces");
	return {
		id: str(l.id).toLowerCase(),
		position,
		enabled: l.enabled === true,
		name: str(l.name),
		title: str(l.title),
		headline: str(l.headline),
		story: str(l.story),
		items: items.map((i) => ({
			productId: r.product(i.productId, reasons),
			color: str(i.color),
			x: i.x,
			y: i.y,
		})),
		photo: lookPhoto(l.photo, items, map, nhanh, reasons),
		categories: (Array.isArray(l.categoryIds) ? l.categoryIds : []).map((c) =>
			r.category(c, reasons),
		),
		...optional("modelHeight", l.modelHeight as number),
		modelSize: str(l.modelSize),
		...optional("startsAt", l.startsAt as string),
		...optional("endsAt", l.endsAt as string),
	};
}

function exportCarriers(raw: string | null, reasons: string[]) {
	if (raw === null) return { configured: false };
	let f: Json;
	try {
		f = JSON.parse(raw) as Json;
	} catch {
		reasons.push("carrier-settings.json is not JSON");
		return {};
	}
	const carrier = (id: unknown) => {
		const code = typeof id === "number" ? CARRIER_CODES[id] : undefined;
		if (!code) reasons.push(`carrier ${JSON.stringify(id)} unknown`);
		return { nhanhId: id, code };
	};
	const preferredOf = () =>
		f.preferred === null || f.preferred === undefined ? null : carrier(f.preferred);
	// enabled: null = no choice saved (every carrier); the website still ticks `preferred` first.
	if (f.enabled === null)
		return { configured: false, revision: f.revision, preferred: preferredOf() };
	if (!Array.isArray(f.enabled) || f.enabled.length === 0) {
		reasons.push("enabled is not a list of carriers");
		return {};
	}
	const enabled = f.enabled.map(carrier);
	const preferred = preferredOf();
	if (preferred && !f.enabled.includes(f.preferred))
		reasons.push("preferred carrier is not enabled");
	return {
		configured: true,
		revision: f.revision,
		enabled,
		preferred,
		...optional("at", f.at as string),
		...optional("by", f.by as string),
	};
}

function exportGiftSettings(raw: string | null, reasons: string[]) {
	if (raw === null) return { saved: false, ...DEFAULT_GIFT_SETTINGS };
	let s: Json;
	try {
		s = JSON.parse(raw) as Json;
	} catch {
		s = {};
	}
	const int = (k: string, min: number, max: number) =>
		Number.isInteger(s[k]) && (s[k] as number) >= min && (s[k] as number) <= max;
	if (
		typeof s.enabled !== "boolean" ||
		!int("amount", 10000, 1000000) ||
		!int("daysBefore", 0, 30) ||
		!int("validDays", 1, 60) ||
		!int("minLeadDays", 0, 120) ||
		!int("minOrder", 0, 100000000)
	)
		reasons.push("saved settings are not valid (the website uses its defaults)");
	return {
		saved: true,
		enabled: s.enabled,
		amount: s.amount,
		daysBefore: s.daysBefore,
		validDays: s.validDays,
		minLeadDays: s.minLeadDays,
		minOrder: s.minOrder,
	};
}

function exportPause(raw: string | null, reasons: string[]) {
	if (raw === null) return { paused: false };
	let p: Json;
	try {
		p = JSON.parse(raw) as Json;
	} catch {
		reasons.push("checkoutPause is not JSON");
		return {};
	}
	if (typeof p.paused !== "boolean") reasons.push("paused is not true/false");
	return {
		paused: p.paused,
		...optional("reason", p.reason as string),
		...optional("at", iso(p.at as number)),
		...optional("by", p.by as string),
	};
}

/** Pure: the export of one read of the sources. `delivered` = birthday phones with a delivered web order. */
export function buildExport(
	src: Sources,
	map: IdMap & { generatedAt?: string },
	delivered: ReadonlySet<string>,
	now = new Date(),
): ExportResult {
	const r = resolver(map, src.nhanh);
	const unmatched: UnmatchedItem[] = [];
	const images = new Set<string>();
	/** Runs one record; it goes to data.json only when nothing was left unresolved. */
	const take = <T>(
		kind: UnmatchedItem["kind"],
		id: string,
		record: unknown,
		build: (reasons: string[]) => T,
	): T | null => {
		const reasons: string[] = [];
		const out = build(reasons);
		if (!reasons.length) return out;
		unmatched.push({ kind, id, reasons, record });
		return null;
	};

	const campaigns: Json[] = [];
	const exported = new Set<string>();
	const leftOut = new Set<string>();
	for (const c of src.campaigns) {
		const { createdBy: _c, updatedBy: _u, ...record } = c; // staff emails do not leave
		const out = take("campaign", str(c.id), record, (reasons) => exportCampaign(c, r, reasons));
		(out ? exported : leftOut).add(str(c.id).toLowerCase());
		if (out) campaigns.push(out);
	}

	const banners = src.banners
		? {
				revision: src.banners.revision,
				items: src.banners.items.flatMap((b, i) => {
					const out = take("banner", str(b.id), b, (reasons) =>
						exportBanner(b, i, r, { exported, leftOut }, src.bannerImages, reasons),
					);
					if (!out) return [];
					const img = b.image as Json | undefined;
					if (img) for (const k of ["desktop", "mobile"]) if (img[k]) images.add(str(img[k]));
					return [out];
				}),
			}
		: null;
	const looks = src.looks
		? {
				revision: src.looks.revision,
				items: src.looks.items.flatMap((l, i) => {
					const out = take("look", str(l.id), l, (reasons) =>
						exportLook(l, i, r, map, src.nhanh, reasons),
					);
					return out ? [out] : [];
				}),
			}
		: null;

	const feedback = src.feedback.flatMap((f) => {
		const out = take("feedback", f.id, f, (reasons) => {
			if (!UUID.test(f.id)) reasons.push("id is not a uuid");
			// The id is the import's natural key (a second import adds nothing). client_hash is not exported: on the
			// website it is a plain sha256 of the shopper's address, which can be turned back into the address.
			return {
				id: f.id.toLowerCase(),
				topic: f.topic,
				...optional("mood", f.mood),
				body: f.body,
				...optional("name", f.name),
				...optional("contact", f.contact),
				...optional("orderRef", f.order_ref),
				...optional("page", f.page),
				...optional("device", f.device),
				state: f.state,
				...optional("note", f.note),
				createdAt: iso(f.created_at),
				updatedAt: iso(f.updated_at),
			};
		});
		return out ? [out] : [];
	});

	let declinedLeftOut = 0;
	const profiles = src.birthdays.flatMap((b) => {
		// "Không, cảm ơn" at checkout: nothing to import (the CRM keeps birthdays, not refusals); counted.
		if (b.state === "declined") {
			declinedLeftOut++;
			return [];
		}
		const stopTokenSha256 = createHash("sha256").update(b.stop_token).digest("hex");
		const { stop_token: _t, ...record } = b; // the raw token works in old "Hủy nhận tin" links
		const out = take("birthday", b.phone, { ...record, stopTokenSha256 }, (reasons) => {
			if (b.state !== "saved") reasons.push(`state ${JSON.stringify(b.state)} unknown`);
			if (!Number.isInteger(b.day) || !Number.isInteger(b.month))
				reasons.push("no day or month");
			return {
				phone: b.phone,
				name: b.name,
				...optional("email", b.email),
				day: b.day,
				month: b.month,
				consentZalo: b.zalo === 1,
				consentMail: b.mail === 1,
				createdAt: iso(b.created_at),
				...optional("stoppedAt", iso(b.stopped_at)),
				/** Old "Hủy nhận tin" links carry the token; the CRM keeps only its hash. */
				stopTokenSha256,
				/** Had a delivered web order before the switch (gifts need one; the CRM cannot see these orders). */
				legacyDelivered: delivered.has(b.phone),
			};
		});
		return out ? [out] : [];
	});

	const single = (
		kind: UnmatchedItem["kind"],
		raw: string | null,
		build: (raw: string | null, reasons: string[]) => Json,
	) => take(kind, kind, raw, (reasons) => build(raw, reasons)) ?? { leftOut: true };

	return {
		data: {
			version: EXPORT_VERSION,
			exportedAt: now.toISOString(),
			idMapGeneratedAt: map.generatedAt ?? null,
			campaigns,
			banners,
			looks,
			feedback,
			birthdays: { declinedLeftOut, profiles },
			giftSettings: single("giftSettings", src.giftSettings, exportGiftSettings),
			checkoutPause: single("checkoutPause", src.checkoutPause, exportPause),
			carriers: single("carriers", src.carriers, exportCarriers),
		},
		unmatched: { version: EXPORT_VERSION, items: unmatched },
		images: [...images],
	};
}

/** Opens an SQLite file read only, or null when there is no such file. */
function readOnly<T>(file: string, read: (db: Database.Database) => T, missing: T): T {
	if (!existsSync(file)) return missing;
	const db = new Database(file, { readonly: true, fileMustExist: true });
	try {
		return db.transaction(() => read(db))();
	} finally {
		db.close();
	}
}
const hasTable = (db: Database.Database, name: string) =>
	!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

/** Reads every source, read only. `imagesDir` holds banner-images/ (the data folder when not reading a work copy). */
export function readSources(dataDir: string, nhanhDir: string, imagesDir = dataDir): Sources {
	const dir = resolve(dataDir);
	const commerce = readOnly(
		join(dir, "commerce.sqlite"),
		(db) => {
			const list = (table: string) =>
				hasTable(db, table)
					? (db.prepare(`SELECT revision, payload FROM ${table} WHERE id=1`).get() as
							| { revision: number; payload: string }
							| undefined)
					: undefined;
			const banners = list("home_banners");
			const looks = list("home_looks");
			return {
				campaigns: hasTable(db, "discount_campaigns")
					? (
							db.prepare("SELECT payload FROM discount_campaigns ORDER BY id").all() as {
								payload: string;
							}[]
						).map((row) => JSON.parse(row.payload) as Json)
					: [],
				banners: banners
					? { revision: banners.revision, items: JSON.parse(banners.payload) as Json[] }
					: null,
				looks: looks
					? { revision: looks.revision, items: JSON.parse(looks.payload) as Json[] }
					: null,
			};
		},
		{ campaigns: [] as Json[], banners: null, looks: null },
	);
	const feedback = readOnly(
		join(dir, "feedback.sqlite"),
		(db) =>
			hasTable(db, "feedback")
				? (db
						.prepare(
							"SELECT id,topic,mood,body,name,contact,order_ref,page,device,state,note,created_at,updated_at FROM feedback ORDER BY created_at, id",
						)
						.all() as FeedbackRow[])
				: [],
		[] as FeedbackRow[],
	);
	const birthday = readOnly(
		join(dir, "birthday.sqlite"),
		(db) => ({
			rows: hasTable(db, "birthdays")
				? (db
						.prepare(
							"SELECT phone,name,email,day,month,zalo,mail,state,created_at,stop_token,stopped_at FROM birthdays ORDER BY created_at, phone",
						)
						.all() as BirthdayRow[])
				: [],
			// Only the gift settings: kv also holds the Zalo token pair, locks and queues, which never leave.
			settings: hasTable(db, "kv")
				? ((db.prepare("SELECT value FROM kv WHERE key='settings'").get() as
						| { value: string }
						| undefined)?.value ?? null)
				: null,
		}),
		{ rows: [] as BirthdayRow[], settings: null as string | null },
	);
	const checkoutPause = readOnly(
		join(dir, "admin.sqlite"),
		(db) =>
			hasTable(db, "admin_settings")
				? ((db.prepare("SELECT value FROM admin_settings WHERE key='checkoutPause'").get() as
						| { value: string }
						| undefined)?.value ?? null)
				: null,
		null as string | null,
	);
	const carrierFile = join(dir, "carrier-settings.json");
	const carriers = existsSync(carrierFile) ? readFileSync(carrierFile, "utf8") : null;
	const nhanhFile = join(resolve(nhanhDir), "nhanh.sqlite");
	if (!existsSync(nhanhFile))
		throw new Error(`no nhanh.sqlite in ${resolve(nhanhDir)} (photos and categories are read from it)`);
	const nhanh = readOnly(
		nhanhFile,
		(db): NhanhLookup => {
			const images = (payload: string) => {
				const p = JSON.parse(payload) as { images?: unknown };
				return Array.isArray(p.images) ? p.images.filter((x): x is string => typeof x === "string") : [];
			};
			return {
				models: new Map(
					(db.prepare("SELECT id, payload FROM nhanh_models").all() as { id: number; payload: string }[]).map(
						(m) => [m.id, { images: images(m.payload) }],
					),
				),
				variants: new Map(
					(
						db.prepare("SELECT id, model_id, payload FROM nhanh_variants ORDER BY id").all() as {
							id: number;
							model_id: number;
							payload: string;
						}[]
					).map((v) => [v.id, { modelId: v.model_id, images: images(v.payload) }]),
				),
				categories: new Map(
					hasTable(db, "nhanh_categories")
						? (
								db.prepare("SELECT id, name, parent_id FROM nhanh_categories").all() as {
									id: number;
									name: string;
									parent_id: number | null;
								}[]
							).map((c) => [c.id, { name: c.name, parentId: c.parent_id }])
						: [],
				),
			};
		},
		{ models: new Map(), variants: new Map(), categories: new Map() },
	);
	const bannerImages = new Set<string>();
	for (const b of commerce.banners?.items ?? []) {
		const img = b.image as Json | undefined;
		for (const id of [img?.desktop, img?.mobile])
			if (typeof id === "string" && IMAGE_ID.test(id) && existsSync(join(resolve(imagesDir), "banner-images", `${id}.webp`)))
				bannerImages.add(id);
	}
	return {
		...commerce,
		feedback,
		birthdays: birthday.rows,
		giftSettings: birthday.settings,
		checkoutPause,
		carriers,
		nhanh,
		bannerImages,
	};
}

/** Folders the export must stay out of: every folder above `from` holding .git, and every worktree of that repo
 * (`git worktree list`, when git is there: the main checkout and its sibling worktrees share the history). */
function repoFolders(from: string) {
	const out: string[] = [];
	for (let at = from; ; at = dirname(at)) {
		if (existsSync(join(at, ".git"))) out.push(at);
		if (dirname(at) === at) break;
	}
	try {
		const list = execFileSync("git", ["worktree", "list", "--porcelain"], {
			cwd: from,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 10_000,
		});
		for (const line of list.split("\n"))
			if (line.startsWith("worktree ")) out.push(line.slice("worktree ".length));
	} catch {
		/* no git (e.g. the server image): the folders above are enough */
	}
	return out;
}
/** Compared in one Unicode form: git and macOS give "Thời trang" decomposed (NFD), a shell usually composed (NFC). */
const inside = (child: string, parent: string) => {
	const rel = relative(parent.normalize("NFC"), child.normalize("NFC"));
	return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};
/** realpath of p, or of its nearest existing parent plus the rest (/var → /private/var on macOS). */
const real = (p: string): string => {
	try {
		return realpathSync(p);
	} catch {
		const up = dirname(p);
		return up === p ? p : join(real(up), basename(p));
	}
};
/** The SQLite files the export reads. Read from a copy: a reader on the file itself leaves -shm/-wal files beside it. */
const DATA_FILES = ["commerce.sqlite", "feedback.sqlite", "birthday.sqlite", "admin.sqlite", "crm.sqlite"];
/** Copies each SQLite file and its -wal; `afterMain` is a test hook (a write between the two copies). */
export function copySqlite(from: string, to: string, names: string[], afterMain?: (name: string) => void) {
	mkdirSync(to, { recursive: true, mode: 0o700 });
	const stamp = (name: string) =>
		[name, `${name}-wal`]
			.map((f) => {
				try {
					const st = statSync(join(from, f));
					return `${st.size}:${st.mtimeMs}`;
				} catch {
					return "-";
				}
			})
			.join("|");
	for (const name of names) {
		const before = stamp(name);
		for (const file of [name, `${name}-wal`]) {
			if (existsSync(join(from, file))) copyFileSync(join(from, file), join(to, file));
			if (file === name) afterMain?.(name);
		}
		// The file and its -wal are two copies: a write (or checkpoint) between them would give an old or torn copy.
		if (stamp(name) !== before)
			throw new Error(`${name} changed while it was copied: stop the website or export from a copy`);
	}
}

export type ExportOptions = {
	dataDir: string;
	outDir: string;
	mapFile?: string;
	nhanhDir?: string;
	now?: Date;
};
export type ExportSummary = { folder: string; lines: string[] };

/** Reads, builds and writes the export folder. Refuses a folder inside the repository or the data folder. */
export async function exportAdminData(o: ExportOptions): Promise<ExportSummary> {
	const now = o.now ?? new Date();
	const dataDir = resolve(o.dataDir);
	const outParent = resolve(o.outDir);
	if (!existsSync(dataDir) || !statSync(dataDir).isDirectory())
		throw new Error(`no data folder at ${dataDir}`);
	const keepOut = [
		...repoFolders(dirname(fileURLToPath(import.meta.url))),
		dataDir,
		resolve(o.nhanhDir ?? process.env.NHANH_DATA_DIR ?? dataDir),
	];
	if (keepOut.some((dir) => inside(real(outParent), real(dir))))
		throw new Error("--out-dir must be outside the repository and the data folder (the export holds personal data)");
	const mapFile = resolve(o.mapFile ?? join(dataDir, "crm-id-map.json"));
	if (!existsSync(mapFile)) throw new Error(`no crm-id-map.json at ${mapFile} (make it with scripts/crm-id-map.ts)`);
	const { checkMap } = (await import(
		new URL("./apply-crm-id-map.ts", import.meta.url).href
	)) as typeof import("./apply-crm-id-map");
	const { deliveredPhones } = (await import(
		new URL("../src/server/birthday/delivered.ts", import.meta.url).href
	)) as typeof import("../src/server/birthday/delivered");
	const rawMap = JSON.parse(readFileSync(mapFile, "utf8")) as { generatedAt?: unknown };
	const map = {
		...checkMap(rawMap),
		...(typeof rawMap.generatedAt === "string" ? { generatedAt: rawMap.generatedAt } : {}),
	};
	const nhanhDir = resolve(o.nhanhDir ?? process.env.NHANH_DATA_DIR ?? dataDir);
	if (!existsSync(join(nhanhDir, "nhanh.sqlite")))
		throw new Error(`no nhanh.sqlite in ${nhanhDir} (photos and categories are read from it)`);

	const stamp = now.toISOString().replace(/[:.]/g, "-");
	const folder = join(outParent, `admin-export-${stamp}`);
	const umask = process.umask(0o077);
	let made = false;
	try {
		mkdirSync(outParent, { recursive: true, mode: 0o700 });
		mkdirSync(folder, { mode: 0o700 }); // fails when it exists: never mixes two exports
		made = true;
		chmodSync(folder, 0o700);
		// Work copy inside the 0700 folder, removed below: the data folder gets no file and no byte from the export.
		const work = join(folder, ".work");
		let result: ExportResult;
		try {
			copySqlite(dataDir, join(work, "data"), DATA_FILES);
			if (existsSync(join(dataDir, "carrier-settings.json")))
				copyFileSync(join(dataDir, "carrier-settings.json"), join(work, "data", "carrier-settings.json"));
			copySqlite(nhanhDir, join(work, "nhanh"), ["nhanh.sqlite"]);
			const src = readSources(join(work, "data"), join(work, "nhanh"), dataDir);
			// deliveredPhones reads commerce.sqlite's orders table; a data folder without one has no delivered order.
			const hasOrders = readOnly(join(work, "data", "commerce.sqlite"), (db) => hasTable(db, "orders"), false);
			const delivered = hasOrders
				? deliveredPhones(
						src.birthdays.filter((b) => b.state === "saved").map((b) => b.phone),
						join(work, "data"),
						join(work, "nhanh"),
					)
				: new Set<string>();
			result = buildExport(src, map, delivered, now);
		} finally {
			rmSync(work, { recursive: true, force: true });
		}
		const write = (name: string, value: unknown) => {
			const file = join(folder, name);
			writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: "wx" });
			chmodSync(file, 0o600);
		};
		write("data.json", result.data);
		write("unmatched.json", result.unmatched);
		if (result.images.length) {
			mkdirSync(join(folder, "banner-images"), { mode: 0o700 });
			for (const id of result.images) {
				const to = join(folder, "banner-images", `${id}.webp`);
				copyFileSync(join(dataDir, "banner-images", `${id}.webp`), to);
				chmodSync(to, 0o600);
			}
		}
		made = false;
		return { folder, lines: summaryLines(result) };
	} finally {
		process.umask(umask);
		// A failed export leaves no half folder behind.
		if (made) rmSync(folder, { recursive: true, force: true });
	}
}

export function summaryLines(r: ExportResult) {
	const left = (kind: UnmatchedItem["kind"]) =>
		r.unmatched.items.filter((u) => u.kind === kind).length;
	const d = r.data;
	return [
		`Campaigns: ${d.campaigns.length} exported, ${left("campaign")} unmatched`,
		d.banners
			? `Banners: ${d.banners.items.length} exported, ${left("banner")} unmatched, ${r.images.length} pictures`
			: "Banners: never saved (the home keeps its built-in banners)",
		d.looks
			? `Looks: ${d.looks.items.length} exported, ${left("look")} unmatched`
			: "Looks: never saved",
		`Feedback: ${d.feedback.length} exported, ${left("feedback")} unmatched`,
		`Birthdays: ${d.birthdays.profiles.length} exported (${d.birthdays.profiles.filter((p) => p.legacyDelivered).length} with a delivered web order), ${left("birthday")} unmatched, ${d.birthdays.declinedLeftOut} declined left out`,
		`Gift settings: ${left("giftSettings") ? "unmatched" : d.giftSettings.saved ? "saved" : "never saved (defaults)"}`,
		`Web-order pause: ${left("checkoutPause") ? "unmatched" : d.checkoutPause.paused ? "paused" : "open"}`,
		`Web carriers: ${left("carriers") ? "unmatched" : d.carriers.configured ? `${(d.carriers.enabled as unknown[]).length} enabled` : "never set (every carrier)"}`,
	];
}

const FLAGS = new Set(["--data-dir", "--out-dir", "--map", "--nhanh-dir"]);
const USAGE =
	"usage: node scripts/export-admin-data-for-crm.ts --out-dir <folder outside the repo> [--data-dir <dir>] [--map <crm-id-map.json>] [--nhanh-dir <dir>]\n";

export function parseArgs(argv: string[]) {
	const out: Record<string, string> = {};
	for (let i = 0; i < argv.length; i += 2) {
		if (!FLAGS.has(argv[i]) || argv[i + 1] === undefined || argv[i + 1].startsWith("--"))
			return null;
		out[argv[i]] = argv[i + 1];
	}
	return out["--out-dir"] ? out : null;
}

async function main(argv: string[]) {
	const args = parseArgs(argv);
	if (!args) {
		process.stderr.write(USAGE);
		process.exitCode = 2;
		return;
	}
	const { folder, lines } = await exportAdminData({
		dataDir: args["--data-dir"] ?? process.env.FIXTURE_DATA_DIR ?? ".fixture-data",
		outDir: args["--out-dir"],
		mapFile: args["--map"],
		nhanhDir: args["--nhanh-dir"],
	});
	for (const line of lines) process.stdout.write(`${line}\n`);
	process.stdout.write(`Wrote ${folder} (data.json, unmatched.json)\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main(process.argv.slice(2)).catch((e) => {
		process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
		process.exitCode = 1;
	});
