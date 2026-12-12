/** Engine coupon errors (spec 22/Q03) in customer words. */
export const couponMessages: Record<string, string> = {
	NOT_FOUND: "Mã ưu đãi không đúng hoặc không còn áp dụng.",
	INACTIVE: "Mã ưu đãi không đúng hoặc không còn áp dụng.",
	EXPIRED: "Mã ưu đãi đã hết hạn.",
	NOT_STARTED: "Mã ưu đãi chưa đến thời gian áp dụng.",
	USED_UP: "Mã ưu đãi đã hết lượt sử dụng.",
	MIN_ORDER: "Đơn chưa đạt giá trị tối thiểu để dùng mã này.",
	MAX_ORDER: "Đơn vượt giá trị tối đa áp dụng mã này.",
	NO_ELIGIBLE_ITEMS:
		"Mã không áp dụng cho sản phẩm trong giỏ (kể cả sản phẩm đang ưu đãi).",
	UNAVAILABLE: "Chưa kiểm tra được mã lúc này. Vui lòng thử lại sau.",
	OTHER_PHONE:
		"Mã quà sinh nhật chỉ dùng cho đơn giao tới số điện thoại được tặng mã.",
	// CRM reason zero_discount (Task 433): the code is valid but takes nothing off this order.
	NO_DISCOUNT: "Mã không giảm được cho đơn này.",
	FEATURE_DISABLED: "Hiện chưa áp dụng mã ưu đãi trên website.",
};
export const couponMessage = (code: string) =>
	couponMessages[code] ?? couponMessages.NOT_FOUND;
