// Affiliate cookie elz_ref (HttpOnly): base64url({c: code, k: clickId, t: ms}) + "." + HMAC-SHA256 with
// AFFILIATE_COOKIE_SECRET. A wrong signature reads as "no cookie". SERVER ONLY.
import { createHmac, timingSafeEqual } from "node:crypto";
import { safeReturnPath } from "../../features/account/paths";

export const REF_COOKIE = "elz_ref";
export const SID_COOKIE = "elz_sid";
export const CODE_PATTERN = /^[A-Za-z0-9]{4,12}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const flagOn = (v: string | undefined) => v === "1" || v === "true";

/** AFFILIATE_ENABLED on and a usable secret (a missing secret switches the programme off rather than signing with nothing). */
export function affiliateSecret(
	env: Record<string, string | undefined> = process.env,
): string | null {
	const secret = env.AFFILIATE_COOKIE_SECRET?.trim() ?? "";
	return flagOn(env.AFFILIATE_ENABLED?.trim()) && secret.length >= 16
		? secret
		: null;
}

export type RefPayload = { c: string; k: string; t: number };
const hmac = (secret: string, data: string) =>
	createHmac("sha256", secret).update(data);

export function signRef(p: RefPayload, secret: string): string {
	const body = Buffer.from(JSON.stringify(p)).toString("base64url");
	return `${body}.${hmac(secret, body).digest("base64url")}`;
}

export function readRef(
	value: string | null | undefined,
	secret: string,
): RefPayload | null {
	const [body, sig, extra] = (value ?? "").split(".");
	if (!body || !sig || extra !== undefined) return null;
	const want = hmac(secret, body).digest();
	const got = Buffer.from(sig, "base64url");
	if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
	try {
		const p = JSON.parse(Buffer.from(body, "base64url").toString());
		return typeof p?.c === "string" &&
			CODE_PATTERN.test(p.c) &&
			typeof p.k === "string" &&
			UUID.test(p.k) &&
			Number.isFinite(p.t)
			? { c: p.c, k: p.k, t: p.t }
			: null;
	} catch {
		return null;
	}
}

/** Still inside the CRM's window? */
export const refFresh = (p: RefPayload, windowDays: number, now = Date.now()) =>
	now - p.t < windowDays * 86_400_000;

export function cookieValue(header: string | null | undefined, name: string) {
	for (const part of (header ?? "").split(";")) {
		const i = part.indexOf("=");
		if (i > 0 && part.slice(0, i).trim() === name)
			return part.slice(i + 1).trim();
	}
	return undefined;
}

export function setCookie(
	name: string,
	value: string,
	maxAgeSeconds: number,
	secure: boolean,
) {
	return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Hex HMAC of the anonymous session id: the CRM sees only this, never the cookie. */
export const sessionKeyHash = (secret: string, sid: string) =>
	hmac(secret, sid).digest("hex");

/** A landing path from ?to=: only "/…" on this site. Anything else (a host, "//", a backslash, control characters) is "/". */
export function safeTo(to: string | null | undefined): string {
	return to && safeReturnPath(to) === to ? to : "/";
}
