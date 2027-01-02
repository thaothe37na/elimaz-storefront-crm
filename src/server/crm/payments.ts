// Bank transfer by VietQR (CRM plan "thanh toán trực tuyến"): the transfer of a website order, and the link staff send
// a shopper. The website only repeats what the CRM says (amount, code, QR text, state); it never decides that money
// arrived, and keeps no bank details. A link's token opens the payment page to whoever has it: it is never logged.
import type { CrmClient, CrmSchemas } from "./client";

export type CrmPayment = CrmSchemas["WebOrderPayment"];
/** closedReason "paid" (the order got its money another way) is newer than the generated contract. */
export type CrmPaymentLink = Omit<
	CrmSchemas["WebPaymentLink"],
	"closedReason"
> & { closedReason?: "shipped" | "paid" };

const STATES: readonly string[] = ["pending", "paid", "expired", "cancelled"];
/**
 * While there is something to pay, everything needed to pay it is there; anything less is treated as no answer. Once
 * a link is over the CRM leaves the QR and the account empty on purpose.
 */
const usable = (p: CrmPayment | undefined): p is CrmPayment =>
	!!p &&
	STATES.includes(p.status) &&
	Number.isSafeInteger(p.amount) &&
	p.amount > 0 &&
	[p.transferCode, p.qrPayload, p.accountNumber].every(
		(s) => typeof s === "string" && (!!s || p.status !== "pending"),
	) &&
	!Number.isNaN(Date.parse(p.expiresAt));

export type PaymentAnswer<T> =
	| { kind: "ok"; value: T }
	| { kind: "none" }
	| { kind: "unanswered" };

/** The latest transfer of an order; "none" = the order has none (cash on delivery, or nothing to pay). */
export async function orderPayment(
	client: CrmClient,
	externalRef: string,
): Promise<PaymentAnswer<CrmPayment>> {
	const r = await client.get<CrmPayment>(
		`/api/v1/web/orders/${encodeURIComponent(externalRef)}/payment`,
	);
	if (r.ok)
		return usable(r.data)
			? { kind: "ok", value: r.data }
			: { kind: "unanswered" };
	return r.kind === "final" && r.status === 404
		? { kind: "none" }
		: { kind: "unanswered" };
}

const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;
/** What a staff link opens; "none" = wrong or cancelled (or not a token at all: the CRM is not asked). */
export async function paymentLink(
	client: CrmClient,
	token: unknown,
): Promise<PaymentAnswer<CrmPaymentLink>> {
	if (typeof token !== "string" || !TOKEN.test(token)) return { kind: "none" };
	const r = await client.get<CrmPaymentLink>(
		`/api/v1/web/payment-links/${token}`,
	);
	if (r.ok)
		return r.data?.orderCode && usable(r.data.payment)
			? { kind: "ok", value: r.data }
			: { kind: "unanswered" };
	return r.kind === "final" && r.status === 404
		? { kind: "none" }
		: { kind: "unanswered" };
}
