import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { hidePaymentToken } from "../../features/checkout/payment-path";
import { notifyStaff } from "../notify/telegram";

// CSP violation reports (report-uri JSON or Reporting API batches) → one line per new (directive, blocked host)
// in the staff chat, at most 10 an hour, so a missing analytics host is noticed before CSP_MODE=enforce.
type Violation = { directive: string; blocked: string; page: string };

export function parseCspReports(text: string): Violation[] {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return [];
	}
	const items: Record<string, unknown>[] = [];
	if (Array.isArray(data)) {
		for (const r of data)
			if (
				r &&
				typeof r === "object" &&
				(r as { type?: unknown }).type === "csp-violation"
			)
				items.push(
					((r as { body?: unknown }).body ?? {}) as Record<string, unknown>,
				);
	} else if (data && typeof data === "object" && "csp-report" in data) {
		items.push(
			(data as Record<string, Record<string, unknown>>)["csp-report"] ?? {},
		);
	}
	const str = (v: unknown) => (typeof v === "string" ? v : "");
	return items.slice(0, 20).map((b) => ({
		directive: (
			str(b.effectiveDirective) ||
			str(b["effective-directive"]) ||
			str(b["violated-directive"])
		)
			.split(" ")[0]
			.slice(0, 40),
		blocked: hostOf(str(b.blockedURL) || str(b["blocked-uri"])),
		page: pathOf(str(b.documentURL) || str(b["document-uri"])),
	}));
}

// Only the origin of what was blocked and the page path: never query strings (they can hold tokens or personal data).
function hostOf(u: string) {
	if (!u || /^(inline|eval|data|blob|self)$/.test(u)) return u || "unknown";
	try {
		return new URL(u).origin;
	} catch {
		return u.slice(0, 40);
	}
}
function pathOf(u: string) {
	try {
		return hidePaymentToken(new URL(u).pathname).slice(0, 80);
	} catch {
		return "";
	}
}

// `eval` is blocked by the policy (no 'unsafe-eval') but never reported: zod probes `new Function` once per page
// inside a try/catch to pick its fast path, which is harmless and would otherwise fill the chat. The probe cannot be
// switched off reliably from app code (it can run before any of our modules on a slow page).
//
// Owner 09/11/2026 ("sao nhiều log này thế?"): most reports come from shoppers' browser extensions and the in-app
// browsers of Facebook and Zalo, which inject their own code (hosts such as *.on.aws or *.cloud.run, "null" frames,
// wasm-eval, inline attributes). Only what could be the shop's own code or one of its tools reaches the staff chat:
// the site itself, Google, Meta, Microsoft Clarity/Bing, Cloudflare, the old product photo host (nvncdn) and Zalo.
const OUR_TOOLS = [
	"elimaz.com.vn",
	"elimaz.com",
	"elimaz.vn",
	"google.com",
	"google-analytics.com",
	"googletagmanager.com",
	"gstatic.com",
	"googleapis.com",
	"doubleclick.net",
	"googleadservices.com",
	"googlesyndication.com",
	"facebook.com",
	"facebook.net",
	"fbcdn.net",
	"clarity.ms",
	"bing.com",
	"cloudflare.com",
	"nvncdn.com",
	"zalo.me",
	"zaloapp.com",
	"zadn.vn",
];
const NOISE = new Set(["eval", "wasm-eval", "null", "unknown"]);
export function ignoredViolation(v: Violation) {
	if (NOISE.has(v.blocked)) return true;
	// An inline onclick="" or style="" attribute: injected by extensions (the shop has none, the e2e CSP specs check).
	// An inline <script> without the nonce is still reported: it could be ours.
	if (v.blocked === "inline") return v.directive.endsWith("-attr");
	if (v.blocked === "self") return false;
	let host: string;
	try {
		host = new URL(v.blocked).hostname;
	} catch {
		return true; // chrome-extension:, moz-extension:, about:, data: … — never the shop's own code
	}
	return !OUR_TOOLS.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Where "already told" is kept, so a redeploy does not send every known report again (owner 09/11). */
export type SeenStore = {
	load(): Record<string, number>;
	save(seen: Record<string, number>): void;
};
export function fileSeenStore(file: string): SeenStore {
	return {
		load() {
			try {
				const data = JSON.parse(readFileSync(file, "utf8"));
				return data && typeof data === "object" ? data : {};
			} catch {
				return {};
			}
		},
		save(seen) {
			try {
				mkdirSync(dirname(file), { recursive: true });
				writeFileSync(file, JSON.stringify(seen));
			} catch {
				/* best effort: the chat may repeat a report after the next deploy */
			}
		},
	};
}
const memoryStore = (): SeenStore => {
	let kept: Record<string, number> = {};
	return {
		load: () => ({ ...kept }),
		save: (s) => {
			kept = { ...s };
		},
	};
};

export function createCspReporter(
	notify: (t: string) => Promise<unknown> = notifyStaff,
	now = Date.now,
	store: SeenStore = memoryStore(),
) {
	let seen: Map<string, number> | null = null;
	let windowStart = 0;
	let sent = 0;
	return (v: Violation) => {
		if (ignoredViolation(v)) return false;
		seen ??= new Map(Object.entries(store.load()));
		const key = `${v.directive}|${v.blocked}`;
		const t = now();
		if (t - windowStart > 3600_000) {
			windowStart = t;
			sent = 0;
		}
		const last = seen.get(key);
		if (
			(last !== undefined && t - last < 24 * 3600_000) ||
			sent >= 10 ||
			seen.size > 300
		)
			return false;
		// Forget entries older than a day, then keep the list on disk.
		for (const [k, at] of seen) if (t - at >= 24 * 3600_000) seen.delete(k);
		seen.set(key, t);
		store.save(Object.fromEntries(seen));
		sent++;
		console.warn("[csp]", v.directive, v.blocked, v.page);
		void notify(
			`🛡 CSP chặn/báo: ${v.directive} → ${v.blocked}\nTrang: ${v.page || "?"}\n(Thêm nguồn này vào src/server/security/csp.ts nếu là công cụ hợp lệ.)`,
		);
		return true;
	};
}

export const reportCsp = createCspReporter(
	notifyStaff,
	Date.now,
	fileSeenStore(
		join(
			resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data"),
			"csp-seen.json",
		),
	),
);
