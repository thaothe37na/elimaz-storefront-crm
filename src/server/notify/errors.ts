import { hidePaymentToken } from "../../features/checkout/payment-path";
import { notifyStaff } from "./telegram";

// Code errors → the ELIMAZ Telegram chat (owner 31/10: every code error is reported). Throttled so one broken page
// or a CRM outage sends a few messages, not thousands: each kind (source + code + route) at most once per 10
// minutes, at most 20 messages an hour in total, and the next message says how many were held back. No personal
// data leaves: paths lose their query string, and long digit runs (phones, order ids) and e-mails are masked.

export type ErrorReport = {
	source: "server" | "client" | "process";
	/** Error code or name, e.g. CRM_UNAVAILABLE, TypeError. */
	kind: string;
	/** Page or request path where it happened (shown). */
	path?: string;
	/** Route pattern used to group repeats, e.g. /san-pham/[slug]; defaults to path. */
	route?: string;
	message?: string;
	digest?: string;
};

type Notify = (text: string) => Promise<unknown>;

const KIND_GAP = 10 * 60_000;
const HOUR = 60 * 60_000;
const HOURLY_MAX = 20;
const MAX_KINDS = 500;

export function maskPersonal(text: string) {
	return text
		.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "…@…")
		.replace(/\d{6,}/g, "…");
}

export const cleanPath = (path?: string) =>
	maskPersonal(hidePaymentToken((path ?? "").split(/[?#]/)[0])).slice(0, 120);

export function createErrorReporter(
	notify: Notify = notifyStaff,
	now: () => number = Date.now,
) {
	const lastSent = new Map<string, number>();
	let windowStart = 0;
	let sentInWindow = 0;
	let held = 0;

	return function report(e: ErrorReport): boolean {
		const t = now();
		const path = cleanPath(e.path);
		const kind = maskPersonal(e.kind || "Error").slice(0, 60);
		const key = `${e.source}|${kind}|${e.route ?? path}`;
		if (t - windowStart >= HOUR) {
			windowStart = t;
			sentInWindow = 0;
		}
		const last = lastSent.get(key);
		if (
			(last !== undefined && t - last < KIND_GAP) ||
			sentInWindow >= HOURLY_MAX
		) {
			held++;
			return false;
		}
		if (lastSent.size >= MAX_KINDS) {
			// Oldest first (Map keeps insertion order): forget kinds not seen for the longest time.
			for (const k of lastSent.keys()) {
				lastSent.delete(k);
				if (lastSent.size < MAX_KINDS / 2) break;
			}
		}
		lastSent.delete(key);
		lastSent.set(key, t);
		sentInWindow++;
		const where = {
			server: "máy chủ",
			client: "trình duyệt khách",
			process: "tiến trình Node",
		}[e.source];
		const lines = [
			`🐞 Lỗi code ELIMAZ (${where}): ${kind}`,
			path ? `Trang/đường dẫn: ${path}` : "",
			e.message ? `Chi tiết: ${maskPersonal(e.message).slice(0, 300)}` : "",
			e.digest ? `Mã lỗi (digest): ${e.digest.slice(0, 40)}` : "",
			held ? `(${held} lỗi lặp lại trước đó đã gộp, không báo riêng)` : "",
		].filter(Boolean);
		held = 0;
		void notify(lines.join("\n"));
		return true;
	};
}

/** One reporter per server process. */
export const reportError = createErrorReporter();

export function errorKind(err: unknown) {
	if (typeof err === "object" && err !== null) {
		const code = (err as { code?: unknown }).code;
		if (typeof code === "string" && code) return code;
		if (err instanceof Error) return err.name;
	}
	return "Error";
}

export function errorMessage(err: unknown) {
	return err instanceof Error
		? err.message
		: typeof err === "string"
			? err
			: "";
}

export function errorDigest(err: unknown) {
	return typeof err === "object" && err !== null && "digest" in err
		? String((err as { digest: unknown }).digest)
		: undefined;
}
