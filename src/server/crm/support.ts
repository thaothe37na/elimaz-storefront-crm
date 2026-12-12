// Order requests through the CRM (Task 213, M5-30): photos to webUploadRequestFile, requests to webCreateRequest,
// the customer's view (staff messages they may see) from webListRequests, the customer's answer (webReplyRequest) and
// withdrawal (webCancelRequest). The cancel form goes to webCancelOrder (orders.ts, Task 196 QĐ18). Only the website's
// own request shape (features/support/contracts) leaves this file; nothing here logs a message, name or phone.
import {
	exchangeLineReason,
	reasonSchema,
	type ServiceRequest,
} from "../../features/support/contracts";
import type { CrmClient, CrmResult, CrmSchemas } from "./client";
import { resendWhileBusy } from "./busy";
import { CRM_VARIANT_PREFIX } from "./mapping";

export type CrmRequest = CrmSchemas["WebCustomerRequest"];
export type CrmRequestList = CrmSchemas["WebCustomerRequestList"];
export type CrmCreateRequestBody = CrmSchemas["WebCreateRequestBody"];

/** A CRM write as the support service needs it: done, refused for good (the CRM's error code), or no answer. */
export type CrmWrite<T> =
	| { kind: "ok"; data: T }
	| { kind: "refused"; error: string; status: number }
	| { kind: "later"; cause: string };

function write<T>(r: CrmResult<T>): CrmWrite<T> {
	if (r.ok)
		return r.data === undefined
			? { kind: "later", cause: "empty" }
			: { kind: "ok", data: r.data };
	// Wrong or revoked key, missing permission, an order the CRM does not have yet (still in the website's queue):
	// nothing the shopper did — "try again later", never "your input is wrong".
	if (r.kind === "final" && [401, 403, 404].includes(r.status))
		return { kind: "later", cause: r.error };
	if (r.kind === "final")
		return { kind: "refused", error: r.error, status: r.status };
	// 429 too_fast (more than 5 requests for one order in 24 h) is the CRM's answer, not "busy".
	if (r.kind === "retry" && r.error === "too_fast")
		return { kind: "refused", error: r.error, status: 429 };
	return { kind: "later", cause: r.kind === "retry" ? r.error : r.cause };
}

const orderPath = (externalRef: string) =>
	`/api/v1/web/orders/${encodeURIComponent(externalRef)}`;

/** One customer photo (already re-encoded to WebP by the website). Same key → the CRM answers the same fileId. */
export async function uploadRequestFile(
	client: CrmClient,
	bytes: Uint8Array<ArrayBuffer>,
	idempotencyKey: string,
): Promise<CrmWrite<{ fileId: string }>> {
	const r = write(
		await resendWhileBusy(() =>
			client.postBytes<CrmSchemas["WebRequestFile"]>(
				"/api/v1/web/files",
				bytes,
				"image/webp",
				{ idempotencyKey },
			),
		),
	);
	if (r.kind === "ok" && !UUID.test(String(r.data.fileId ?? "")))
		return { kind: "later", cause: "bad_response" };
	return r;
}

export async function createRequest(
	client: CrmClient,
	externalRef: string,
	body: CrmCreateRequestBody,
	idempotencyKey: string,
): Promise<CrmWrite<CrmSchemas["WebRequestRef"]>> {
	const r = write(
		await resendWhileBusy(() =>
			client.post<CrmSchemas["WebRequestRef"]>(
				`${orderPath(externalRef)}/requests`,
				body,
				{ idempotencyKey },
			),
		),
	);
	if (r.kind === "ok" && (typeof r.data.ref !== "string" || !r.data.ref))
		return { kind: "later", cause: "bad_response" };
	return r;
}

/** The order's requests as the customer may see them; null = the CRM did not answer (or not with a list). */
export async function listRequests(
	client: CrmClient,
	externalRef: string,
): Promise<
	| { kind: "ok"; list: CrmRequestList }
	| { kind: "refused"; status: number }
	| { kind: "later" }
> {
	const r = await client.get<CrmRequestList>(
		`${orderPath(externalRef)}/requests`,
	);
	if (r.ok)
		return Array.isArray(r.data?.items)
			? { kind: "ok", list: r.data }
			: { kind: "later" };
	if (r.kind === "final") return { kind: "refused", status: r.status };
	return { kind: "later" };
}

export async function replyRequest(
	client: CrmClient,
	externalRef: string,
	ref: string,
	message: string,
	idempotencyKey: string,
) {
	return write(
		await resendWhileBusy(() =>
			client.post<CrmSchemas["WebRequestRef"]>(
				`${orderPath(externalRef)}/requests/${encodeURIComponent(ref)}/messages`,
				{ message },
				{ idempotencyKey },
			),
		),
	);
}

export async function withdrawRequest(
	client: CrmClient,
	externalRef: string,
	ref: string,
	idempotencyKey: string,
) {
	return write(
		await resendWhileBusy(() =>
			client.post<CrmSchemas["WebRequestRef"]>(
				`${orderPath(externalRef)}/requests/${encodeURIComponent(ref)}/cancel`,
				{},
				{ idempotencyKey },
			),
		),
	);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Website variant id ("crm-<uuid>") → CRM variant id; anything else → null. */
export function crmVariant(variantId: string): string | null {
	if (!variantId.startsWith(CRM_VARIANT_PREFIX)) return null;
	const id = variantId.slice(CRM_VARIANT_PREFIX.length);
	return UUID.test(id) ? id : null;
}

type RequestInput = {
	type: "CANCEL" | "EXCHANGE" | "QUESTION";
	reason: string;
	message: string;
	items: {
		variantId: string;
		quantity: number;
		reason?: string;
		wantVariantId?: string;
		note?: string;
	}[];
	conditionConfirmed?: true;
};

/** The website form (already checked by the support service) → webCreateRequest; null when a variant is not a CRM one. */
export function toCrmRequest(
	input: RequestInput,
	fileIds: string[],
): CrmCreateRequestBody | null {
	const lines: NonNullable<CrmCreateRequestBody["lines"]> = [];
	for (const item of input.items) {
		const variantId = crmVariant(item.variantId);
		const want = item.wantVariantId ? crmVariant(item.wantVariantId) : null;
		if (!variantId || (item.wantVariantId && !want)) return null;
		lines.push({
			variantId,
			qty: item.quantity,
			// The CRM needs a reason on every line; the website asks one only on exchanges (a question about an item is
			// "OTHER").
			reason: (item.reason ?? "OTHER") as CrmSchemas["OrderRequestLineReason"],
			...(want ? { wantVariantId: want } : {}),
			...(item.note ? { note: item.note } : {}),
		});
	}
	return {
		kind: input.type === "EXCHANGE" ? "exchange" : "question",
		reason: input.reason,
		message: input.message,
		...(lines.length ? { lines } : {}),
		...(fileIds.length ? { fileIds } : {}),
		...(input.conditionConfirmed ? { conditionConfirmed: true } : {}),
	};
}

const STATE: Record<CrmSchemas["OrderRequestStatus"], ServiceRequest["state"]> =
	{
		received: "RECEIVED",
		in_review: "IN_REVIEW",
		needs_info: "NEEDS_INFO",
		confirmed: "CONFIRMED",
		items_received: "ITEMS_RECEIVED",
		resolved: "RESOLVED",
		rejected: "REJECTED",
		cancelled: "CANCELLED",
	};
export const stateOf = (s: string): ServiceRequest["state"] | null =>
	STATE[s as CrmSchemas["OrderRequestStatus"]] ?? null;

const iso = (s: string | undefined) => {
	const t = s ? Date.parse(s) : NaN;
	return Number.isNaN(t) ? null : new Date(t).toISOString();
};

/**
 * A CRM request → the website's request (strict schema of features/support/contracts). "return" requests (staff
 * only; the website has no return form or wording) and rows that do not read are left out (null).
 */
export function mapCrmRequest(
	r: CrmRequest,
	orderRef: string,
	attachments: ServiceRequest["attachments"],
): ServiceRequest | null {
	const type =
		r.kind === "cancel"
			? "CANCEL"
			: r.kind === "exchange"
				? "EXCHANGE"
				: r.kind === "question"
					? "QUESTION"
					: null;
	const state = stateOf(r.status);
	const createdAt = iso(r.createdAt);
	const updatedAt = iso(r.updatedAt) ?? createdAt;
	if (!type || !state || !createdAt || !updatedAt || typeof r.ref !== "string")
		return null;
	const reason = reasonSchema.safeParse(r.reason);
	const deadline = iso(r.shipBack?.deadline);
	const replies: ServiceRequest["replies"] = [];
	for (const m of r.messages ?? []) {
		const at = iso(m.createdAt);
		if (!at || !UUID.test(m.id) || typeof m.body !== "string") continue;
		replies.push({
			ref: m.id,
			message: m.body,
			createdAt: at,
			from: m.from === "customer" ? "customer" : "staff",
		});
	}
	const outcome = {
		...(r.outcome?.trackingCode
			? { trackingCode: r.outcome.trackingCode }
			: {}),
		...(r.outcome?.reason ? { reason: r.outcome.reason } : {}),
	};
	return {
		ref: r.ref,
		orderRef,
		type,
		reason: reason.success ? reason.data : "OTHER",
		message: typeof r.message === "string" ? r.message : "",
		items: (r.lines ?? []).flatMap((l) => {
			if (!UUID.test(l.variantId) || !Number.isInteger(l.qty) || l.qty < 1)
				return [];
			const lineReason = exchangeLineReason.safeParse(l.reason);
			return [
				{
					variantId: CRM_VARIANT_PREFIX + l.variantId,
					quantity: l.qty,
					...(type === "EXCHANGE" && lineReason.success
						? { reason: lineReason.data }
						: {}),
					...(type === "EXCHANGE" && l.wantVariantId
						? { wantVariantId: CRM_VARIANT_PREFIX + l.wantVariantId }
						: {}),
					...(type === "EXCHANGE" && l.note ? { note: l.note } : {}),
				},
			];
		}),
		state,
		...(r.shipBack && deadline
			? {
					shipBack: {
						address: r.shipBack.address,
						packageCode: r.shipBack.packageCode,
						deadline,
					},
				}
			: {}),
		...(Object.keys(outcome).length ? { outcome } : {}),
		createdAt,
		updatedAt,
		attachments,
		replies,
	};
}

/**
 * A CRM refusal of a request write → the website's error (code, status) the forms already explain. Unknown codes are
 * INVALID_INPUT; the CRM's code is logged by the caller, never the customer's text.
 */
export function requestErrorOf(error: string): {
	code: string;
	status: number;
} {
	switch (error) {
		case "window_closed":
		case "request_not_allowed":
		case "qty_exceeded":
		case "duplicate_open":
		case "cannot_cancel":
			return { code: "NOT_ELIGIBLE", status: 409 };
		case "photo_required":
			return { code: "PHOTO_REQUIRED", status: 400 };
		case "too_many_files":
		case "file_not_found":
		case "file_rejected":
		case "file_type_not_allowed":
			return { code: "INVALID_ATTACHMENT", status: 400 };
		case "body_too_large":
			return { code: "ATTACHMENT_TOO_LARGE", status: 413 };
		case "too_fast":
			return { code: "RATE_LIMITED", status: 429 };
		case "not_found":
			return { code: "NOT_FOUND", status: 404 };
		default:
			return { code: "INVALID_INPUT", status: 400 };
	}
}

/** Days between delivery and the CRM's exchange deadline (its exchangeWindowDays); null when it cannot be read. */
export function windowDaysOf(deliveredAt?: string, until?: string) {
	const a = deliveredAt ? Date.parse(deliveredAt) : NaN;
	const b = until ? Date.parse(until) : NaN;
	if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return null;
	const days = Math.round((b - a) / 86_400_000);
	return days > 0 ? days : null;
}
