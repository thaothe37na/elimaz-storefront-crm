// The CRM as the website's shop source (COMMERCE_SOURCE=crm, Task 211, M5-28): the catalogue (local copy kept by
// catalog-sync.ts), live availability, addresses. Orders go through crm/orders.ts from the commerce service (Task 212;
// createOrder/findOrder here stay unused). Shipping (Task 214) goes through crm/shipping.ts: the service asks
// `crm.shipping` for fees (the Nhanh-shaped shippingChoices is not used in crm mode); carriers and delivery days come
// from the CRM. Coupons go through the CRM quote (Task 213); discount campaigns are a local copy of webCampaigns
// (Task 463, crm/campaigns.ts) priced by the commerce service; home banners and looks are local copies too (Task 464,
// crm/content.ts); flash sale comes in Task 217.
// Nothing here calls Nhanh.
import type { CommerceSource } from "../commerce/source";
import type { LocationRow } from "../nhanh/store";
import type { PromotionSource } from "../promotions/source";
import { type CrmCampaigns, createCrmCampaigns } from "./campaigns";
import { type CatalogSync, createCatalogSync, STATE } from "./catalog-sync";
import type { CrmClient, CrmSchemas } from "./client";
import { type CrmContent, createCrmContent } from "./content";
import {
	AVAILABLE_UNITS,
	CRM_VARIANT_PREFIX,
	type CrmCatalog,
	crmVariantView,
	LOW_UNITS,
	mapCrmCatalog,
	mapCrmLocations,
} from "./mapping";
import { type CrmIntake, createCrmIntake } from "./intake";
import { type CrmShipping, createCrmShipping } from "./shipping";
import { type CrmStore, closeCrmStores, createCrmStore } from "./store";

export class CrmSourceError extends Error {
	constructor(
		public code: "CRM_UNAVAILABLE" | "CRM_NOT_READY",
		public reason?: string,
	) {
		super(code);
	}
}

export type CrmSourceSettings = {
	dataDir: string;
	/** Only products with a photo are listed (owner 22/10, as with Nhanh); default true. */
	requireImages?: boolean;
	/** Sync timer every 15 s plus a sync on use; false in tests (they call tick() themselves). Default true. */
	background?: boolean;
	now?: () => number;
	notify?: (text: string) => unknown;
};

const AVAILABILITY_TTL_MS = 5_000;
const LOCATIONS_RETRY_MS = 30_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One runtime per data folder: createCommerce runs on every request, the copy, caches and timer must not.
type Runtime = {
	store: CrmStore;
	client: CrmClient;
	sync: CatalogSync;
	campaigns: CrmCampaigns;
	content: CrmContent;
	timer?: NodeJS.Timeout;
	catalog?: {
		revision: string;
		requireImages: boolean;
		value: CrmCatalog;
	};
	locations?: { raw: string; value: ReturnType<typeof mapCrmLocations> };
	availability: Map<string, { at: number; units: number }>;
	locationsTriedAt?: number;
	shipping: CrmShipping;
	intake: CrmIntake;
};
const runtimes = new Map<string, Runtime>();

/** Stops timers, forgets caches and closes the copies (tests). */
export function resetCrmRuntimes() {
	for (const r of runtimes.values()) if (r.timer) clearInterval(r.timer);
	runtimes.clear();
	closeCrmStores();
}

function runtime(settings: CrmSourceSettings, client: CrmClient): Runtime {
	let r = runtimes.get(settings.dataDir);
	if (!r) {
		const store = createCrmStore(settings.dataDir);
		const holder: Runtime = {
			store,
			client,
			// The client is looked up on each call so a settings change (new key) takes effect without a restart.
			sync: createCatalogSync({
				client: {
					get: (...a) => holder.client.get(...a),
					post: (...a) => holder.client.post(...a),
					postBytes: (...a) => holder.client.postBytes(...a),
				},
				store,
				now: settings.now,
				notify: settings.notify,
			}),
			campaigns: createCrmCampaigns({
				client: { get: (...a) => holder.client.get(...a) },
				store,
				now: settings.now,
			}),
			content: createCrmContent({
				client: { get: (...a) => holder.client.get(...a) },
				store,
				now: settings.now,
			}),
			availability: new Map(),
			shipping: createCrmShipping(() => holder.client, settings.now),
			intake: createCrmIntake(() => holder.client, settings.now),
		};
		r = holder;
		runtimes.set(settings.dataDir, r);
	}
	r.client = client;
	if (settings.background !== false && !r.timer) {
		const { sync, campaigns, content } = r;
		r.timer = setInterval(() => {
			void sync.tick();
			void campaigns.tick();
			void content.tick();
		}, 15_000);
		r.timer.unref();
		void sync.tick();
		void campaigns.tick();
		void content.tick();
	}
	return r;
}

const notReady = (what: string) => new CrmSourceError("CRM_NOT_READY", what);
// Flash sale comes from the CRM in Task 217: nothing applies until then (fail-closed). Campaigns: `campaigns` below.
const noPromotions: PromotionSource = {
	flashPrograms: async () => [],
	coupon: async () => undefined,
};

export function createCrmSource(
	settings: CrmSourceSettings,
	client: CrmClient,
): CommerceSource & {
	/** CRM-built article HTML for a listed product id ("" when none). Shown on the product page once its mockup is approved. */
	article(productId: string): string;
	sync: CatalogSync;
	/** Discount campaigns: local copy of webCampaigns (Task 463). */
	campaigns: CrmCampaigns;
	/** Home banners and looks: local copies of webHomeBanners and webHomeLooks (Task 464). */
	content: CrmContent;
	/** For orders (Task 212) and shipping (Task 214): the CRM client and copy of this data folder, address codes,
	 * CRM variant ids, CRM shipping (fees, carriers). */
	crm: {
		client: CrmClient;
		store: CrmStore;
		shipping: CrmShipping;
		/** Web-order pause from the CRM (Task 465), kept 5 s. */
		intake: CrmIntake;
		locationCode(
			cityId: number,
			wardId: number,
		): { provinceCode: string; wardCode: string } | null;
		variantUuid(variantId: string): string | null;
	};
} {
	const rt = runtime(settings, client);
	const { store } = rt;
	const now = settings.now ?? Date.now;
	const requireImages = settings.requireImages !== false;

	function json<T>(key: string, fallback: T): T {
		const raw = store.getState(key);
		if (!raw) return fallback;
		try {
			return JSON.parse(raw) as T;
		} catch {
			return fallback;
		}
	}

	function built(): CrmCatalog {
		// Never empty or fixture data before the first copy: the service answers 503 instead.
		if (!store.getState(STATE.syncedAt))
			throw new CrmSourceError("CRM_UNAVAILABLE", "catalog not synced yet");
		const revision = store.revision();
		const hit = rt.catalog;
		if (hit && hit.revision === revision && hit.requireImages === requireImages)
			return hit.value;
		const value = mapCrmCatalog(
			store.all(),
			{
				taxonomy: json<CrmSchemas["WebTaxonomy"] | null>(STATE.taxonomy, null),
				sold: json<CrmSchemas["WebSoldItem"][]>(STATE.sold, []),
			},
			{ requireImages },
		);
		// Product code only: the article itself may be large and is the CRM's business to fix.
		for (const code of value.refusedArticles)
			console.warn("[crm] article refused", code);
		rt.catalog = { revision, requireImages, value };
		return value;
	}

	function locations() {
		const raw = store.getState(STATE.locations);
		if (!raw) return null;
		if (rt.locations?.raw !== raw) {
			try {
				rt.locations = {
					raw,
					value: mapCrmLocations(JSON.parse(raw) as CrmSchemas["WebLocations"]),
				};
			} catch {
				return null;
			}
		}
		return rt.locations.value;
	}

	const crmVariantId = (variantId: string) => {
		if (!variantId.startsWith(CRM_VARIANT_PREFIX)) return null;
		const id = variantId.slice(CRM_VARIANT_PREFIX.length);
		return UUID.test(id) ? id : null;
	};

	async function liveAvailable(variantIds: string[]) {
		const at = now();
		const result = new Map<string, number>(variantIds.map((id) => [id, 0]));
		const ask: string[] = [];
		for (const id of new Set(variantIds)) {
			const crmId = crmVariantId(id);
			if (!crmId) continue;
			const hit = rt.availability.get(crmId);
			if (hit && at - hit.at < AVAILABILITY_TTL_MS) result.set(id, hit.units);
			else ask.push(crmId);
		}
		for (let i = 0; i < ask.length; i += 100) {
			const chunk = ask.slice(i, i + 100);
			const r = await rt.client.get<CrmSchemas["WebAvailability"]>(
				"/api/v1/web/availability",
				{ variantIds: chunk.join(",") },
			);
			if (!r.ok || !r.data)
				throw new CrmSourceError(
					"CRM_UNAVAILABLE",
					r.ok ? "empty" : r.kind === "final" ? `final:${r.status}` : r.kind,
				);
			const answered = new Map(r.data.items.map((x) => [x.variantId, x]));
			for (const crmId of chunk) {
				const item = answered.get(crmId);
				const units = !item?.available
					? 0
					: item.low
						? LOW_UNITS
						: AVAILABLE_UNITS;
				rt.availability.set(crmId, { at, units });
				result.set(CRM_VARIANT_PREFIX + crmId, units);
			}
		}
		if (rt.availability.size > 50_000) rt.availability.clear();
		return result;
	}

	async function addresses(parentId?: number): Promise<LocationRow[]> {
		let l = locations();
		// Not loaded yet (first start, CRM failing): ask at most every 30 s, not on every request.
		if (
			!l &&
			now() - (rt.locationsTriedAt ?? -Infinity) >= LOCATIONS_RETRY_MS
		) {
			rt.locationsTriedAt = now();
			await rt.sync.refreshLocations().catch(() => undefined);
			l = locations();
		}
		if (!l) throw new CrmSourceError("CRM_UNAVAILABLE", "locations");
		const rows =
			parentId === undefined ? l.provinces : (l.wards.get(parentId) ?? []);
		return structuredClone(rows);
	}

	return {
		catalog: () => {
			const { articles: _a, refusedArticles: _r, ...catalog } = built();
			return catalog;
		},
		article: (productId) => built().articles.get(productId) ?? "",
		liveAvailable,
		sourceVariant(variantId) {
			const crmId = crmVariantId(variantId);
			if (!crmId) return null;
			const p = store.productOfVariant(crmId);
			const v = p?.variants.find((x) => x.id === crmId);
			return p && v ? crmVariantView(p, v) : null;
		},
		addresses,
		validLocation: (cityId, wardId) => !!locations()?.code(cityId, wardId),
		// crm mode: the service asks crm.shipping (CRM options are not Nhanh carrier choices).
		shippingChoices: async () => {
			throw notReady("shipping via crm.shipping");
		},
		carrierCatalog: async () => {
			try {
				return await rt.shipping.carriers();
			} catch {
				throw new CrmSourceError("CRM_UNAVAILABLE", "carriers");
			}
		},
		createOrder: async () => {
			throw notReady("orders");
		},
		findOrder: async () => {
			throw notReady("orders");
		},
		orderProjection: () => null,
		promotions: noPromotions,
		deliveryEstimate: (cityId) => {
			if (cityId === undefined) return undefined;
			const code = locations()?.provinceCode(cityId);
			return code ? rt.shipping.estimate(code) : undefined;
		},
		depotId: 0,
		sourceName: "crm",
		sync: rt.sync,
		campaigns: rt.campaigns,
		content: rt.content,
		crm: {
			get client() {
				return rt.client;
			},
			store,
			shipping: rt.shipping,
			intake: rt.intake,
			locationCode: (cityId, wardId) =>
				locations()?.code(cityId, wardId) ?? null,
			variantUuid: crmVariantId,
		},
	};
}
