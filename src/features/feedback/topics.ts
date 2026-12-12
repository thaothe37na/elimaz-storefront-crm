/** Feedback topics: the key sent to the server and the label on the form (owner 05/11). */
export const FEEDBACK_TOPICS = [
	["product", "Sản phẩm"],
	["delivery", "Giao hàng"],
	["website", "Trang web"],
	["service", "Tư vấn, chăm sóc"],
	["other", "Khác"],
] as const;

/** A topic from a link (?chu-de=), or the default "Sản phẩm" when it is missing or unknown. */
export function feedbackTopic(value: string | undefined): string {
	return FEEDBACK_TOPICS.some(([key]) => key === value)
		? (value as string)
		: "product";
}
