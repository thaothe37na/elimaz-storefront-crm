// Content-Security-Policy for the shop's pages (go-live audit 31/10/2026). Scripts run only with this request's
// nonce ('strict-dynamic' then lets those scripts load GA4, Clarity, the Meta Pixel and Turnstile, which track.ts
// and human-check.ts add at runtime), so an injected <script> cannot run. Styles stay 'unsafe-inline': React and
// motion write style="" attributes, which a nonce cannot cover.
// CSP_MODE: "report" (default) only reports violations to /api/csp-report, "enforce" blocks them, "off" sends none.
// Start in report mode after any change to third-party tools, read the staff chat, then switch to enforce.
import { crmFilesOrigin } from "../crm/files-origin";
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
	// gtag.js also calls www.google.com (consent-mode and ads measurement pings), reported 09/11.
	"https://www.google.com",
];
const TURNSTILE = "https://challenges.cloudflare.com";
// fbevents.js falls back to a hidden <form action="https://www.facebook.com/tr"> for events too large for a URL.
const META_FORM = "https://www.facebook.com";

export function buildCsp(
	nonce: string,
	{
		dev = false,
		reportOnly = false,
		crmFiles = crmFilesOrigin(),
	}: { dev?: boolean; reportOnly?: boolean; crmFiles?: URL | null } = {},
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
			// The Bộ Công Thương badge in the footer is the ministry's own embed image (19/11/2026).
			"https://fileserver.online.gov.vn",
			// COMMERCE_SOURCE=crm (Task 464): the CRM's file server (CRM_FILES_ORIGIN) for banner pictures and photos.
			...(crmFiles ? [crmFiles.origin] : []),
			...ANALYTICS,
		],
		"font-src": ["'self'", "data:"],
		"connect-src": ["'self'", ...ANALYTICS, TURNSTILE, ...(dev ? ["ws:"] : [])],
		// The Meta Pixel sends large events as a POST form into a hidden iframe on www.facebook.com/tr.
		"frame-src": [TURNSTILE, "https://www.googletagmanager.com", META_FORM],
		"media-src": ["'self'"],
		"worker-src": ["'self'", "blob:"],
		"manifest-src": ["'self'"],
		"object-src": ["'none'"],
		"base-uri": ["'none'"],
		"form-action": ["'self'", META_FORM],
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

/** Always enforced on every response (no nonce needed). form-action also lets the Meta Pixel's form fallback through. */
export const BASELINE_CSP = `object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' ${META_FORM}`;
