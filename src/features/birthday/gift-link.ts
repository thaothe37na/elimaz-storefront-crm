/**
 * The birthday gift link (…/?qua=SN1A2B3C, sent by Zalo/email): the code is kept in this browser for 30 days and
 * checkout applies it by itself. The code still only works for an order sent to the phone it was given to.
 */
const KEY = "elimaz-gift-v1";
const DAYS_30 = 30 * 86400000;
export const giftCodePattern = /^[A-Z0-9]{4,20}$/;
export function keepGiftCode(raw: string, now = Date.now()) {
	const code = raw.trim().toUpperCase();
	if (!giftCodePattern.test(code)) return false;
	try {
		localStorage.setItem(KEY, JSON.stringify({ code, until: now + DAYS_30 }));
	} catch {
		/* Private mode: the shopper can still type the code. */
	}
	return true;
}
export function readGiftCode(now = Date.now()) {
	try {
		const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
			code?: unknown;
			until?: unknown;
		} | null;
		return v &&
			typeof v.code === "string" &&
			giftCodePattern.test(v.code) &&
			typeof v.until === "number" &&
			v.until > now
			? v.code
			: null;
	} catch {
		return null;
	}
}
export function dropGiftCode() {
	try {
		localStorage.removeItem(KEY);
	} catch {
		/* nothing kept */
	}
}
