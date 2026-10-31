// Content-Security-Policy for the shop's pages (go-live audit 31/10/2026). Scripts run only with this request's
// nonce ('strict-dynamic' then lets those scripts load GA4, Clarity, the Meta Pixel and Turnstile, which track.ts
// and human-check.ts add at runtime), so an injected <script> cannot run. Styles stay 'unsafe-inline': React and
// motion write style="" attributes, which a nonce cannot cover.
// CSP_MODE: "report" (default) only reports violations to /api/csp-report, "enforce" blocks them, "off" sends none.
// Start in report mode after any change to third-party tools, read the staff chat, then switch to enforce.
export type CspMode = "enforce" | "report" | "off";

export const cspMode = (
	env: Record<string, string | undefined> = process.env,
): CspMode => {
	const v = env.CSP_MODE?.trim().toLowerCase();
	return v === "enforce" || v === "off" ? v : "report";
};

const ANALYTICS = [
	"https://*.google-analytics.com",
	"https://*.analytics.google.com",
	"https://*.googletagmanager.com",
	"https://*.doubleclick.net",
	"https://*.clarity.ms",
	"https://c.bing.com",
	"https://www.facebook.com",
	"https://connect.facebook.net",
];
const TURNSTILE = "https://challenges.cloudflare.com";

export function buildCsp(
	nonce: string,
	{ dev = false, reportOnly = false } = {},
) {
	const directives: Record<string, string[]> = {
		"default-src": ["'self'"],
		// https: is ignored by browsers that know 'strict-dynamic'; it only keeps very old ones working.
		"script-src": [
			"'self'",
			`'nonce-${nonce}'`,
			"'strict-dynamic'",
			"https:",
			...(dev ? ["'unsafe-eval'"] : []),
		],
		"style-src": ["'self'", "'unsafe-inline'"],
		"img-src": [
			"'self'",
			"data:",
			"blob:",
			"https://*.nvncdn.com",
			...ANALYTICS,
		],
		"font-src": ["'self'", "data:"],
		"connect-src": ["'self'", ...ANALYTICS, TURNSTILE, ...(dev ? ["ws:"] : [])],
		"frame-src": [TURNSTILE, "https://www.googletagmanager.com"],
		"media-src": ["'self'"],
		"worker-src": ["'self'", "blob:"],
		"manifest-src": ["'self'"],
		"object-src": ["'none'"],
		"base-uri": ["'none'"],
		"form-action": ["'self'"],
		"frame-ancestors": ["'none'"],
		"report-uri": ["/api/csp-report"],
		"report-to": ["csp"],
	};
	const policy = Object.entries(directives).map(
		([k, v]) => `${k} ${v.join(" ")}`,
	);
	// Browsers ignore (and warn about) upgrade-insecure-requests in a report-only policy.
	if (!dev && !reportOnly) policy.push("upgrade-insecure-requests");
	return policy.join("; ");
}

/** Always enforced on every response (no nonce needed, nothing on the site depends on these being open). */
export const BASELINE_CSP =
	"object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
