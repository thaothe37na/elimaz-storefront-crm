import { notifyStaff } from "../notify/telegram";

/**
 * When none of the carriers turned on in the admin can quote a parcel, checkout offers the first carrier that can, so
 * the shopper can still order; staff are told in the Sale group, at most once every 6 hours (owner 11/11).
 */
const GAP = 6 * 3600_000;
export function createCarrierWatch(
	notify: (text: string) => unknown = notifyStaff,
	now: () => number = Date.now,
) {
	let last = -Infinity;
	return (shown?: string) => {
		if (now() - last < GAP) return false;
		last = now();
		void notify(
			[
				"⚠️ Hãng giao hàng đang bật trong admin không báo được phí cho một đơn.",
				shown ? `Trang đặt hàng tạm hiện: ${shown} để khách vẫn đặt được.` : "",
				"Vào admin → Vận hành website → Hãng giao hàng trên web để kiểm tra.",
			]
				.filter(Boolean)
				.join("\n"),
		);
		return true;
	};
}
export const warnCarrierFallback = createCarrierWatch();
