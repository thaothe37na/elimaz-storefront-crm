import { createPublicKey, verify } from "node:crypto";

// Staff sign-in through Cloudflare Access (owner 2026-10-31): admin.elimaz.com sits behind Access, which has already
// checked the person's email with a one-time code. Cloudflare signs that result with the team's keys; the admin
// forwards the token and it is verified here, so nobody can claim a staff email without passing Cloudflare.
// Who may enter is decided only by the Access policy in Cloudflare (owner: one list, one place). The token is bound
// to this application (aud), so a token for any other Cloudflare app is refused.
// Off unless ADMIN_ACCESS_TEAM_DOMAIN and ADMIN_ACCESS_AUD are set; the password login keeps working either way.
export type AccessConfig = { teamDomain: string; aud: string };
type Jwk = JsonWebKey & { kid?: string };
export type CertsFetcher = (url: string) => Promise<{ keys?: Jwk[] }>;

type Env = Record<string, string | undefined>;

export function accessConfig(env: Env = process.env): AccessConfig | null {
	const aud = env.ADMIN_ACCESS_AUD?.trim();
	if (!aud) return null;
	try {
		const url = new URL(env.ADMIN_ACCESS_TEAM_DOMAIN?.trim() ?? "");
		if (
			url.protocol !== "https:" ||
			!url.hostname.endsWith(".cloudflareaccess.com")
		)
			return null;
		return { teamDomain: url.origin, aud };
	} catch {
		return null;
	}
}

const CERTS_MS = 3600_000;
// An unknown key id refetches at most once a minute, so forged tokens cannot hammer Cloudflare through us.
const REFETCH_MS = 60_000;
let certs: { origin: string; at: number; keys: Jwk[] } | null = null;
export function _resetAccessCertsForTests() {
	certs = null;
}

async function fetchCerts(url: string) {
	const response = await fetch(url, {
		cache: "no-store",
		signal: AbortSignal.timeout(5000),
	});
	if (!response.ok) throw new Error(`ACCESS_CERTS_${response.status}`);
	return (await response.json()) as { keys?: Jwk[] };
}

async function keyFor(
	origin: string,
	kid: string,
	now: number,
	fetcher: CertsFetcher,
) {
	const sameTeam = certs?.origin === origin;
	let key =
		sameTeam && certs && now - certs.at < CERTS_MS
			? certs.keys.find((k) => k.kid === kid)
			: undefined;
	if (!key && (!sameTeam || !certs || now - certs.at >= REFETCH_MS)) {
		const { keys } = await fetcher(`${origin}/cdn-cgi/access/certs`);
		certs = { origin, at: now, keys: Array.isArray(keys) ? keys : [] };
		key = certs.keys.find((k) => k.kid === kid);
	}
	return key;
}

function accessIssuer(value: unknown) {
	try {
		const url = new URL(String(value));
		return (
			url.protocol === "https:" &&
			url.hostname.endsWith(".cloudflareaccess.com") &&
			url.origin === String(value)
		);
	} catch {
		return false;
	}
}

const part = (value: string) =>
	JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Record<
		string,
		unknown
	>;

// Returns the verified email (lower case), or null for anything not signed by this team for this application.
export async function verifyAccessToken(
	token: string,
	config: AccessConfig,
	{ now = Date.now(), fetcher = fetchCerts as CertsFetcher } = {},
) {
	try {
		const [rawHeader, rawPayload, signature] = token.split(".");
		if (!rawHeader || !rawPayload || !signature) return null;
		const header = part(rawHeader);
		if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
		const jwk = await keyFor(config.teamDomain, header.kid, now, fetcher);
		if (!jwk) return null;
		const signed = verify(
			"RSA-SHA256",
			Buffer.from(`${rawHeader}.${rawPayload}`),
			createPublicKey({ key: jwk, format: "jwk" }),
			Buffer.from(signature, "base64url"),
		);
		if (!signed) return null;
		const payload = part(rawPayload);
		const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
		// The keys come from our team and aud names our application, which is what proves the token. The issuer
		// keeps the team name at sign-in time, so after a rename (fancy-scene-94d9 -> elimaz, 31/10) older tokens
		// still carry the old name: only require that it is a Cloudflare Access team.
		if (!aud.includes(config.aud) || !accessIssuer(payload.iss)) return null;
		const seconds = now / 1000;
		if (typeof payload.exp !== "number" || payload.exp <= seconds) return null;
		if (typeof payload.nbf === "number" && payload.nbf > seconds + 60)
			return null;
		if (typeof payload.email !== "string" || !payload.email.includes("@"))
			return null;
		return payload.email.trim().toLowerCase();
	} catch {
		return null;
	}
}
