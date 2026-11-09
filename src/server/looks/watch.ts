import { notifyStaff } from "../notify/telegram";
import type { Look, LookExplained, LookHidden } from "./rules";

/**
 * Owner 09/11/2026: "Hôm nay mặc gì?" vanished from the home page and nobody knew: the page still worked, one section
 * was simply missing. A look staff turned on that the home page hides (a piece not on sale, sold out, its photo gone)
 * is told to the Sale group on Telegram, once per look and reason every 12 hours. Looks staff turned off, scheduled
 * for later or ended are hidden on purpose and stay quiet.
 */
const GAP = 12 * 60 * 60 * 1000;
const WHY: Partial<Record<LookHidden, string>> = {
	"product-missing": "có món không còn bán trên website",
	"sold-out": "có món đã hết hàng",
	"photo-missing": "ảnh của bộ phối không còn trong ảnh sản phẩm",
};

export function createLookWatch(
	notify: (text: string) => unknown = notifyStaff,
	now: () => number = Date.now,
) {
	const lastSent = new Map<string, number>();
	return function watch(
		looks: Look[],
		explained: LookExplained[],
		productName: (id: string) => string | undefined,
	): string[] {
		const sent: string[] = [];
		for (const e of explained) {
			const why = e.hidden && WHY[e.hidden];
			if (!why) continue;
			const key = `${e.id}|${e.hidden}|${e.productId ?? ""}`;
			const last = lastSent.get(key);
			if (last !== undefined && now() - last < GAP) continue;
			lastSent.set(key, now());
			const look = looks.find((l) => l.id === e.id);
			const piece = e.productId
				? (productName(e.productId) ?? e.productId)
				: "";
			const text = [
				`⚠️ Bộ phối trang chủ "${look?.name ?? e.id}" đang bị ẩn khỏi trang chủ: ${why}.`,
				piece ? `Món: ${piece}` : "",
				"Vào admin → Bộ phối trang chủ để đổi món hoặc tắt bộ phối này.",
			]
				.filter(Boolean)
				.join("\n");
			void notify(text);
			sent.push(text);
		}
		return sent;
	};
}

/** One watcher per server process. */
export const watchLooks = createLookWatch();
