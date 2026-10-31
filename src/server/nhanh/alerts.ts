import { notifyStaff } from "../notify/telegram";
import type { NhanhStore } from "./store";

// Telegram alerts for problems staff would otherwise only see by opening /quan-tri. Each says something once:
// a sync alert when it starts failing and when it works again, a token alert at most once a day.
type Notify = (text: string) => Promise<unknown>;
const DAY = 86400000;

export function syncOutcome(
	store: NhanhStore,
	error: string,
	notify: Notify = notifyStaff,
) {
	const before = store.getState("lastSyncError") ?? "";
	store.setState("lastSyncError", error);
	if (error && !before)
		void notify(
			`⚠️ Web chưa đồng bộ được với Nhanh (${error}). Web vẫn bán theo dữ liệu lần cuối; xem /quan-tri.`,
		);
	else if (!error && before)
		void notify("✅ Web đã đồng bộ lại được với Nhanh.");
}

export function tokenCheck(
	store: NhanhStore,
	token: { expiredAt: number },
	now = Date.now(),
	notify: Notify = notifyStaff,
) {
	const days = Math.floor((token.expiredAt * 1000 - now) / DAY);
	if (days >= 30) return;
	const today = new Date(now).toISOString().slice(0, 10);
	if (store.getState("tokenAlertDay") === today) return;
	store.setState("tokenAlertDay", today);
	void notify(
		days < 0
			? "⛔ Kết nối Nhanh đã hết hạn hoặc bị gỡ: web ngừng bán. Chủ doanh nghiệp mở /integrations/nhanh/oauth để cấp quyền lại."
			: `⏳ Kết nối Nhanh còn ${days} ngày. Chủ doanh nghiệp mở /integrations/nhanh/oauth để cấp quyền lại trước hạn.`,
	);
}

// A website order deleted in Nhanh: the shopper now sees "đang được đối chiếu" until staff contact them.
export function websiteOrderDeleted(
	appOrderIds: string[],
	notify: Notify = notifyStaff,
) {
	void notify(
		`🗑️ Đơn web ${appOrderIds.join(", ")} đã bị xóa trên Nhanh. Khách đang thấy "Đơn đang được đối chiếu": liên hệ khách và báo kết quả.`,
	);
}

// A Nhanh event the site could not apply (kept with its error in the inbox): at most one alert a day.
export function webhookFailed(
	store: NhanhStore,
	event: string,
	now = Date.now(),
	notify: Notify = notifyStaff,
) {
	const today = new Date(now).toISOString().slice(0, 10);
	if (store.getState("webhookAlertDay") === today) return;
	store.setState("webhookAlertDay", today);
	void notify(
		`⚠️ Web chưa áp dụng được một cập nhật từ Nhanh (${event}). Dữ liệu sẽ tự khớp ở lần đồng bộ sau; nếu lặp lại, xem /quan-tri → Webhook lỗi.`,
	);
}

// Webhook calls with a wrong verify token. A few are noise (scanners); many in a short time suggest the token leaked
// or is being guessed. Counted in memory (a flood never writes to disk); the alert goes out at most once an hour.
const AUTH_FAILURE_LIMIT = 20;
const AUTH_FAILURE_WINDOW_MS = 10 * 60_000;
const AUTH_ALERT_GAP_MS = 3600_000;
let authFailures: number[] = [];
export function webhookAuthFailed(
	store: NhanhStore,
	now = Date.now(),
	notify: Notify = notifyStaff,
) {
	// Keep only the last LIMIT + 1 times: more than LIMIT inside the window is a spike.
	authFailures = [
		...authFailures.filter((at) => at > now - AUTH_FAILURE_WINDOW_MS),
		now,
	].slice(-(AUTH_FAILURE_LIMIT + 1));
	if (authFailures.length <= AUTH_FAILURE_LIMIT) return false;
	if (
		now - Number(store.getState("webhookAuthAlertAt") ?? 0) <
		AUTH_ALERT_GAP_MS
	)
		return false;
	store.setState("webhookAuthAlertAt", String(now));
	void notify(
		`🔐 Có hơn ${AUTH_FAILURE_LIMIT} lần gọi webhook Nhanh sai mã xác thực trong 10 phút. Mã webhook có thể đã lộ: đổi verify token trên open.nhanh.vn và NHANH_WEBHOOK_TOKEN trên máy chủ cùng lúc.`,
	);
	return true;
}
/** Tests only: forget counted failures. */
export function resetWebhookAuthFailures() {
	authFailures = [];
}
