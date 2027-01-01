import { parseCommerceResponse } from "../commerce/contracts";
import { attachmentSchema } from "./contracts";
export const reasons = {
	CHANGED_MIND: "Thay đổi nhu cầu",
	DUPLICATE: "Đặt trùng đơn",
	ADDRESS_CHANGE: "Cần đổi thông tin nhận hàng",
	SIZE: "Kích cỡ chưa phù hợp",
	QUALITY: "Chất lượng sản phẩm",
	WRONG_ITEM: "Sản phẩm nhận chưa đúng",
	OTHER: "Lý do khác",
};
/** The CRM takes 500 characters with a cancel, the reason's words included (support/service.ts). */
export const CANCEL_MESSAGE_MAX = 400;
/** Per-line exchange reasons (spec 22/Q06), customer words. */
export const exchangeReasons = {
	TOO_SMALL: "Chật",
	TOO_LARGE: "Rộng",
	FIT: "Form/dáng chưa hợp",
	COLOR: "Không thích màu",
	NOT_AS_PICTURED: "Không giống ảnh",
	DEFECT: "Lỗi sản phẩm",
	WRONG_ITEM: "Giao sai sản phẩm",
	OTHER: "Khác",
} as const;
export type ExchangeReason = keyof typeof exchangeReasons;
/** Request-level reason kept for staff filters and older cases. */
export function exchangeRequestReason(lines: ExchangeReason[]) {
	if (lines.includes("WRONG_ITEM")) return "WRONG_ITEM" as const;
	if (lines.includes("DEFECT") || lines.includes("NOT_AS_PICTURED"))
		return "QUALITY" as const;
	if (lines.every((r) => ["TOO_SMALL", "TOO_LARGE", "FIT"].includes(r)))
		return "SIZE" as const;
	return "OTHER" as const;
}
export async function uploadEvidence(orderRef: string, file: File) {
	const result = await fetch(
		"/commerce/v1/orders/" + encodeURIComponent(orderRef) + "/attachments",
		{
			method: "POST",
			headers: { "Content-Type": file.type },
			body: file,
			credentials: "same-origin",
			cache: "no-store",
		},
	);
	return parseCommerceResponse(await result.json(), attachmentSchema);
}
