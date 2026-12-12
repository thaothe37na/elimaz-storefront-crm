import { notifyStaff } from "../notify/telegram";
import type { Look, LookExplained, LookHidden } from "./rules";

/** Where staff fix a hidden look: the website admin, or the CRM once the website reads looks from it (Task 464). */
export const LOOK_FIX_ADMIN =
	"Vào admin → Bộ phối trang chủ để đổi món hoặc tắt bộ phối này.";
export const LOOK_FIX_CRM =
	"Vào CRM → Website → Bộ phối để đổi món hoặc tắt bộ phối này.";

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
		looks: Pick<Look, "id" | "name">[],
		explained: LookExplained[],
		productName: (id: string) => string | undefined,
		fix: string = LOOK_FIX_ADMIN,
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
				fix,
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
