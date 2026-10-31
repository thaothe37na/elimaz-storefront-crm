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
		return new URL(u).pathname.slice(0, 80);
	} catch {
		return "";
	}
}

// `eval` is blocked by the policy (no 'unsafe-eval') but never reported: zod probes `new Function` once per page
// inside a try/catch to pick its fast path, which is harmless and would otherwise fill the chat. The probe cannot be
// switched off reliably from app code (it can run before any of our modules on a slow page).
export const ignoredViolation = (v: Violation) => v.blocked === "eval";

export function createCspReporter(
	notify: (t: string) => Promise<unknown> = notifyStaff,
	now = Date.now,
) {
	const seen = new Map<string, number>();
	let windowStart = 0;
	let sent = 0;
	return (v: Violation) => {
		if (ignoredViolation(v)) return false;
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
		seen.set(key, t);
		sent++;
		console.warn("[csp]", v.directive, v.blocked, v.page);
		void notify(
			`🛡 CSP chặn/báo: ${v.directive} → ${v.blocked}\nTrang: ${v.page || "?"}\n(Thêm nguồn này vào src/server/security/csp.ts nếu là công cụ hợp lệ.)`,
		);
		return true;
	};
}

export const reportCsp = createCspReporter();
