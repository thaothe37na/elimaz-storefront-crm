// Staff actions in the CRM console API, for e2e that set up data which the CRM owns once COMMERCE_SOURCE=crm (the
// website admin answers 410 moved_to_crm for it, src/server/admin/http.ts). Only in the CRM suite
// (playwright.crm.config.ts): the staff token comes from the CRM's dev Access token server (tools/devaccess of the CRM,
// never in production; CRM_DEVACCESS_TOKEN_URL), as the staff E2E_CRM_STAFF_EMAIL; writes carry the console origin
// (CRM_CONSOLE_ORIGIN) and an Idempotency-Key, as the console sends them. The token is never printed.
import { randomUUID } from "node:crypto";

let token: string | undefined;
async function staffToken() {
	if (token) return token;
	const url = process.env.CRM_DEVACCESS_TOKEN_URL?.trim();
	const email = process.env.E2E_CRM_STAFF_EMAIL?.trim();
	if (!url || !email)
		throw new Error(
			"CRM_DEVACCESS_TOKEN_URL and E2E_CRM_STAFF_EMAIL are needed to act as CRM staff",
		);
	const res = await fetch(`${url}?email=${encodeURIComponent(email)}`);
	if (!res.ok) throw new Error(`CRM token server answered ${res.status}`);
	token = (await res.text()).trim();
	return token;
}

/** One console API call as staff; throws with the CRM's answer when it is not 2xx. */
export async function crmStaff<T = unknown>(
	method: "GET" | "POST" | "PUT",
	path: string,
	body?: unknown,
): Promise<T> {
	const api = (process.env.CRM_API_URL ?? "").replace(/\/+$/, "");
	const headers: Record<string, string> = {
		"Cf-Access-Jwt-Assertion": await staffToken(),
		Accept: "application/json",
	};
	if (method !== "GET") {
		headers.Origin = process.env.CRM_CONSOLE_ORIGIN ?? "http://localhost:4192";
		headers["Idempotency-Key"] = randomUUID().replaceAll("-", "");
		// The CRM's CSRF guard wants a JSON content type on every write, with or without a body.
		headers["Content-Type"] = "application/json";
	}
	const res = await fetch(api + path, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await res.text();
	if (!res.ok)
		throw new Error(
			`CRM ${method} ${path} → ${res.status} ${text.slice(0, 300)}`,
		);
	return (text ? JSON.parse(text) : null) as T;
}
