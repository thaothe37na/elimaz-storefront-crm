// referralRef for an order (CRM WebOrderRequest.referralRef): what the website saw, never a decision. Strings only,
// empty fields left out; nothing at all when there is no cookie and no typed code.
import {
	CODE_PATTERN,
	REF_COOKIE,
	affiliateSecret,
	cookieValue,
	readRef,
} from "./cookie";

export type ReferralRef = Record<string, string>;

export function buildReferralRef(o: {
	cookieHeader?: string | null;
	typedCode?: unknown;
	/** The signed-in buyer's id (set by the server, never typed). */
	accountId?: string;
	secret?: string | null;
}): ReferralRef | undefined {
	const secret = o.secret === undefined ? affiliateSecret() : o.secret;
	if (!secret) return undefined;
	const ref = readRef(cookieValue(o.cookieHeader, REF_COOKIE), secret);
	const typed =
		typeof o.typedCode === "string" ? o.typedCode.trim().toUpperCase() : "";
	const out: ReferralRef = {
		...(ref ? { linkCode: ref.c, clickId: ref.k } : {}),
		...(CODE_PATTERN.test(typed) ? { typedCode: typed } : {}),
	};
	if (!Object.keys(out).length) return undefined;
	if (o.accountId) out.placedByWebAccount = o.accountId;
	return out;
}
