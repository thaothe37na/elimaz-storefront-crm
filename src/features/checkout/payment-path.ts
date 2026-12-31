/** Page behind a payment link staff sent; what follows is a secret token (whoever has it sees the transfer). */
export const PAYMENT_PATH = "/thanh-toan/";
export const isPaymentPath = (path: string) => path.startsWith(PAYMENT_PATH);
/** A path as it may be written to a log or a report: without the token. */
export const hidePaymentToken = (path: string) =>
	path.replace(/(^|\s)\/thanh-toan\/[^/?#\s]+/g, "$1/thanh-toan/…");
