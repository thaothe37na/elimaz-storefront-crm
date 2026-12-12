/** "573.300 ₫": the one price format of the site, usable on the server and in the browser. */
export const money = (amount: number) =>
	new Intl.NumberFormat("vi-VN", {
		style: "currency",
		currency: "VND",
		maximumFractionDigits: 0,
	}).format(amount);
