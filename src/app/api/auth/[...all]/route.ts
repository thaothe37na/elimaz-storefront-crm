import { getCustomerAuth } from "../../../../server/auth/config";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handler(request: Request) {
	try {
		return await (await getCustomerAuth()).handle(request);
	} catch {
		return Response.json(
			{ code: "AUTH_UNAVAILABLE", message: "AUTH_UNAVAILABLE" },
			{
				status: 503,
				headers: {
					"Cache-Control": "private, no-store",
					"Referrer-Policy": "no-referrer",
				},
			},
		);
	}
}

export { handler as GET, handler as POST };
