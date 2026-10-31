import {
	parseCspReports,
	reportCsp,
} from "../../../server/security/csp-report";
import { readSmallText } from "../../../server/security/small-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Browsers send these without an Origin we can rely on, so the reporter throttles instead (see csp-report.ts).
export async function POST(request: Request) {
	const text = await readSmallText(request, 16384).catch(() => null);
	if (text) for (const v of parseCspReports(text)) reportCsp(v);
	return new Response(null, {
		status: 204,
		headers: { "Cache-Control": "no-store" },
	});
}
