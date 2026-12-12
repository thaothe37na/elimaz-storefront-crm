import {
	createHmac,
	randomBytes,
	scryptSync,
	timingSafeEqual,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accessConfig } from "./access";

// Staff sign-in for the operator area, separate from customer accounts (Better Auth).
// Accounts come from ADMIN_ACCOUNTS="email:salt:hash;..." (scrypt, see scripts/admin-hash.mjs). No account = no access.
export const ADMIN_COOKIE = "elimaz_admin";
const SESSION_MS = 8 * 3600_000;

export function hashPassword(
	password: string,
	salt = randomBytes(16).toString("hex"),
) {
	return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function parseAccounts(raw = process.env.ADMIN_ACCOUNTS ?? "") {
	const map = new Map<string, { salt: string; hash: string }>();
	for (const item of raw
		.split(";")
		.map((x) => x.trim())
		.filter(Boolean)) {
		const [email, salt, hash] = item.split(":");
		if (
			email &&
			/^[0-9a-f]{32}$/.test(salt ?? "") &&
			/^[0-9a-f]{128}$/.test(hash ?? "")
		)
			map.set(email.toLowerCase(), { salt, hash });
	}
	return map;
}
// ADMIN_PASSWORD_LOGIN=off (live, owner 2026-10-31): staff sign in only through Cloudflare Access, which keeps the
// list of who may enter. Dev has no Cloudflare in front and keeps the password form.
export function passwordLoginEnabled(
	env: Record<string, string | undefined> = process.env,
) {
	return env.ADMIN_PASSWORD_LOGIN?.trim().toLowerCase() !== "off";
}
export function verifyPassword(
	email: string,
	password: string,
	accounts = parseAccounts(),
) {
	const account = accounts.get(email.trim().toLowerCase());
	// Same work whether or not the account exists, so timing does not reveal staff emails.
	const salt = account?.salt ?? "0".repeat(32);
	const actual = scryptSync(password, salt, 64);
	const expected = Buffer.from(account?.hash ?? "0".repeat(128), "hex");
	return !!account && timingSafeEqual(actual, expected);
}

function secret(dataDir: string) {
	if (
		process.env.ADMIN_SESSION_SECRET &&
		process.env.ADMIN_SESSION_SECRET.length >= 32
	)
		return process.env.ADMIN_SESSION_SECRET;
	const file = join(dataDir, "admin.secret");
	if (!existsSync(file)) {
		try {
			writeFileSync(file, randomBytes(48).toString("base64url"), {
				mode: 0o600,
				flag: "wx",
			});
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
		}
	}
	return readFileSync(file, "utf8");
}
const sign = (payload: string, key: string) =>
	createHmac("sha256", key).update(payload).digest("base64url");

export function issueSession(
	dataDir: string,
	email: string,
	now = Date.now(),
	via: "password" | "cloudflare" = "password",
) {
	const payload = Buffer.from(
		JSON.stringify({ email, exp: now + SESSION_MS, via }),
	).toString("base64url");
	return `${payload}.${sign(payload, secret(dataDir))}`;
}
export function readSession(
	dataDir: string,
	cookieHeader: string | null,
	now = Date.now(),
) {
	const value = cookieHeader
		?.split(";")
		.map((s) => s.trim())
		.find((s) => s.startsWith(ADMIN_COOKIE + "="))
		?.slice(ADMIN_COOKIE.length + 1);
	if (!value) return null;
	const [payload, mac] = value.split(".");
	if (!payload || !mac) return null;
	const expected = Buffer.from(sign(payload, secret(dataDir)));
	const given = Buffer.from(mac);
	if (expected.length !== given.length || !timingSafeEqual(expected, given))
		return null;
	try {
		const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as {
			email: string;
			exp: number;
			via?: string;
		};
		// A removed password account, or Cloudflare sign-in being switched off, ends access immediately.
		const allowed =
			data.via === "cloudflare"
				? !!accessConfig()
				: passwordLoginEnabled() && parseAccounts().has(data.email);
		if (data.exp <= now || !allowed) return null;
		// The admin needs to know how the session was opened: a Cloudflare one signs out of Cloudflare too.
		return {
			email: data.email,
			via: data.via === "cloudflare" ? "cloudflare" : "password",
		} as const;
	} catch {
		return null;
	}
}
export function sessionCookie(
	value: string,
	origin: string,
	maxAgeSeconds = SESSION_MS / 1000,
) {
	const secure = new URL(origin).protocol === "https:" ? "; Secure" : "";
	return `${ADMIN_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secure}`;
}
