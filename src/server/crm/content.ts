// Home banners and looks from the CRM (Task 464, M5-52; CRM Tasks 453, 454, 488). COMMERCE_SOURCE=crm only.
// - Three local copies in crm.sqlite (crm_state), each refreshed every 60 s with its ETag (304 keeps the copy):
//   webHomeBanners (banners showing now), webHomeLooks home=true (looks on the home, ≤ 6, plus the home looks the CRM
//   hides for a reason staff must hear about) and home=false (every look that opens by its link, /bo-phoi). The CRM
//   not answering → the copies keep serving; nothing before the first answer (the home keeps its built-in blocks).
// - Each item is turned into the website's own Banner / Look so the one resolver (banners/rules.ts explainBanners,
//   looks/rules.ts explainLooks) builds the same blocks from the live catalogue as before: prices, sizes and stock are
//   never taken from these lists. CRM ids get the catalogue's prefixes (crm-model-, crm-cat-); campaign ids stay the
//   CRM uuid (crm/campaigns.ts). Banner pictures are the CRM's public file URLs (https only); the resolver asks for
//   them by an id made here (bannerImageUrl). A look photo is the widest https rendition, the same URL the product
//   gallery holds for that file (mapping.ts bestPhotoUrl), so explainLooks finds it among the pieces' photos.
// - What the website cannot use safely (bad id, rule broken, picture not https) is left out and its id logged.
// Nothing here throws to the background caller; reads never call the CRM except lookByKey on a copy miss.
import { createHash } from "node:crypto";
import { lookKey } from "../../features/looks/look-link";
import { type Banner, bannerSchema } from "../banners/rules";
import {
	type Look,
	type LookExplained,
	type LookHidden,
	explainLooks,
	lookSchema,
} from "../looks/rules";
import type { CrmClient, CrmSchemas } from "./client";
import { bestPhotoUrl, CRM_CATEGORY_PREFIX, CRM_MODEL_PREFIX } from "./mapping";
import type { CrmStore } from "./store";

type WebBanner = CrmSchemas["WebHomeBanner"];
type WebLook = CrmSchemas["WebLook"];
type WebLookHidden = CrmSchemas["WebLookHidden"];

export const CONTENT_EVERY_MS = 60_000;
/** After a failed refresh, wait this long before asking that list again (reads call tick() on every request). */
export const CONTENT_RETRY_MS = 15_000;
export const LOOK_PAGE_TTL_MS = 30_000;
/** lookSchema title limit (looks/rules.ts). */
const MAX_TITLE = 60;
const PAGE_CACHE_MAX = 200;

const LISTS = {
	banners: { path: "/api/v1/web/content/banners", query: undefined },
	homeLooks: { path: "/api/v1/web/content/looks", query: { home: "true" } },
	linkLooks: { path: "/api/v1/web/content/looks", query: { home: "false" } },
} as const;
type ListName = keyof typeof LISTS;

/** crm_state keys of one list. */
export const contentState = (name: ListName) => ({
	list: `content:${name}`,
	etag: `content:${name}:etag`,
	ranAt: `ran:content:${name}`,
	failedAt: `failed:content:${name}`,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK_KEY = /^[0-9a-f]{8}$/;
const uuid = (id: unknown) =>
	typeof id === "string" && UUID.test(id) ? id.toLowerCase() : null;
const httpsUrl = (url: unknown) => {
	if (typeof url !== "string") return false;
	try {
		return new URL(url).protocol === "https:";
	} catch {
		return false;
	}
};
const iso = (t: unknown) =>
	typeof t === "string" && Number.isFinite(Date.parse(t))
		? new Date(Date.parse(t)).toISOString()
		: undefined;

export class CrmContentError extends Error {
	constructor(public reason: string) {
		super(reason);
	}
}

/** A banner picture as the resolver asks for it: full width and the half-width copy. */
type Picture = { full: string; small: string };
/** Id the resolver uses for one picture of a banner (32 hex, like an uploaded picture's id). */
const pictureId = (bannerId: string, which: "desktop" | "mobile") =>
	createHash("sha256")
		.update(`${bannerId}:${which}`)
		.digest("hex")
		.slice(0, 32);

/**
 * One CRM banner as the website's banner (switched on: the CRM sends only what shows now; times are kept so a banner
 * still ends on time while the CRM is down), with its pictures by id; null when the website cannot use it safely.
 */
export function toWebsiteBanner(
	b: WebBanner,
): { banner: Banner; pictures: Map<string, Picture> } | null {
	const id = uuid(b?.id);
	if (!id) return null;
	const pictures = new Map<string, Picture>();
	let image: Banner["image"];
	let alt = "";
	if (b.picture) {
		const { desktop, desktopSmall, mobile } = b.picture;
		if (![desktop, desktopSmall, mobile].every(httpsUrl)) return null;
		const d = pictureId(id, "desktop");
		const m = pictureId(id, "mobile");
		pictures.set(d, { full: desktop, small: desktopSmall });
		pictures.set(m, { full: mobile, small: mobile });
		image = { desktop: d, mobile: m };
		alt = b.picture.alt;
	}
	const ids = (list: unknown, prefix: string) =>
		Array.isArray(list)
			? list.map((x) => (uuid(x) ? prefix + uuid(x) : ""))
			: [];
	const linkId = b.link?.id ? uuid(b.link.id) : undefined;
	const link =
		b.link &&
		({
			kind: b.link.kind,
			...(linkId
				? {
						id:
							b.link.kind === "category"
								? CRM_CATEGORY_PREFIX + linkId
								: b.link.kind === "product"
									? CRM_MODEL_PREFIX + linkId
									: linkId,
					}
				: {}),
		} as Banner["link"]);
	const parsed = bannerSchema.safeParse({
		id,
		enabled: true,
		kind: b.kind,
		...(b.campaignId ? { campaignId: uuid(b.campaignId) ?? "bad" } : {}),
		...(b.categoryId
			? { categoryId: CRM_CATEGORY_PREFIX + (uuid(b.categoryId) ?? "bad") }
			: {}),
		kicker: b.kicker ?? "",
		title: b.title ?? "",
		cta: b.cta ?? "",
		...(iso(b.startsAt) ? { startsAt: iso(b.startsAt) } : {}),
		...(iso(b.endsAt) ? { endsAt: iso(b.endsAt) } : {}),
		theme: b.theme,
		productIds: ids(b.productIds, CRM_MODEL_PREFIX),
		...(image ? { image } : {}),
		alt,
		...(link ? { link } : {}),
	});
	// A bad id became "" above, which the schema refuses (min length 1).
	if (!parsed.success) return null;
	return { banner: parsed.data, pictures };
}

/** A look from the CRM: the website's look plus the CRM's ready model line ("Mẫu 1m62 · size S"). */
/** hidden: the CRM's reason a saved look does not show right now (webLook, Task 678); absent = it shows. */
export type CrmLook = Look & { model?: string; hidden?: LookHidden };

/** One CRM look as the website's look (`enabled` = on the home), or null when the website cannot use it safely. */
export function toWebsiteLook(l: WebLook, enabled: boolean): CrmLook | null {
	const id = uuid(l?.id);
	if (!id || !Array.isArray(l.items) || !Array.isArray(l.categoryIds))
		return null;
	const items = l.items.map((i) => ({
		productId: uuid(i?.productId) ? CRM_MODEL_PREFIX + uuid(i.productId) : "",
		color: typeof i?.color === "string" ? i.color : "",
		x: i?.x,
		y: i?.y,
	}));
	if (items.some((i) => !i.productId)) return null;
	const categoryIds = l.categoryIds.map((c) =>
		uuid(c) ? CRM_CATEGORY_PREFIX + uuid(c) : "",
	);
	if (categoryIds.some((c) => !c)) return null;
	const variants = (
		Array.isArray(l.photo?.variants) ? l.photo.variants : []
	).filter((v) => !!v && typeof v === "object");
	const parsed = lookSchema.safeParse({
		id,
		enabled,
		name: l.name,
		// The CRM sends the pieces' names, without a length limit, when staff left the title blank: a title longer than a
		// staff one can be is that automatic one, so the website builds it again (autoTitle) instead of refusing the look.
		title:
			typeof l.title === "string" && l.title.trim().length <= MAX_TITLE
				? l.title
				: "",
		headline: l.headline ?? "",
		story: l.story ?? "",
		items,
		// No https rendition: a marker no product photo has, so the look hides as photo-missing (and staff hear of it).
		photo:
			bestPhotoUrl(variants) ??
			`crm-file:${uuid(l.photo?.fileId) ?? "missing"}`,
		categoryIds,
		modelSize: "",
		...(iso(l.startsAt) ? { startsAt: iso(l.startsAt) } : {}),
		...(iso(l.endsAt) ? { endsAt: iso(l.endsAt) } : {}),
	});
	if (!parsed.success) return null;
	const model = typeof l.model === "string" ? l.model.trim() : "";
	return { ...parsed.data, ...(model ? { model } : {}) };
}

/** explainLooks for CRM looks: the shown block carries the CRM's model line (the CRM keeps height and size). */
export function explainCrmLooks(
	looks: CrmLook[],
	ctx: Parameters<typeof explainLooks>[1],
	opts?: Parameters<typeof explainLooks>[2],
): LookExplained[] {
	return explainLooks(looks, ctx, opts).map((e, i) => {
		// A look the CRM says is hidden (out of its dates, a piece gone or sold out, its photo gone) opens by its link
		// with "tạm hết", as with the website's own looks, whatever the website's copy of the catalogue says.
		const crmHidden = looks[i].hidden;
		if (crmHidden) return { id: e.id, hidden: crmHidden };
		if (!e.shown) return e;
		const { model: _drop, ...shown } = e.shown;
		const model = looks[i].model;
		return { ...e, shown: model ? { ...shown, model } : shown };
	});
}

/**
 * A look the CRM hides, as the website keeps it: its id, name and reason only. The CRM still sends the pieces, photo
 * and story (a look not open yet may hold products not launched); the page shows the name and "tạm hết", so nothing
 * else is kept for it to print, in the page, its metadata or its share card.
 */
export function hiddenLook(look: CrmLook, hidden: LookHidden): CrmLook {
	return {
		id: look.id,
		enabled: look.enabled,
		name: look.name,
		title: "",
		headline: "",
		story: "",
		items: [],
		photo: "",
		categoryIds: [],
		modelSize: "",
		hidden,
	};
}

/** The reasons webLook may give for a saved look that does not show (contract LookHidden). */
const LOOK_HIDDEN: ReadonlySet<string> = new Set<LookHidden>([
	"disabled",
	"scheduled",
	"expired",
	"product-missing",
	"sold-out",
	"photo-missing",
]);
const WATCHED: ReadonlySet<string> = new Set<LookHidden>([
	"product-missing",
	"sold-out",
	"photo-missing",
]);
/** A home look the CRM hides, as the website's explanation (for the Telegram watch); null when not one to report. */
export function hiddenAsExplained(
	h: WebLookHidden,
): (LookExplained & { name: string; productName?: string }) | null {
	const id = uuid(h?.id);
	if (!id || !WATCHED.has(h.reason)) return null;
	const product = uuid(h.productId);
	return {
		id,
		name: typeof h.name === "string" ? h.name : id,
		hidden: h.reason as LookHidden,
		...(product ? { productId: CRM_MODEL_PREFIX + product } : {}),
		...(typeof h.productName === "string" && h.productName
			? { productName: h.productName }
			: {}),
	};
}

export type CrmBanners = {
	banners: Banner[];
	/** Public URL of a banner picture by the id in `banners` (full width or the phone/small copy). */
	imageUrl(id: string, small: boolean): string;
	hasImage(id: string): boolean;
};
export type CrmHomeLooks = {
	looks: CrmLook[];
	hidden: NonNullable<ReturnType<typeof hiddenAsExplained>>[];
};

export function createCrmContent(o: {
	client: Pick<CrmClient, "get">;
	store: CrmStore;
	now?: () => number;
}) {
	const { client, store } = o;
	const now = o.now ?? Date.now;
	const running = new Map<ListName, Promise<void>>();
	const built = new Map<ListName, { raw: string; value: unknown }>();
	const pages = new Map<string, { at: number; look: CrmLook | null }>();

	async function load(name: ListName) {
		const keys = contentState(name);
		const { path, query } = LISTS[name];
		const r = await client.get<{ items?: unknown[]; hidden?: unknown[] }>(
			path,
			query ? { ...query } : undefined,
			store.getState(keys.list)
				? (store.getState(keys.etag) ?? undefined)
				: undefined,
		);
		if (!r.ok)
			throw new CrmContentError(
				r.kind === "final" ? `final:${r.status}:${r.error}` : r.kind,
			);
		if (!r.notModified) {
			if (
				!r.data ||
				!Array.isArray(r.data.items) ||
				(name !== "banners" && !Array.isArray(r.data.hidden))
			)
				throw new CrmContentError("empty");
			const raw = JSON.stringify(
				name === "banners"
					? { items: r.data.items }
					: { items: r.data.items, hidden: r.data.hidden },
			);
			if (raw !== store.getState(keys.list)) {
				store.setState(keys.list, raw);
				if (name === "linkLooks") pages.clear();
			}
			if (r.etag) store.setState(keys.etag, r.etag);
		}
		store.setState(keys.ranAt, String(now()));
	}

	/** Ask the CRM for one list now (one at a time per list); failures are logged, the copy stays. */
	function refresh(name: ListName): Promise<void> {
		let p = running.get(name);
		if (!p) {
			p = load(name)
				.catch((e) => {
					store.setState(contentState(name).failedAt, String(now()));
					console.error(
						`[crm] content ${name}`,
						e instanceof CrmContentError ? e.reason : "error",
					);
				})
				.finally(() => running.delete(name));
			running.set(name, p);
		}
		return p;
	}

	/** Refresh every list whose last good or unchanged answer is 60 s old and last failure 15 s old. */
	function tick(): Promise<void> {
		const due = (Object.keys(LISTS) as ListName[]).filter((name) => {
			const keys = contentState(name);
			const ran = Number(store.getState(keys.ranAt) ?? 0) || 0;
			const failed = Number(store.getState(keys.failedAt) ?? 0) || 0;
			return (
				now() - ran >= CONTENT_EVERY_MS && now() - failed >= CONTENT_RETRY_MS
			);
		});
		return Promise.all(due.map(refresh)).then(() => undefined);
	}

	/** The parsed copy of one list, rebuilt only when it changed; null before the first answer. */
	function copy<T>(name: ListName, build: (stored: never) => T): T | null {
		const raw = store.getState(contentState(name).list);
		if (!raw) return null;
		const hit = built.get(name);
		if (hit && hit.raw === raw) return hit.value as T;
		let parsed: { items?: unknown; hidden?: unknown };
		try {
			parsed = JSON.parse(raw);
		} catch {
			return null;
		}
		const value = build(parsed as never);
		built.set(name, { raw, value });
		return value;
	}

	const skipped = (what: string, id: unknown) =>
		console.error(`[crm] ${what} skipped`, String(id).slice(0, 36));

	function convertLooks(items: unknown, enabled: (l: WebLook) => boolean) {
		return (Array.isArray(items) ? (items as WebLook[]) : []).flatMap((l) => {
			const look = toWebsiteLook(l, enabled(l));
			if (!look) skipped("look", l?.id);
			return look ? [look] : [];
		});
	}

	/** Banners showing now, in the CRM's order; null before the first answer. */
	function banners(): CrmBanners | null {
		return copy("banners", (stored: { items?: WebBanner[] }) => {
			const pictures = new Map<string, Picture>();
			const list = (Array.isArray(stored.items) ? stored.items : []).flatMap(
				(b) => {
					const w = toWebsiteBanner(b);
					if (!w) {
						skipped("banner", b?.id);
						return [];
					}
					for (const [k, v] of w.pictures) pictures.set(k, v);
					return [w.banner];
				},
			);
			return {
				banners: list,
				imageUrl: (id: string, small: boolean) => {
					const p = pictures.get(id);
					return p ? (small ? p.small : p.full) : "";
				},
				hasImage: (id: string) => pictures.has(id),
			};
		});
	}

	/** Looks on the home (switched on, in the CRM's order) and the home looks the CRM hides for a reason to report. */
	function homeLooks(): CrmHomeLooks | null {
		return copy(
			"homeLooks",
			(stored: { items?: WebLook[]; hidden?: WebLookHidden[] }) => ({
				looks: convertLooks(stored.items, () => true),
				hidden: (Array.isArray(stored.hidden) ? stored.hidden : []).flatMap(
					(h) => hiddenAsExplained(h) ?? [],
				),
			}),
		);
	}

	/** Every look that opens by its link (`enabled` = on the home); null before the first answer. */
	function linkLooks(): CrmLook[] | null {
		return copy("linkLooks", (stored: { items?: WebLook[] }) =>
			convertLooks(stored.items, (l) => l.onHome === true),
		);
	}

	/**
	 * The looks whose link key is `key` (/bo-phoi/<name>-<key>): the copy, else the CRM's webLook (kept 30 s; 404 →
	 * none). Not in the copy and the CRM not answering → CrmContentError.
	 */
	async function lookByKey(key: string): Promise<CrmLook[]> {
		const k = key.toLowerCase();
		if (!LINK_KEY.test(k)) return [];
		const same = (linkLooks() ?? []).filter((l) => lookKey(l.id) === k);
		if (same.length) return same;
		const hit = pages.get(k);
		if (hit && now() - hit.at < LOOK_PAGE_TTL_MS)
			return hit.look ? [hit.look] : [];
		const r = await client.get<WebLook>(
			`/api/v1/web/content/looks/${encodeURIComponent(k)}`,
		);
		let look: CrmLook | null;
		if (r.ok && r.data) {
			look = toWebsiteLook(r.data, r.data.onHome === true);
			if (look && lookKey(look.id) !== k) look = null;
			// Task 678: a saved look the CRM hides comes with its reason (only webLook carries it).
			const hidden = (r.data as { hidden?: unknown }).hidden;
			if (look && typeof hidden === "string" && LOOK_HIDDEN.has(hidden))
				look = hiddenLook(look, hidden as LookHidden);
		} else if (!r.ok && r.kind === "final" && r.status === 404) look = null;
		else throw new CrmContentError(r.ok ? "empty" : `look page ${r.kind}`);
		// Full: drop the oldest answer only, so a scan of random keys does not wipe the others.
		if (pages.size >= PAGE_CACHE_MAX)
			pages.delete(pages.keys().next().value as string);
		pages.set(k, { at: now(), look });
		return look ? [look] : [];
	}

	/** One look by id: the link copy, else a page read in the last 30 s. */
	function lookById(id: string): CrmLook | undefined {
		const found = linkLooks()?.find((l) => l.id === id);
		if (found) return found;
		for (const { at, look } of pages.values())
			if (look?.id === id && now() - at < LOOK_PAGE_TTL_MS) return look;
		return undefined;
	}

	return { refresh, tick, banners, homeLooks, linkLooks, lookByKey, lookById };
}
export type CrmContent = ReturnType<typeof createCrmContent>;
