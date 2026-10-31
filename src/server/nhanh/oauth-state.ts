import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// CSRF state for the Nhanh grant. Nhanh's authorize link takes only appId and returnLink (docs/nhanh/api-v3-catalog.md)
// and echoes no state, and returnLink must stay the Redirect URL registered on the app. So the state lives in a
// signed, short-lived, single-use cookie set when the grant starts on this site: the callback redeems an accessCode
// only in the browser that started the grant in the last 10 minutes, once. A `state` query parameter, if one is
// ever present on the callback, must match it too.
export const OAUTH_STATE_COOKIE = "__Host-nhanh-oauth";
export const OAUTH_STATE_TTL_MS = 10 * 60_000;
const USED_KEY = "oauthStatesUsed";
const MAX_USED = 200;
type StateStore = {
	getState(key: string): string | null;
	setState(key: string, value: string): void;
};

const sign = (secret: string, payload: string) =>
	createHmac("sha256", secret)
		.update(`nhanh-oauth-state:${payload}`)
		.digest("base64url");
const attributes = "Path=/; HttpOnly; Secure; SameSite=Lax";

export function newOAuthState(secret: string, now = Date.now()) {
	const nonce = randomBytes(24).toString("base64url");
	const payload = `${nonce}.${now + OAUTH_STATE_TTL_MS}`;
	return {
		nonce,
		cookie: `${OAUTH_STATE_COOKIE}=${payload}.${sign(secret, payload)}; Max-Age=${OAUTH_STATE_TTL_MS / 1000}; ${attributes}`,
	};
}
export const clearOAuthStateCookie = `${OAUTH_STATE_COOKIE}=; Max-Age=0; ${attributes}`;

function cookieValue(header: string | null, name: string) {
	for (const part of (header ?? "").split(";")) {
		const i = part.indexOf("=");
		if (i > 0 && part.slice(0, i).trim() === name)
			return part.slice(i + 1).trim();
	}
	return null;
}
function same(a: string, b: string) {
	const x = Buffer.from(a),
		y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
}

export type OAuthStateCheck =
	| { ok: true }
	| { ok: false; reason: "MISSING" | "INVALID" | "EXPIRED" | "MISMATCH" | "USED" };
/** Checks the callback's state cookie and, when it is valid, spends it so it cannot be used again. */
export function checkOAuthState(input: {
	cookieHeader: string | null;
	queryState: string | null;
	secret: string;
	store: StateStore;
	now?: number;
}): OAuthStateCheck {
	const now = input.now ?? Date.now();
	const value = cookieValue(input.cookieHeader, OAUTH_STATE_COOKIE);
	if (!value) return { ok: false, reason: "MISSING" };
	const [nonce, expires, mac, ...rest] = value.split(".");
	if (
		!nonce ||
		!expires ||
		!mac ||
		rest.length ||
		!same(mac, sign(input.secret, `${nonce}.${expires}`))
	)
		return { ok: false, reason: "INVALID" };
	const expiresAt = Number(expires);
	if (!Number.isFinite(expiresAt) || expiresAt <= now)
		return { ok: false, reason: "EXPIRED" };
	if (input.queryState !== null && !same(input.queryState, nonce))
		return { ok: false, reason: "MISMATCH" };
	let used: Record<string, number> = {};
	try {
		used = JSON.parse(input.store.getState(USED_KEY) ?? "{}");
	} catch {
		used = {};
	}
	if (used[nonce]) return { ok: false, reason: "USED" };
	// Spent nonces are remembered until their cookie would have expired anyway.
	const kept = Object.entries(used)
		.filter(([, at]) => at > now)
		.slice(-(MAX_USED - 1));
	input.store.setState(
		USED_KEY,
		JSON.stringify(Object.fromEntries([...kept, [nonce, expiresAt]])),
	);
	return { ok: true };
}
