import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	_resetAccessCertsForTests,
	accessConfig,
	verifyAccessToken,
} from "../src/server/admin/access";
import { hashPassword } from "../src/server/admin/auth";
import { createAdminHandler } from "../src/server/admin/http";

const team = "https://elimaz.cloudflareaccess.com";
const aud = "0d947d36e3afe162f906f5387faf620a25e60a5191e938737567e209f6d478df";
const origin = "http://127.0.0.1:4175";
const now = Date.UTC(2026, 9, 31, 3, 0);

function keyPair(kid: string) {
	const { privateKey, publicKey } = generateKeyPairSync("rsa", {
		modulusLength: 2048,
	});
	return { privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid } };
}
const main = keyPair("key-1");
const stranger = keyPair("key-1");

function token(
	claims: Record<string, unknown> = {},
	{ key = main.privateKey, kid = "key-1", alg = "RS256" } = {},
) {
	const enc = (value: unknown) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	const head = enc({ alg, kid, typ: "JWT" });
	const body = enc({
		aud: [aud],
		iss: team,
		email: "Chu@Elimaz.vn",
		type: "app",
		iat: now / 1000 - 10,
		nbf: now / 1000 - 10,
		exp: now / 1000 + 3600,
		...claims,
	});
	const signature = sign(
		"RSA-SHA256",
		Buffer.from(`${head}.${body}`),
		key,
	).toString("base64url");
	return `${head}.${body}.${signature}`;
}
const certs = vi.fn(async (_url: string) => ({ keys: [main.jwk] }));
const config = { teamDomain: team, aud };

beforeEach(() => {
	_resetAccessCertsForTests();
	certs.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe("Cloudflare Access token", () => {
	it("returns the verified email in lower case", async () => {
		expect(
			await verifyAccessToken(token(), config, { now, fetcher: certs }),
		).toBe("chu@elimaz.vn");
		expect(certs).toHaveBeenCalledWith(`${team}/cdn-cgi/access/certs`);
	});

	it.each([
		["signed by another key", token({}, { key: stranger.privateKey })],
		["another application", token({ aud: ["other-app"] })],
		[
			"not issued by Cloudflare Access",
			token({ iss: "https://evil.example.com" }),
		],
		["expired", token({ exp: now / 1000 - 1 })],
		["not valid yet", token({ nbf: now / 1000 + 600 })],
		["without an email", token({ email: undefined })],
		["with another algorithm", token({}, { alg: "HS256" })],
		["with an unknown key id", token({}, { kid: "key-9" })],
		[
			"tampered",
			token().replace(
				/\.[^.]+\./,
				`.${Buffer.from('{"email":"x@y.vn"}').toString("base64url")}.`,
			),
		],
		["not a token", "abc"],
	])("rejects a token %s", async (_name, value) => {
		expect(
			await verifyAccessToken(value, config, { now, fetcher: certs }),
		).toBeNull();
	});

	it("accepts a token issued under the team's previous name (renamed 31/10)", async () => {
		expect(
			await verifyAccessToken(
				token({ iss: "https://fancy-scene-94d9.cloudflareaccess.com" }),
				config,
				{ now, fetcher: certs },
			),
		).toBe("chu@elimaz.vn");
	});

	it("keeps the keys for an hour and refetches an unknown key at most once a minute", async () => {
		await verifyAccessToken(token(), config, { now, fetcher: certs });
		await verifyAccessToken(token(), config, {
			now: now + 1000,
			fetcher: certs,
		});
		expect(certs).toHaveBeenCalledTimes(1);
		const unknown = token({}, { kid: "key-9" });
		await verifyAccessToken(unknown, config, {
			now: now + 2000,
			fetcher: certs,
		});
		await verifyAccessToken(unknown, config, {
			now: now + 3000,
			fetcher: certs,
		});
		expect(certs).toHaveBeenCalledTimes(1);
		await verifyAccessToken(unknown, config, {
			now: now + 61_000,
			fetcher: certs,
		});
		expect(certs).toHaveBeenCalledTimes(2);
	});

	it("is off until the team domain and application are set", () => {
		expect(accessConfig({})).toBeNull();
		expect(accessConfig({ ADMIN_ACCESS_AUD: aud })).toBeNull();
		expect(
			accessConfig({
				ADMIN_ACCESS_AUD: aud,
				ADMIN_ACCESS_TEAM_DOMAIN: "https://example.com",
			}),
		).toBeNull();
		expect(
			accessConfig({
				ADMIN_ACCESS_AUD: aud,
				ADMIN_ACCESS_TEAM_DOMAIN: `${team}/`,
			}),
		).toEqual({ teamDomain: team, aud });
	});
});

describe("admin sign-in through Cloudflare", () => {
	async function setup(env: Record<string, string> = {}) {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-access-"));
		vi.stubEnv(
			"ADMIN_ACCOUNTS",
			`staff@elimaz.vn:${hashPassword("mat-khau-du-dai-1")}`,
		);
		vi.stubEnv("ADMIN_ACCESS_TEAM_DOMAIN", team);
		vi.stubEnv("ADMIN_ACCESS_AUD", aud);
		for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
		const handle = createAdminHandler({
			dataDir,
			origin,
			mode: "fixture",
			accessCerts: certs,
		});
		const call = (path: string, body?: unknown, cookie = "") =>
			handle(
				new Request(`${origin}/api/admin/${path}`, {
					method: body === undefined ? "GET" : "POST",
					headers: {
						Origin: origin,
						Cookie: cookie,
						...(body !== undefined
							? { "Content-Type": "application/json" }
							: {}),
					},
					body: body === undefined ? undefined : JSON.stringify(body),
				}),
				path.split("/"),
			);
		return { call };
	}
	const fresh = (claims: Record<string, unknown> = {}) =>
		token({
			iat: Date.now() / 1000 - 10,
			nbf: Date.now() / 1000 - 10,
			exp: Date.now() / 1000 + 3600,
			...claims,
		});
	const cookieOf = (response: Response) =>
		response.headers.get("set-cookie")?.split(";")[0] ?? "";
	const password = { email: "staff@elimaz.vn", password: "mat-khau-du-dai-1" };

	it("signs in whoever Cloudflare let through, without a website account, and records it", async () => {
		const { call } = await setup();
		const response = await call("sso", { token: fresh() });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ data: { email: "chu@elimaz.vn" } });
		const me = await call("me", undefined, cookieOf(response));
		expect(await me.json()).toEqual({ data: { email: "chu@elimaz.vn" } });
		const audit = await (
			await call("audit", undefined, cookieOf(response))
		).json();
		expect(JSON.stringify(audit)).toContain("login-cloudflare");
	});

	it("refuses a forged token and a missing one", async () => {
		const { call } = await setup();
		for (const body of [
			{ token: token({}, { key: stranger.privateKey }) },
			{ token: fresh({ aud: ["another-cloudflare-app"] }) },
			{ token: "" },
			{},
		]) {
			const response = await call("sso", body);
			expect(response.status).toBe(401);
			expect((await response.json()).error.code).toBe("SSO_INVALID");
			expect(response.headers.get("set-cookie")).toBeNull();
		}
	});

	it("is off without the Cloudflare settings; the password login works as before (dev)", async () => {
		const { call } = await setup({ ADMIN_ACCESS_AUD: "" });
		expect((await call("sso", { token: fresh() })).status).toBe(404);
		const login = await call("login", password);
		expect(login.status).toBe(200);
		expect((await call("me", undefined, cookieOf(login))).status).toBe(200);
	});

	it("ends Cloudflare sessions when Cloudflare sign-in is switched off", async () => {
		const { call } = await setup();
		const response = await call("sso", { token: fresh() });
		vi.stubEnv("ADMIN_ACCESS_AUD", "");
		expect((await call("me", undefined, cookieOf(response))).status).toBe(401);
	});

	describe("with the password login switched off (live)", () => {
		it("refuses the password form, even with the right password", async () => {
			const { call } = await setup({ ADMIN_PASSWORD_LOGIN: "off" });
			const login = await call("login", password);
			expect(login.status).toBe(404);
			expect((await login.json()).error.code).toBe("PASSWORD_LOGIN_OFF");
			expect(login.headers.get("set-cookie")).toBeNull();
		});

		it("ends password sessions opened before the switch", async () => {
			const { call } = await setup();
			const login = await call("login", password);
			vi.stubEnv("ADMIN_PASSWORD_LOGIN", "off");
			expect((await call("me", undefined, cookieOf(login))).status).toBe(401);
		});

		it("still signs in through Cloudflare, and says there is no password form when it fails", async () => {
			const { call } = await setup({ ADMIN_PASSWORD_LOGIN: "off" });
			expect((await call("sso", { token: fresh() })).status).toBe(200);
			const refused = await call("sso", { token: "" });
			expect(refused.status).toBe(401);
			expect((await refused.json()).error.code).toBe("SSO_REQUIRED");
		});
	});
});
