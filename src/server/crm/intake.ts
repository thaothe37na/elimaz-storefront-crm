// Web-order pause from the CRM (Task 465, M5-53; CRM Task 456). In crm mode the shop pauses web orders in the CRM;
// the website reads webIntakeStatus ({paused}) before it starts a new order and keeps the answer 5 s, as the contract
// says. It is only a fast "no" for the shopper: the CRM checks again when the order arrives (503 web_orders_paused),
// so a CRM that does not answer here counts as "not paused" and the order goes on its usual way (sent, or queued
// when the CRM is down). Nothing here holds a customer's data.
import type { CrmClient, CrmSchemas } from "./client";

export const INTAKE_TTL_MS = 5_000;

export type CrmIntake = {
	/** Reads webIntakeStatus unless the last answer (or failure) is younger than 5 s. */
	refresh(): Promise<void>;
	/** The last answer: true only when the CRM said paused within the last 5 s. */
	paused(): boolean;
};

export function createCrmIntake(
	client: () => Pick<CrmClient, "get">,
	now: () => number = () => Date.now(),
): CrmIntake {
	let last: { at: number; paused: boolean } | null = null;
	let loading: Promise<void> | null = null;
	const fresh = () => !!last && now() - last.at < INTAKE_TTL_MS;
	return {
		async refresh() {
			if (fresh()) return;
			loading ??= (async () => {
				try {
					const r =
						await client().get<CrmSchemas["WebIntakeStatus"]>(
							"/api/v1/web/intake",
						);
					// Not an answer (CRM down, wrong key, odd body): unknown → not paused; the failure is kept 5 s too so a
					// CRM that is down costs one wait per 5 s, not one per order.
					const paused =
						r.ok && typeof r.data?.paused === "boolean" ? r.data.paused : false;
					if (!(r.ok && typeof r.data?.paused === "boolean"))
						console.warn(
							"[crm] intake status unread",
							r.ok ? "bad_response" : r.kind === "final" ? r.error : r.kind,
						);
					last = { at: now(), paused };
				} catch {
					last = { at: now(), paused: false };
				} finally {
					loading = null;
				}
			})();
			await loading;
		},
		paused: () => fresh() && !!last?.paused,
	};
}
