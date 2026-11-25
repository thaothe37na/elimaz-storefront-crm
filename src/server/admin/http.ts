import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { ZodError, z } from "zod";
import type { PublicProduct } from "../../features/commerce/contracts";
import {
	BANNER_UPLOAD_MAX,
	BannerImageError,
	bannerImageExists,
	bannerImageUrl,
	storeBannerImage,
} from "../banners/images";
import { bannerSchema, explainBanners, MAX_BANNERS } from "../banners/rules";
import { BannerError, bannerSnapshot, saveBanners } from "../banners/store";
import { giftSettingsSchema } from "../birthday/rules";
import {
	adminBirthdays,
	adminCustomers,
	adminOverview,
	adminTodo,
	birthdays,
	CUSTOMER_STATES,
	type CustomersQuery,
	runGiftsNow,
	type TodoQuery,
} from "../birthday/service";
import {
	type CampaignProduct,
	campaignInputSchema,
	campaignMaxPercent,
	campaignPreview,
	campaignStateSchema,
} from "../campaigns/rules";
import {
	CampaignError,
	campaignAudit,
	campaignSnapshot,
	deleteCampaign,
	saveCampaign,
	setCampaignState,
} from "../campaigns/store";
import {
	explainLooks,
	lookSchema,
	MAX_HOME_LOOKS,
	MAX_LOOK_ITEMS,
	MAX_LOOKS,
} from "../looks/rules";
import {
	CarrierSettingsError,
	crmCarrierSettings,
	readCarrierSettings,
	saveCarrierSettings,
} from "../shipping/carrier-settings";

type CarrierRow = {
	carrierId: number;
	name: string;
	serviceName: string | null;
	account: string | null;
	orders: number;
	preferred?: true;
};

import { FeedbackError, readFeedback } from "../feedback/store";
import { LookError, lookSnapshot, saveLooks } from "../looks/store";
import { readNhanhSettings, readStoredToken } from "../nhanh/config";
import { createNhanhStore } from "../nhanh/store";
import { promoFlags } from "../promotions/source";
import { listCases, staffAction } from "../support/staff";
import { accessConfig, type CertsFetcher, verifyAccessToken } from "./access";
import {
	issueSession,
	passwordLoginEnabled,
	readSession,
	sessionCookie,
	verifyPassword,
} from "./auth";
import {
	AdminQueryError,
	campaignDetailId,
	campaignStatus,
	listQuery,
	paginate,
	searchText,
	strictQuery,
} from "./pagination";
import {
	auditLog,
	checkoutPause,
	loginAllowed,
	recordAudit,
	recordFailedLogin,
	setCheckoutPause,
} from "./store";

// Operator API (Task 11, spec 07/S10): status of the Nhanh connection, orders needing review,
// checkout pause, campaigns and banners. What is on sale comes from Nhanh only (product status). It reads website data only and never writes to Nhanh.
type Config = {
	dataDir: string;
	origin: string;
	mode: "fixture" | "nhanh";
	campaignCatalog?: () => (CampaignProduct & AdminProduct)[];
	categories?: () => { id: string; name: string }[];
	/** Products with today's prices (sale prices included), for the home-banner preview. */
	homeProducts?: () => PublicProduct[];
	/** Carriers the CRM uses, for "Hãng giao hàng trên web" (owner 11/11). */
	carrierCatalog?: () => CarrierRow[] | Promise<CarrierRow[]>;
	/** COMMERCE_SOURCE (Task 214): "crm" → carriers are read from the CRM and saving them here is refused; campaign,
	 * banner and look writes answer 410 moved_to_crm (Tasks 463, 464, QĐ41). */
	commerceSource?: string;
	/** Cloudflare Access signing keys; tests pass their own. */
	accessCerts?: CertsFetcher;
};
type AdminProduct = {
	slug: string;
	name: string;
	code?: string;
	galleryByColor?: Record<string, { url: string; alt: string }[]>;
};
function thumbnail(p: AdminProduct | undefined, origin: string) {
	const url =
		p?.galleryByColor &&
		Object.values(p.galleryByColor)
			.flat()
			.find((i) => /^(https?:\/\/|\/(?!\/))/.test(i.url))?.url;
	return url ? new URL(url, origin).href : null;
}
const headers = {
	"Content-Type": "application/json; charset=utf-8",
	"Cache-Control": "private, no-store",
	"X-Robots-Tag": "noindex, nofollow",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
};
const json = (
	body: unknown,
	status = 200,
	extra: Record<string, string> = {},
) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { ...headers, ...extra },
	});
const fail = (code: string, status: number) =>
	json({ error: { code } }, status);

async function body(request: Request, limit = 4096) {
	if (!request.headers.get("content-type")?.startsWith("application/json"))
		return null;
	const text = await request.text();
	if (text.length > limit) return null;
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return null;
	}
}

// Dry-run orders (NHANH_DRY_RUN_ORDERS): exact order/add bodies kept locally, newest first.
function dryRunOrders(dataDir: string) {
	const dir = join(dataDir, "nhanh-dry-run");
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((f) => /^ELIMAZ-[0-9a-f-]{36}\.json$/.test(f))
		.flatMap((f) => {
			try {
				return [JSON.parse(readFileSync(join(dir, f), "utf8"))];
			} catch {
				return [];
			}
		})
		.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
		.slice(0, 50);
}
// Intents that never reached a confirmed source order: staff check them in Nhanh by appOrderId.
function reviewQueue(dataDir: string) {
	const file = join(dataDir, "commerce.sqlite");
	if (!existsSync(file)) return [];
	const db = new Database(file, { readonly: true, fileMustExist: true });
	try {
		if (
			!db
				.prepare(
					"SELECT 1 FROM sqlite_master WHERE type='table' AND name='intents'",
				)
				.get()
		)
			return [];
		const rows = db
			.prepare(
				"SELECT payload FROM intents WHERE json_extract(payload,'$.result.status')='PROCESSING' OR json_extract(payload,'$.nhanh.failed') IS NOT NULL",
			)
			.all() as { payload: string }[];
		const seen = new Set<string>();
		return rows
			.map((r) => JSON.parse(r.payload))
			.filter((p) => !seen.has(p.sourceOrderRef) && seen.add(p.sourceOrderRef))
			.map((p) => ({
				orderRef: p.sourceOrderRef as string,
				intentRef: p.result.intentRef as string,
				status: p.result.status as string,
				source: p.result.source as string,
				failed: (p.nhanh?.failed as string | undefined) ?? null,
				createdAt: p.nhanh?.createdAt
					? new Date(p.nhanh.createdAt).toISOString()
					: null,
			}))
			.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
	} finally {
		db.close();
	}
}

function integrationStatus(config: Config) {
	if (config.mode === "fixture")
		return {
			mode: "fixture",
			connected: false,
			note: "Dữ liệu thử; chưa nối Nhanh.",
		};
	const s = readNhanhSettings();
	if (!s.ok)
		return { mode: "nhanh", connected: false, missingSettings: s.missing };
	const token = readStoredToken(s.settings.dataDir);
	const store = createNhanhStore(s.settings.dataDir);
	const at = (key: string) => {
		const v = Number(store.getState(key) ?? 0);
		return v ? new Date(v).toISOString() : null;
	};
	const expiresAt = token
		? new Date(token.expiredAt * 1000).toISOString()
		: null;
	const daysLeft = token
		? Math.floor((token.expiredAt * 1000 - Date.now()) / 86400000)
		: null;
	let webhooks = { pending: 0, failed: 0 };
	const inbox = join(s.settings.dataDir, "nhanh.sqlite");
	if (existsSync(inbox)) {
		const db = new Database(inbox, { readonly: true, fileMustExist: true });
		try {
			const has = db
				.prepare("SELECT 1 FROM sqlite_master WHERE name='nhanh_webhook_inbox'")
				.get();
			if (has)
				webhooks = db
					.prepare(
						"SELECT sum(processed_at IS NULL) pending, sum(error IS NOT NULL) failed FROM nhanh_webhook_inbox",
					)
					.get() as { pending: number; failed: number };
		} finally {
			db.close();
		}
	}
	return {
		mode: "nhanh",
		connected:
			!!token &&
			token.businessId === s.settings.businessId &&
			(daysLeft ?? -1) >= 0 &&
			!store.getState("tokenRevoked"),
		businessId: s.settings.businessId,
		depotId: s.settings.depotId,
		token: token ? { expiresAt, daysLeft, warn: (daysLeft ?? 0) < 30 } : null,
		revokedAt: at("tokenRevoked"),
		catalogSyncedAt: at("catalogSyncedAt"),
		inventorySyncedAt: at("inventorySyncedAt"),
		lastSyncError: store.getState("lastSyncError"),
		catalogReview: Number(store.getState("catalogReview") ?? 0),
		webhooks: { pending: webhooks.pending ?? 0, failed: webhooks.failed ?? 0 },
	};
}

export function createAdminHandler(config: Config) {
	return async function handle(
		request: Request,
		path: string[],
	): Promise<Response> {
		try {
			const route = path.join("/");
			if (
				request.method === "POST" &&
				request.headers.get("origin") !== config.origin
			)
				return fail("ORIGIN_NOT_ALLOWED", 403);
			if (route === "login" && request.method === "POST") {
				if (!passwordLoginEnabled()) return fail("PASSWORD_LOGIN_OFF", 404);
				const input = z
					.strictObject({
						email: z.string().max(200),
						password: z.string().min(1).max(200),
					})
					.safeParse(await body(request));
				if (!input.success) return fail("INVALID_INPUT", 400);
				const key = "email:" + input.data.email.trim().toLowerCase();
				// Per address, plus per client so one source cannot try many staff emails. Cloudflare sets the IP;
				// a forged header only weakens this second limit, never the first.
				const client =
					"ip:" +
					(request.headers.get("cf-connecting-ip") ??
						request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
						"unknown");
				if (
					!loginAllowed(config.dataDir, key) ||
					!loginAllowed(config.dataDir, client, Date.now(), 20)
				)
					return fail("RATE_LIMITED", 429);
				if (!verifyPassword(input.data.email, input.data.password)) {
					recordFailedLogin(config.dataDir, key);
					recordFailedLogin(config.dataDir, client);
					return fail("INVALID_CREDENTIALS", 401);
				}
				const email = input.data.email.trim().toLowerCase();
				recordAudit(config.dataDir, email, "login");
				return json({ data: { email } }, 200, {
					"Set-Cookie": sessionCookie(
						issueSession(config.dataDir, email),
						config.origin,
					),
				});
			}
			if (route === "sso" && request.method === "POST") {
				const access = accessConfig();
				if (!access) return fail("SSO_DISABLED", 404);
				const input = z
					.strictObject({ token: z.string().min(1).max(8192) })
					.safeParse(await body(request));
				// SSO_REQUIRED tells the admin there is no password form to fall back to.
				const refused = () =>
					fail(passwordLoginEnabled() ? "SSO_INVALID" : "SSO_REQUIRED", 401);
				if (!input.success) return refused();
				const email = await verifyAccessToken(input.data.token, access, {
					fetcher: config.accessCerts,
				});
				if (!email) return refused();
				recordAudit(config.dataDir, email, "login-cloudflare");
				return json({ data: { email } }, 200, {
					"Set-Cookie": sessionCookie(
						issueSession(config.dataDir, email, Date.now(), "cloudflare"),
						config.origin,
					),
				});
			}
			const staff = readSession(config.dataDir, request.headers.get("cookie"));
			if (!staff) return fail("UNAUTHORIZED", 401);
			if (route === "logout" && request.method === "POST") {
				recordAudit(config.dataDir, staff.email, "logout");
				return json({ data: { ok: true } }, 200, {
					"Set-Cookie": sessionCookie("", config.origin, 0),
				});
			}
			if (route === "me" && request.method === "GET")
				return json({ data: staff });
			if (route === "status" && request.method === "GET")
				return json({
					data: {
						integration: integrationStatus(config),
						checkout: checkoutPause(config.dataDir),
						reviewQueue: reviewQueue(config.dataDir),
					},
				});
			if (route === "checkout-pause" && request.method === "POST") {
				const input = z
					.strictObject({
						paused: z.boolean(),
						reason: z.string().trim().max(300).optional(),
					})
					.refine((x) => !x.paused || !!x.reason)
					.safeParse(await body(request));
				if (!input.success) return fail("INVALID_INPUT", 400);
				setCheckoutPause(
					config.dataDir,
					staff.email,
					input.data.paused,
					input.data.reason,
				);
				return json({ data: checkoutPause(config.dataDir) });
			}
			if (
				route === "campaigns" ||
				route.startsWith("campaigns/") ||
				route === "campaign-targets"
			) {
				// QĐ41 (Task 463): with COMMERCE_SOURCE=crm campaigns are made in the CRM; a save here would never reach a
				// shopper, so every write is refused before its body is read (reads stay as before).
				if (config.commerceSource === "crm" && request.method !== "GET")
					return fail("moved_to_crm", 410);
				if (!promoFlags().campaigns) return fail("FEATURE_DISABLED", 404);
				if (route === "campaigns/detail" && request.method === "GET") {
					const id = campaignDetailId(request);
					const campaign = campaignSnapshot(config.dataDir).campaigns.find(
						(c) => c.id === id,
					);
					return campaign ? json({ data: campaign }) : fail("NOT_FOUND", 404);
				}
				if (route === "campaigns" && request.method === "GET") {
					const query = listQuery(request, "status", [
						"all",
						"draft",
						"paused",
						"scheduled",
						"active",
						"ended",
					]);
					const snapshot = campaignSnapshot(config.dataDir);
					const now = Date.now();
					const items = snapshot.campaigns
						.filter(
							(c) =>
								(query.selected === "all" ||
									campaignStatus(c, now) === query.selected) &&
								(!query.q || searchText(`${c.name} ${c.id}`).includes(query.q)),
						)
						.sort(
							(a, b) =>
								b.updatedAt.localeCompare(a.updatedAt) ||
								a.id.localeCompare(b.id),
						);
					return json({
						data: {
							...paginate(items, query.page, query.pageSize),
							revision: snapshot.revision,
							now: new Date(now).toISOString(),
						},
					});
				}
				if (!config.campaignCatalog) return fail("CATALOG_UNAVAILABLE", 503);
				const catalog = config.campaignCatalog();
				if (route === "campaign-targets" && request.method === "GET") {
					const params = strictQuery(request, ["kind", "q", "cursor"]);
					const kind = params.kind ?? "products";
					const q = (params.q ?? "").trim().toLocaleLowerCase("vi");
					const cursor = params.cursor ?? "0";
					if (
						!["products", "categories"].includes(kind) ||
						q.length > 120 ||
						!/^\d{1,8}$/.test(cursor)
					)
						return fail("INVALID_INPUT", 400);
					const offset = Number(cursor);
					const categoryNames = new Map(
						config.categories?.().map((c) => [c.id, c.name]) ?? [],
					);
					const items =
						kind === "products"
							? catalog.map((p) => ({
									id: p.id,
									name: p.name,
									...(p.code ? { code: p.code } : {}),
									...(thumbnail(p, config.origin)
										? { imageUrl: thumbnail(p, config.origin) }
										: {}),
								}))
							: Array.from(new Set(catalog.map((p) => p.categoryId))).map(
									(id) => ({ id, name: categoryNames.get(id) ?? id }),
								);
					const filtered = items
						.filter((p) =>
							[p.id, p.name, "code" in p ? p.code : ""].some((v) =>
								String(v).toLocaleLowerCase("vi").includes(q),
							),
						)
						.sort((a, b) => a.id.localeCompare(b.id));
					return json({
						data: {
							items: filtered.slice(offset, offset + 30),
							next: offset + 30 < filtered.length ? String(offset + 30) : null,
						},
					});
				}
				if (
					(route === "campaigns/save" || route === "campaigns/preview") &&
					request.method === "POST"
				) {
					const parsed = campaignInputSchema.safeParse(await body(request));
					if (!parsed.success) return fail("INVALID_INPUT", 400);
					const input = parsed.data;
					if (input.percent > campaignMaxPercent())
						return fail("PERCENT_TOO_HIGH", 400);
					const ids = new Set(
						catalog.map((p) =>
							input.scope === "products" ? p.id : p.categoryId,
						),
					);
					if (input.targetIds.some((id) => !ids.has(id)))
						return fail("INVALID_INPUT", 400);
					if (route === "campaigns/preview")
						return json({
							data: campaignPreview(
								input,
								catalog,
								campaignSnapshot(config.dataDir).revision,
							),
						});
					return json({
						data: saveCampaign(config.dataDir, input, staff.email),
					});
				}
				if (route === "campaigns/delete" && request.method === "POST")
					return json({
						data: deleteCampaign(
							config.dataDir,
							await body(request),
							staff.email,
						),
					});
				if (route === "campaigns/state" && request.method === "POST") {
					const parsed = campaignStateSchema.safeParse(await body(request));
					if (!parsed.success) return fail("INVALID_INPUT", 400);
					if (parsed.data.state === "enabled") {
						const current = campaignSnapshot(config.dataDir).campaigns.find(
							(c) => c.id === parsed.data.id,
						);
						if (current && current.revision !== parsed.data.revision)
							return fail("REVISION_CONFLICT", 409);
						if (current && current.percent > campaignMaxPercent())
							return fail("PERCENT_TOO_HIGH", 400);
						if (current) {
							const ids = new Set(
								catalog.map((p) =>
									current.scope === "products" ? p.id : p.categoryId,
								),
							);
							if (current.targetIds.some((id) => !ids.has(id)))
								return fail("INVALID_INPUT", 400);
							// Enabling changes prices at once: staff must have seen what it affects, on today's catalog.
							const seen = campaignPreview(current, catalog, 0);
							if (
								parsed.data.preview?.modelCount !== seen.modelCount ||
								parsed.data.preview?.variantCount !== seen.variantCount
							)
								return fail("PREVIEW_REQUIRED", 409);
						}
					}
					return json({
						data: setCampaignState(config.dataDir, parsed.data, staff.email),
					});
				}
				return fail("NOT_FOUND", 404);
			}
			// "Góp ý khách hàng" (owner 05/11): every admin account may read feedback and set its state or note; each
			// change goes to the operator log.
			if (route === "feedback" && request.method === "GET") {
				const values = strictQuery(request, ["state", "topic"]);
				const state = values.state;
				if (
					(state && !["new", "seen", "answered"].includes(state)) ||
					(values.topic &&
						!["product", "delivery", "website", "service", "other"].includes(
							values.topic,
						))
				)
					return fail("INVALID_INPUT", 400);
				return json({
					data: readFeedback().list({
						state: state as "new" | "seen" | "answered" | undefined,
						topic: values.topic,
					}),
				});
			}
			if (route === "feedback/update" && request.method === "POST") {
				try {
					const updated = readFeedback().update(await body(request));
					recordAudit(config.dataDir, staff.email, "feedback.update", {
						id: updated.id,
						state: updated.state,
					});
					return json({ data: updated });
				} catch (e) {
					if (e instanceof FeedbackError) return fail(e.code, e.status);
					throw e;
				}
			}
			if (route === "support-cases" && request.method === "GET")
				return json({ data: listCases(config.dataDir) });
			if (route === "support-case" && request.method === "POST") {
				const input = await body(request);
				try {
					const updated = staffAction(config.dataDir, input);
					recordAudit(config.dataDir, staff.email, "support.update", {
						ref: updated.ref,
						state: updated.state,
					});
					return json({ data: updated });
				} catch (e) {
					const code = (e as { code?: string }).code ?? "INVALID_INPUT";
					return fail(code, (e as { status?: number }).status ?? 400);
				}
			}
			// QĐ41 (Task 464): with COMMERCE_SOURCE=crm home banners and looks are made in the CRM; a save (or an upload,
			// or a preview of a list that would never be saved) here would never reach a shopper, so every write is refused
			// before its body is read. Reads stay as before.
			if (
				config.commerceSource === "crm" &&
				request.method !== "GET" &&
				(route === "banners" ||
					route.startsWith("banners/") ||
					route === "looks" ||
					route.startsWith("looks/"))
			)
				return fail("moved_to_crm", 410);
			// Home banners (owner 28/10): staff choose what the home banner shows; products and prices come from live
			// data when the page renders, so the preview here runs the same resolver.
			if (route === "banners" && request.method === "GET") {
				const snapshot = bannerSnapshot(config.dataDir);
				const campaigns = promoFlags().campaigns
					? campaignSnapshot(config.dataDir).campaigns
					: [];
				const now = Date.now();
				return json({
					data: {
						revision: snapshot.revision,
						configured: snapshot.banners !== null,
						banners: snapshot.banners ?? [],
						max: MAX_BANNERS,
						// Uploaded banner pictures live on the website: the admin shows them from here.
						imageOrigin: new URL(config.origin).origin,
						uploadMax: BANNER_UPLOAD_MAX,
						campaigns: campaigns.map((c) => ({
							id: c.id,
							name: c.name,
							percent: c.percent,
							scope: c.scope,
							targetIds: c.targetIds,
							startsAt: c.startsAt,
							endsAt: c.endsAt,
							status: campaignStatus(c, now),
						})),
						categories: config.categories?.() ?? [],
						// For the "pin products" picker: every listed product with its photo and category.
						products: (config.homeProducts?.() ?? []).map((p) => ({
							id: p.id,
							name: p.name,
							...(p.code ? { code: p.code } : {}),
							categoryId: p.categoryId,
							sold: p.soldRecently ?? 0,
							...(thumbnail(p, config.origin)
								? { imageUrl: thumbnail(p, config.origin) }
								: {}),
						})),
						now: new Date(now).toISOString(),
					},
				});
			}
			// Image banners (owner 29/10): the designer's picture, sent as raw bytes (JPEG/PNG/WebP, up to 8 MB).
			if (route === "banners/upload" && request.method === "POST") {
				const type = request.headers.get("content-type") ?? "";
				if (
					Number(request.headers.get("content-length") ?? 0) > BANNER_UPLOAD_MAX
				)
					return fail("IMAGE_TOO_LARGE", 413);
				const bytes = Buffer.from(await request.arrayBuffer());
				try {
					const stored = await storeBannerImage(config.dataDir, type, bytes);
					recordAudit(config.dataDir, staff.email, "banners.upload", {
						id: stored.id,
						width: stored.width,
						height: stored.height,
					});
					return json({
						data: {
							...stored,
							src: new URL(stored.url, config.origin).href,
						},
					});
				} catch (e) {
					if (e instanceof BannerImageError) return fail(e.code, e.status);
					throw e;
				}
			}
			if (route === "banners/preview" && request.method === "POST") {
				const input = z
					.strictObject({
						banners: z.array(bannerSchema).max(MAX_BANNERS),
					})
					.safeParse(await body(request, 16384));
				if (!input.success) return fail("INVALID_INPUT", 400);
				const explained = explainBanners(input.data.banners, {
					products: config.homeProducts?.() ?? [],
					categories: config.categories?.() ?? [],
					hasImage: (id) => bannerImageExists(config.dataDir, id),
					imageUrl: (id, small) =>
						new URL(bannerImageUrl(id, small), config.origin).href,
					campaigns: promoFlags().campaigns
						? campaignSnapshot(config.dataDir)
						: { revision: 0, campaigns: [] },
					now: Date.now(),
				});
				return json({
					data: {
						shown: explained.flatMap((e) => e.shown ?? []),
						explained,
					},
				});
			}
			if (route === "banners/save" && request.method === "POST") {
				const saved = saveBanners(
					config.dataDir,
					await body(request, 16384),
					staff.email,
				);
				recordAudit(config.dataDir, staff.email, "banners.save", {
					revision: saved.revision,
					count: saved.banners.length,
				});
				return json({ data: saved });
			}
			// "Hôm nay mặc gì?" (owner 29/10): staff pick the occasion, the pieces in the photo, the photo and its dots;
			// prices, sizes and stock come from the live catalogue, so the preview runs the same resolver as the home.
			if (route === "looks" && request.method === "GET") {
				const snapshot = lookSnapshot(config.dataDir);
				const abs = (url: string) =>
					/^(https?:\/\/|\/(?!\/))/.test(url)
						? new URL(url, config.origin).href
						: null;
				return json({
					data: {
						revision: snapshot.revision,
						configured: snapshot.looks !== null,
						looks: snapshot.looks ?? [],
						max: MAX_LOOKS,
						maxOnHome: MAX_HOME_LOOKS,
						maxItems: MAX_LOOK_ITEMS,
						categories: config.categories?.() ?? [],
						// For the product search and the photo picker: every product on sale, with each colour's photos.
						products: (config.homeProducts?.() ?? []).map((p) => {
							const colors = [...new Set(p.variants.map((v) => v.color))];
							return {
								id: p.id,
								name: p.name,
								...(p.code ? { code: p.code } : {}),
								categoryId: p.categoryId,
								price: Math.min(
									...p.variants.map((v) => v.saleUnitPrice ?? v.unitPrice),
								),
								inStock: p.variants.some((v) => v.available > 0),
								colors: colors.map((c) => ({
									name: c,
									photos: (p.galleryByColor[c] ?? []).flatMap((img) => {
										const src = abs(img.url);
										return src ? [{ url: img.url, src }] : [];
									}),
								})),
							};
						}),
						now: new Date().toISOString(),
					},
				});
			}
			if (route === "looks/preview" && request.method === "POST") {
				const input = z
					.strictObject({ looks: z.array(lookSchema).max(MAX_LOOKS) })
					.safeParse(await body(request));
				if (!input.success) return fail("INVALID_INPUT", 400);
				// Owner 13/11: every look sells by its own link, switched on or not; "on the home" is the switch, which the
				// admin shows itself. So the preview says what the link shows, or why it cannot.
				const explained = explainLooks(
					input.data.looks,
					{
						products: config.homeProducts?.() ?? [],
						categories: config.categories?.() ?? [],
						now: Date.now(),
					},
					{ ignoreEnabled: true },
				);
				// The admin draws its own preview; it needs names, prices and photos, not whole products.
				return json({
					data: {
						explained: explained.map((e) => ({
							id: e.id,
							...(e.hidden ? { hidden: e.hidden } : {}),
							...(e.productId ? { productId: e.productId } : {}),
							...(e.autoTitle ? { autoTitle: e.autoTitle } : {}),
							...(e.shown
								? {
										shown: {
											title: e.shown.title,
											...(e.shown.model ? { model: e.shown.model } : {}),
											more: e.shown.more.length,
										},
									}
								: {}),
						})),
					},
				});
			}
			if (route === "looks/save" && request.method === "POST") {
				const saved = saveLooks(
					config.dataDir,
					await body(request),
					staff.email,
				);
				recordAudit(config.dataDir, staff.email, "looks.save", {
					revision: saved.revision,
					count: saved.looks.length,
				});
				return json({ data: saved });
			}
			// "Hãng giao hàng trên web" (owner 11/11/2026): which carriers checkout offers, and the one ticked first.
			if (route === "carriers" && request.method === "GET") {
				// crm: what the CRM shows on the web, read only (`source: "crm"`); the CRM not answering → 503.
				if (config.commerceSource === "crm") {
					let rows: CarrierRow[];
					try {
						rows = (await config.carrierCatalog?.()) ?? [];
					} catch {
						return fail("CRM_UNAVAILABLE", 503);
					}
					return json({
						data: { ...crmCarrierSettings(rows), carriers: rows },
					});
				}
				const settings = readCarrierSettings(config.dataDir);
				const rows = (await config.carrierCatalog?.()) ?? [];
				// A carrier turned on that the CRM no longer uses still shows, so staff can turn it off.
				const extra = (settings.enabled ?? [])
					.filter((id) => !rows.some((r) => r.carrierId === id))
					.map((carrierId) => ({
						carrierId,
						name: `Hãng ${carrierId}`,
						serviceName: null,
						account: null,
						orders: 0,
						unused: true,
					}));
				return json({ data: { ...settings, carriers: [...rows, ...extra] } });
			}
			if (route === "carriers/save" && request.method === "POST") {
				// crm: set in the CRM; refused before the body is read (nothing written either way).
				if (config.commerceSource === "crm") return fail("managed_in_crm", 409);
				try {
					const saved = saveCarrierSettings(
						config.dataDir,
						await body(request),
						staff.email,
						undefined,
						config.commerceSource,
					);
					recordAudit(config.dataDir, staff.email, "carriers.save", {
						revision: saved.revision,
						enabled: saved.enabled,
						preferred: saved.preferred,
					});
					return json({ data: saved });
				} catch (e) {
					if (e instanceof CarrierSettingsError) return fail(e.code, e.status);
					if (e instanceof ZodError) return fail("INVALID_INPUT", 400);
					throw e;
				}
			}
			// "Sinh nhật khách" (owner 01/11/2026): gift settings, who gets a code when, and the gifts to send by hand.
			if (route === "birthdays" && request.method === "GET") {
				const values = strictQuery(request, ["view"]);
				// Without a view: the head of the tabbed screen (02/11). With one: the earlier screen, kept until every
				// admin build in use asks for the tabs.
				if (!values.view) return json({ data: adminOverview(config.dataDir) });
				const view = values.view;
				if (!["week", "month", "manual"].includes(view))
					return fail("INVALID_INPUT", 400);
				return json({
					data: adminBirthdays(
						view as "week" | "month" | "manual",
						config.dataDir,
					),
				});
			}
			if (route === "birthdays/settings" && request.method === "POST") {
				const parsed = giftSettingsSchema.safeParse(await body(request));
				if (!parsed.success) return fail("INVALID_INPUT", 400);
				birthdays(config.dataDir).saveSettings(parsed.data);
				recordAudit(
					config.dataDir,
					staff.email,
					"birthdays.settings",
					parsed.data,
				);
				return json({ data: parsed.data });
			}
			if (route === "birthdays/run" && request.method === "POST") {
				const run = await runGiftsNow(config.dataDir);
				recordAudit(config.dataDir, staff.email, "birthdays.run", {
					due: run.due,
					given: run.given,
					failed: run.failed.length,
				});
				return json({ data: run });
			}
			if (route === "birthdays/todo" && request.method === "GET") {
				const values = strictQuery(request, ["q", "sort", "page", "pageSize"]);
				const page = Number(values.page ?? "1"),
					pageSize = Number(values.pageSize ?? "20"),
					sort = values.sort ?? "birthday";
				if (
					(values.q ?? "").length > 80 ||
					!["birthday", "expiry", "newest"].includes(sort) ||
					!Number.isSafeInteger(page) ||
					page < 1 ||
					![20, 50].includes(pageSize)
				)
					return fail("INVALID_INPUT", 400);
				return json({
					data: adminTodo(
						{
							q: values.q ?? "",
							sort: sort as TodoQuery["sort"],
							page,
							pageSize,
						},
						config.dataDir,
					),
				});
			}
			if (route === "birthdays/customers" && request.method === "GET") {
				const values = strictQuery(request, [
					"q",
					"state",
					"month",
					"page",
					"pageSize",
					"export",
				]);
				const page = Number(values.page ?? "1"),
					pageSize = Number(values.pageSize ?? "50"),
					month = Number(values.month ?? "0"),
					state = values.state ?? "all";
				if (
					(values.q ?? "").length > 80 ||
					!(
						state === "all" ||
						(CUSTOMER_STATES as readonly string[]).includes(state)
					) ||
					!Number.isInteger(month) ||
					month < 0 ||
					month > 12 ||
					!Number.isSafeInteger(page) ||
					page < 1 ||
					![20, 50, 100].includes(pageSize) ||
					(values.export !== undefined && values.export !== "1")
				)
					return fail("INVALID_INPUT", 400);
				const all = values.export === "1";
				const data = adminCustomers(
					{
						q: values.q ?? "",
						state: state as CustomersQuery["state"],
						month,
						page,
						pageSize,
						all,
					},
					config.dataDir,
				);
				// The download carries full phone numbers, so it is logged like any other staff action.
				if (all)
					recordAudit(config.dataDir, staff.email, "birthdays.export", {
						rows: data.total,
						state,
						month,
					});
				return json({ data });
			}
			if (route === "birthdays/manual" && request.method === "POST") {
				const code = z.string().regex(/^[A-Z0-9]{4,20}$/);
				const parsed = z
					.union([
						z.strictObject({ code }),
						z.strictObject({ codes: z.array(code).min(1).max(100) }),
					])
					.safeParse(await body(request));
				if (!parsed.success) return fail("INVALID_INPUT", 400);
				const codes =
					"codes" in parsed.data
						? [...new Set(parsed.data.codes)]
						: [parsed.data.code];
				const marked = birthdays(config.dataDir).markManualMany(
					codes,
					Date.now(),
				);
				if (
					!marked &&
					"code" in parsed.data &&
					!birthdays(config.dataDir).giftByCode(parsed.data.code)
				)
					return fail("NOT_FOUND", 404);
				recordAudit(config.dataDir, staff.email, "birthdays.manual", {
					codes,
					marked,
				});
				return json({ data: { ok: true, marked } });
			}
			if (route === "dry-run-orders" && request.method === "GET")
				return json({ data: dryRunOrders(config.dataDir) });
			// Operator log as a paged table (owner 28/10): newest first, filter by action and text.
			if (route === "audit-list" && request.method === "GET") {
				const values = strictQuery(request, [
					"q",
					"action",
					"page",
					"pageSize",
				]);
				const action = values.action ?? "all";
				const page = Number(values.page ?? "1"),
					pageSize = Number(values.pageSize ?? "20");
				if (
					(values.q ?? "").length > 120 ||
					!/^(all|[a-z]+(\.[a-z]+)*)$/.test(action) ||
					!Number.isSafeInteger(page) ||
					page < 1 ||
					![10, 20, 50].includes(pageSize)
				)
					return fail("INVALID_INPUT", 400);
				const q = searchText((values.q ?? "").trim());
				const rows = [
					...auditLog(config.dataDir, 5000),
					...(promoFlags().campaigns
						? campaignAudit(config.dataDir, 5000)
						: []),
				].sort((a, b) => String(b.at).localeCompare(String(a.at)));
				const filtered = rows.filter(
					(r) =>
						(action === "all" || r.action === action) &&
						(!q ||
							searchText(
								`${r.actor} ${r.action} ${JSON.stringify(r.detail)}`,
							).includes(q)),
				);
				return json({
					data: {
						...paginate(filtered, page, pageSize),
						actions: [...new Set(rows.map((r) => r.action))].sort(),
					},
				});
			}
			if (route === "audit" && request.method === "GET")
				return json({
					data: [
						...auditLog(config.dataDir),
						...(promoFlags().campaigns ? campaignAudit(config.dataDir) : []),
					]
						.sort((a, b) => String(b.at).localeCompare(String(a.at)))
						.slice(0, 100),
				});
			return fail("NOT_FOUND", 404);
		} catch (error) {
			if (error instanceof AdminQueryError) return fail("INVALID_INPUT", 400);
			if (error instanceof CampaignError) return fail(error.code, error.status);
			if (error instanceof BannerError) return fail(error.code, error.status);
			if (error instanceof LookError) return fail(error.code, error.status);
			return fail("INTERNAL_ERROR", 500);
		}
	};
}
