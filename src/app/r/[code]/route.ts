import { handleReferral } from "../../../server/affiliate/click";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /r/CODE?to=/path : record the click, set the cookie, 302 to `to` (or "/"). Never a page.
export async function GET(
	request: Request,
	context: { params: Promise<{ code: string }> },
) {
	const { code } = await context.params;
	return handleReferral(
		request,
		code,
		new URL(request.url).searchParams.get("to"),
	);
}
