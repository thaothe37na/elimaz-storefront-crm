import { getVerifiedCustomer } from "../../../../../server/auth/access";
import { affiliateSecret } from "../../../../../server/affiliate/cookie";
import {
	isPortalOp,
	runPortalOp,
} from "../../../../../server/affiliate/portal-api";
import { affiliateClient } from "../../../../../server/crm/affiliate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// CTV forms. The account id sent to the CRM is the verified customer's, never a value from the browser.
export async function POST(
	request: Request,
	context: { params: Promise<{ op: string }> },
) {
	const reply = (status: number, body: unknown) =>
		Response.json(body, {
			status,
			headers: { "Cache-Control": "private, no-store" },
		});
	const { op } = await context.params;
	const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:4175";
	if (!affiliateSecret() || !isPortalOp(op))
		return reply(404, { ok: false, error: "not_found" });
	if (request.headers.get("origin") !== origin)
		return reply(403, { ok: false, error: "origin_not_allowed" });
	const customer = await getVerifiedCustomer(request.headers);
	if (!customer) return reply(401, { ok: false, error: "login_required" });
	const client = affiliateClient();
	if (!client) return reply(503, { ok: false, error: "crm_unavailable" });
	let input: unknown;
	try {
		const text = await request.text();
		if (text.length > 20_000)
			return reply(413, { ok: false, error: "too_large" });
		input = JSON.parse(text);
	} catch {
		return reply(400, { ok: false, error: "invalid_input" });
	}
	const a = await runPortalOp(client, customer.id, op, input, origin);
	return reply(a.status, a.body);
}
