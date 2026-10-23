import { z } from "zod";

export const deliveryEstimateSchema = z
	.object({
		minDays: z.number().int().positive(),
		maxDays: z.number().int().positive(),
	})
	.nullable();
export type DeliveryEstimate = z.infer<typeof deliveryEstimateSchema>;

const dayFormat = new Intl.DateTimeFormat("vi-VN", {
	weekday: "long",
	day: "numeric",
	month: "numeric",
	timeZone: "Asia/Ho_Chi_Minh",
});
function day(date: Date) {
	const parts = dayFormat.formatToParts(date);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	// "Thứ Năm 29/10", "Chủ nhật 1/11"
	return `${get("weekday").replace("Chủ Nhật", "Chủ nhật")} ${get("day")}/${get("month")}`;
}

/** "Thứ Năm 29/10 – Thứ Hai 2/11": today (Vietnam time) plus the typical and the longer delivery time. */
export function deliveryRange(
	estimate: NonNullable<DeliveryEstimate>,
	now = new Date(),
) {
	const at = (days: number) => new Date(now.getTime() + days * 86_400_000);
	return `${day(at(estimate.minDays))} – ${day(at(estimate.maxDays))}`;
}
