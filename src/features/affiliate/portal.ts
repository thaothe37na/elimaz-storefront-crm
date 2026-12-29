// Pure helpers of the CTV pages (no server, no browser): words for states, link paths, share links.
import { safeReturnPath } from "../account/paths";

const STATUS_LABEL = new Map(
	Object.entries({
		pending: "Đang chờ duyệt",
		active: "Đang hoạt động",
		suspended: "Tạm dừng",
		closed: "Đã đóng",
		rejected: "Bị từ chối",
	}),
);
/** Words for a CTV account's state; a state added later never shows its code. */
export const statusLabel = (status: string) =>
	STATUS_LABEL.get(status) ?? "Đang xử lý";

const PAYOUT_LABEL = new Map(
	Object.entries({
		approved: "Chờ chuyển khoản",
		paid: "Đã trả",
		// The CRM puts the money of a failed transfer back for the next period.
		failed: "Chuyển khoản lỗi, dồn sang kỳ sau",
	}),
);
/** Words for one payout; the CRM sends the shop only these three states, any other never shows its code. */
export const payoutLabel = (status: string) =>
	PAYOUT_LABEL.get(status) ?? "Đang xử lý";

/** "2026-11" → "11/2026", as the CRM writes a payout period. */
export const periodLabel = (period: string) =>
	period.replace(/^(\d{4})-(\d{2})$/, "$2/$1");

const day = (iso: string) => {
	const d = new Date(iso);
	return Number.isNaN(d.getTime())
		? ""
		: d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
};
export const dayOf = day;

/**
 * Why an order earns nothing, by the CRM's code (affiliate/internal/calc/lifecycle.go). Any other code (not_counted,
 * attribution_rejected, one added later) reads "Không tính" alone: the CTV is not told why, and never sees a code.
 */
const NOT_COUNTED = new Map(
	Object.entries({
		order_cancelled: "Không tính (đơn đã hủy)",
		returned_before_delivery: "Không tính (khách không nhận hàng)",
		fully_returned: "Không tính (khách trả hết hàng)",
		line_removed: "Không tính (sản phẩm đã bỏ khỏi đơn)",
	}),
);

export function orderStateLabel(o: {
	state: string;
	reason?: string;
	approveAfter?: string;
}): string {
	switch (o.state) {
		case "estimated":
			return "Dự kiến";
		case "pending":
			return o.approveAfter
				? `Chờ duyệt (duyệt sau ngày ${day(o.approveAfter)})`
				: "Chờ duyệt";
		case "approved":
			return "Được duyệt";
		case "paid":
			return "Đã trả";
		case "held":
			return "Đang xem xét";
		default:
			// not_counted, cancelled: the CRM sends a code, never words.
			return NOT_COUNTED.get(o.reason ?? "") ?? "Không tính";
	}
}

/** Hosts whose links a CTV may paste: this site (APP_ORIGIN) and the shop's own domain. */
export function ownHosts(origin: string): string[] {
	const hosts = new Set(["elimaz.com.vn", "www.elimaz.com.vn"]);
	try {
		hosts.add(new URL(origin).host);
	} catch {}
	return [...hosts];
}

/**
 * What a CTV pasted (a full address on this site, or a path) → the path to link to: "/…" with the query kept except
 * `ref`, no fragment. null = refuse (another site, not a path, too long).
 */
export function linkPath(input: string, hosts: string[]): string | null {
	const text = input.trim();
	if (!text || text.length > 600) return null;
	let url: URL;
	try {
		if (text.startsWith("/")) {
			// "//host/…" and "/\host" are addresses to another site, not paths.
			if (text.startsWith("//") || text.includes("\\")) return null;
			url = new URL(text, "https://site.invalid");
		} else {
			url = new URL(text);
			if (
				!["http:", "https:"].includes(url.protocol) ||
				url.username ||
				url.password ||
				!hosts.includes(url.host.toLowerCase())
			)
				return null;
		}
	} catch {
		return null;
	}
	url.searchParams.delete("ref");
	const path = url.pathname + url.search;
	return path.length <= 512 && safeReturnPath(path) === path ? path : null;
}

/** The two links a CTV shares for one page. */
export function shareLinks(origin: string, code: string, path: string) {
	const base = origin.replace(/\/+$/, "");
	return {
		redirect: `${base}/r/${code}?to=${encodeURIComponent(path)}`,
		direct: `${base}${path}${path.includes("?") ? "&" : "?"}ref=${code}`,
	};
}
