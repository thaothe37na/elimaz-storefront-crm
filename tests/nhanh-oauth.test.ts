import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../src/app/integrations/nhanh/oauth/route";
import {
	checkOAuthState,
	newOAuthState,
	OAUTH_STATE_COOKIE,
	OAUTH_STATE_TTL_MS,
} from "../src/server/nhanh/oauth-state";
import { createNhanhStore } from "../src/server/nhanh/store";

const secret = "nhanh-app-secret";
const cookieOf = (setCookie: string) => setCookie.split(";")[0];
const memory = () => {
	const m = new Map<string, string>();
	return {
		getState: (k: string) => m.get(k) ?? null,
		setState: (k: string, v: string) => void m.set(k, v),
	};
};

describe("Nhanh OAuth state", () => {
	it("sets an HttpOnly, Secure, SameSite=Lax cookie that lasts 10 minutes", () => {
		const s = newOAuthState(secret);
		expect(s.cookie.startsWith(`${OAUTH_STATE_COOKIE}=${s.nonce}.`)).toBe(true);
		for (const part of [
			"HttpOnly",
			"Secure",
			"SameSite=Lax",
			"Path=/",
			"Max-Age=600",
		])
			expect(s.cookie).toContain(part);
		expect(newOAuthState(secret).nonce).not.toBe(s.nonce);
	});

	it("accepts a fresh state once, and refuses missing, forged, expired, mismatched or reused ones", () => {
		const now = Date.parse("2026-10-31T03:00:00Z");
		const store = memory();
		const s = newOAuthState(secret, now);
		const check = (cookieHeader: string | null, extra: object = {}) =>
			checkOAuthState({
				cookieHeader,
				queryState: null,
				secret,
				store,
				now: now + 60_000,
				...extra,
			});
		expect(check(null)).toEqual({ ok: false, reason: "MISSING" });
		expect(check("other=1")).toEqual({ ok: false, reason: "MISSING" });
		const value = cookieOf(s.cookie).split("=")[1];
		const [nonce, expires, mac] = value.split(".");
		// Signed with another secret, or a longer life written in by hand.
		expect(
			check(cookieOf(newOAuthState("another-secret", now).cookie)),
		).toEqual({ ok: false, reason: "INVALID" });
		expect(
			check(
				`${OAUTH_STATE_COOKIE}=${nonce}.${Number(expires) + 3600_000}.${mac}`,
			),
		).toEqual({ ok: false, reason: "INVALID" });
		expect(
			check(cookieOf(s.cookie), { now: now + OAUTH_STATE_TTL_MS + 1 }),
		).toEqual({ ok: false, reason: "EXPIRED" });
		expect(check(cookieOf(s.cookie), { queryState: "x".repeat(32) })).toEqual({
			ok: false,
			reason: "MISMATCH",
		});
		expect(check(`a=b; ${cookieOf(s.cookie)}`, { queryState: nonce })).toEqual({
			ok: true,
		});
		expect(check(cookieOf(s.cookie))).toEqual({ ok: false, reason: "USED" });
		// Spent states are forgotten once they would have expired anyway.
		const later = newOAuthState(secret, now + OAUTH_STATE_TTL_MS + 5000);
		checkOAuthState({
			cookieHeader: cookieOf(later.cookie),
			queryState: null,
			secret,
			store,
			now: now + OAUTH_STATE_TTL_MS + 6000,
		});
		expect(Object.keys(JSON.parse(store.getState("oauthStatesUsed")!))).toEqual(
			[later.nonce],
		);
	});
});

describe("GET /integrations/nhanh/oauth", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});
	async function env() {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-oauth-"));
		for (const [k, v] of Object.entries({
			APP_ORIGIN: "https://elimaz.test",
			NHANH_APP_ID: "78607",
			NHANH_BUSINESS_ID: "220244",
			NHANH_SECRET_KEY: secret,
			NHANH_DEPOT_ID: "228219",
			NHANH_SHIP_CONNECTION: "2",
			NHANH_DATA_DIR: dataDir,
		}))
			vi.stubEnv(k, v);
		const exchange = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						code: 1,
						data: {
							accessToken: "t".repeat(64),
							expiredAt: 1900000000,
							businessId: 220244,
							depotIds: [],
							permissions: [],
						},
					}),
				),
		);
		vi.stubGlobal("fetch", exchange);
		vi.spyOn(console, "error").mockImplementation(() => {});
		return { dataDir, exchange };
	}
	const callback = (cookie?: string, query = "accessCode=CODE-1") =>
		GET(
			new Request(`https://elimaz.test/integrations/nhanh/oauth?${query}`, {
				headers: cookie ? { cookie } : {},
			}),
		);

	it("starts the grant with a state cookie and the registered returnLink unchanged", async () => {
		await env();
		const r = await GET(
			new Request("https://elimaz.test/integrations/nhanh/oauth"),
		);
		expect(r.status).toBe(302);
		expect(r.headers.get("location")).toBe(
			`https://nhanh.vn/oauth?appId=78607&returnLink=${encodeURIComponent("https://elimaz.test/integrations/nhanh/oauth")}`,
		);
		expect(r.headers.get("set-cookie")).toContain(`${OAUTH_STATE_COOKIE}=`);
	});

	it("moves a grant started on another shop domain to APP_ORIGIN first, so the cookie is there on return", async () => {
		await env();
		const r = await GET(
			new Request("https://old.elimaz.test/integrations/nhanh/oauth", {
				headers: { host: "old.elimaz.test" },
			}),
		);
		expect(r.status).toBe(302);
		expect(r.headers.get("location")).toBe(
			"https://elimaz.test/integrations/nhanh/oauth",
		);
		expect(r.headers.get("set-cookie")).toBeNull();
	});

	it("never redeems an accessCode without the state cookie of a grant started here", async () => {
		const { dataDir, exchange } = await env();
		const r = await callback();
		expect(r.status).toBe(400);
		expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
		expect(exchange).not.toHaveBeenCalled();
		expect(existsSync(join(dataDir, "nhanh-token.json"))).toBe(false);
	});

	it("redeems the code once in the browser that started the grant", async () => {
		const { dataDir, exchange } = await env();
		// An earlier uninstall left the token marked revoked: the new grant must reconnect the shop.
		createNhanhStore(dataDir).setState("tokenRevoked", "1793400000000");
		const start = await GET(
			new Request("https://elimaz.test/integrations/nhanh/oauth"),
		);
		const cookie = cookieOf(start.headers.get("set-cookie")!);
		const ok = await callback(cookie);
		expect(ok.status).toBe(200);
		expect(exchange).toHaveBeenCalledTimes(1);
		expect(existsSync(join(dataDir, "nhanh-token.json"))).toBe(true);
		expect(createNhanhStore(dataDir).getState("tokenRevoked")).toBeFalsy();
		expect(ok.headers.get("set-cookie")).toContain("Max-Age=0");
		// Replaying the same cookie with another code: refused before any call to Nhanh.
		const replay = await callback(cookie, "accessCode=CODE-2");
		expect(replay.status).toBe(400);
		expect(exchange).toHaveBeenCalledTimes(1);
		expect(createNhanhStore(dataDir).getState("oauthStatesUsed")).toBeTruthy();
	});
});
