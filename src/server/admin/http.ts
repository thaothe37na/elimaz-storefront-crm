import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { listContactRequests, markContactHandled } from "../contact/service";
import { readNhanhSettings, readStoredToken } from "../nhanh/config";
import { createNhanhStore } from "../nhanh/store";
import { listCases, staffAction } from "../support/staff";
import {
	issueSession,
	readSession,
	sessionCookie,
	verifyPassword,
} from "./auth";
import {
	auditLog,
	checkoutPause,
	hiddenProducts,
	loginAllowed,
	recordAudit,
	recordFailedLogin,
	setCheckoutPause,
	setHidden,
} from "./store";

// Operator API (Task 11, spec 07/S10): status of the Nhanh connection, orders needing review,
// checkout pause and web publication. It reads website data only and never writes to Nhanh.
type Config = {
	dataDir: string;
	origin: string;
	mode: "fixture" | "nhanh";
	products: () => { slug: string; name: string; code?: string }[];
};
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

async function body(request: Request) {
	if (!request.headers.get("content-type")?.startsWith("application/json"))
		return null;
	const text = await request.text();
	if (text.length > 4096) return null;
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
			if (route === "products" && request.method === "GET") {
				const hidden = new Map(
					hiddenProducts(config.dataDir).map((h) => [h.slug, h]),
				);
				const listed = config.products().map((p) => ({
					slug: p.slug,
					name: p.name,
					code: p.code ?? null,
					hidden: false,
				}));
				const listedSlugs = new Set(listed.map((p) => p.slug));
				return json({
					data: [
						...[...hidden.values()]
							.filter((h) => !listedSlugs.has(h.slug))
							.map((h) => ({
								slug: h.slug,
								name: null,
								code: null,
								hidden: true,
								reason: h.reason,
								at: new Date(h.at).toISOString(),
								by: h.by,
							})),
						...listed,
					],
				});
			}
			if (route === "product-visibility" && request.method === "POST") {
				const input = z
					.strictObject({
						slug: z.string().regex(/^[a-z0-9-]{1,120}$/),
						hidden: z.boolean(),
						reason: z.string().trim().max(300).optional(),
					})
					.refine((x) => !x.hidden || !!x.reason)
					.safeParse(await body(request));
				if (!input.success) return fail("INVALID_INPUT", 400);
				setHidden(
					config.dataDir,
					staff.email,
					input.data.slug,
					input.data.hidden,
					input.data.reason,
				);
				return json({
					data: { slug: input.data.slug, hidden: input.data.hidden },
				});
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
			if (route === "contact-requests" && request.method === "GET")
				return json({ data: listContactRequests(config.dataDir) });
			if (route === "contact-handled" && request.method === "POST") {
				const input = z
					.strictObject({ ref: z.string().regex(/^LH-[0-9A-F]{8}$/) })
					.safeParse(await body(request));
				if (!input.success) return fail("INVALID_INPUT", 400);
				if (!markContactHandled(config.dataDir, input.data.ref))
					return fail("NOT_FOUND", 404);
				recordAudit(config.dataDir, staff.email, "contact.handled", {
					ref: input.data.ref,
				});
				return json({ data: { ref: input.data.ref, handled: true } });
			}
			if (route === "dry-run-orders" && request.method === "GET")
				return json({ data: dryRunOrders(config.dataDir) });
			if (route === "audit" && request.method === "GET")
				return json({ data: auditLog(config.dataDir) });
			return fail("NOT_FOUND", 404);
		} catch {
			return fail("INTERNAL_ERROR", 500);
		}
	};
}
