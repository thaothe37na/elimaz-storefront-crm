/**
 * "Tiền hàng" of an order: its lines as they are listed. What it is above `merchandiseTotal` is the order's discount
 * ("Giảm giá"), so the rows always add up to the total.
 */
export const goodsTotal = (order: {
	lines: { lineTotal: number }[];
	merchandiseTotal: number;
}) =>
	Math.max(
		order.merchandiseTotal,
		order.lines.reduce((sum, line) => sum + line.lineTotal, 0),
	);
