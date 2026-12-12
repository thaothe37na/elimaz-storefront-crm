// Customer feedback through the CRM (Task 465, M5-53; CRM Task 455). In crm mode the /gop-y form goes to
// webSubmitFeedback; staff read and answer it in the CRM. The website keeps each feedback in its own queue
// (feedback.sqlite, server/feedback/store.ts) under one Idempotency-Key until the CRM has it: a lost answer or a CRM
// that is down is sent again later with the same key, so the CRM keeps exactly one row. Nothing here logs the text,
// a name or a contact; only the CRM's error code.
import { type CrmClient, type CrmSchemas, createCrmClient } from "./client";
import { commerceMode, crmSettings } from "./settings";

export type CrmFeedbackBody = CrmSchemas["WebFeedbackRequest"];
export type FeedbackSend =
	| { kind: "sent"; id: string }
	/** The CRM refused this feedback for good (its error code): sending it again cannot help. */
	| { kind: "refused"; error: string }
	/** No decision: keep it and send again with the same key. */
	| { kind: "later"; cause: string; crmDown: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Refusals about the feedback itself. Any other 4xx (wrong or revoked key, missing permission, path not there yet)
 * says nothing about what the shopper wrote: keep it and send again. */
const REFUSALS = new Set(["invalid_input", "idempotency_key_reused"]);

export async function sendFeedback(
	client: Pick<CrmClient, "post">,
	idempotencyKey: string,
	body: CrmFeedbackBody,
): Promise<FeedbackSend> {
	const r = await client.post<CrmSchemas["WebFeedbackResult"]>(
		"/api/v1/web/feedback",
		body,
		{ idempotencyKey },
	);
	if (r.ok)
		return UUID.test(String(r.data?.id ?? ""))
			? { kind: "sent", id: (r.data as { id: string }).id }
			: { kind: "later", cause: "bad_response", crmDown: false };
	if (r.kind === "final" && REFUSALS.has(r.error))
		return { kind: "refused", error: r.error };
	// Timeout, network, busy (503/429): the CRM as a whole. A plain 5xx or another 4xx may be about this row only.
	return {
		kind: "later",
		cause: r.kind === "unreachable" ? r.cause : r.error,
		crmDown:
			r.kind === "retry" ||
			(r.kind === "unreachable" &&
				(r.cause === "timeout" || r.cause.startsWith("network"))),
	};
}

/** The CRM client for feedback in crm mode (server only: holds CRM_SERVICE_KEY); null in any other mode or unset. */
export function crmFeedbackClient(): CrmClient | null {
	if (commerceMode() !== "crm") return null;
	const s = crmSettings();
	return s.crm
		? createCrmClient({ baseUrl: s.crm.apiUrl, serviceKey: s.crm.serviceKey })
		: null;
}
