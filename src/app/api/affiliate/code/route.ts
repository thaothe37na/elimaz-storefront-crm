import {
	CODE_PATTERN,
	affiliateSecret,
} from "../../../../server/affiliate/cookie";
import {
	affiliateClient,
	webAffiliateResolveCode,
} from "../../../../server/crm/affiliate";
import { clientKey } from "../../../../server/security/client-ip";
import { createRateLimiter } from "../../../../server/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

// Is this typed referral code a live CTV code? valid: true | false | null (no answer: say nothing, never block).
export async function GET(request: Request) {
	const respond = (valid: boolean | null, status = 200) =>
		Response.json(
			{ valid },
			{ status, headers: { "Cache-Control": "no-store" } },
		);
	if (!affiliateSecret()) return new Response(null, { status: 404 });
	if (!limiter.take(clientKey(request.headers))) return respond(null, 429);
	const code = new URL(request.url).searchParams.get("c") ?? "";
	if (!CODE_PATTERN.test(code)) return respond(false);
	const client = affiliateClient();
	const r = client ? await webAffiliateResolveCode(client, code) : null;
	return respond(r ? r.valid : null);
}
