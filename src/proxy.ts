import { type NextRequest, NextResponse } from "next/server";
import { buildCsp, cspMode } from "./server/security/csp";

// A fresh nonce per page request: Next reads it from the request's Content-Security-Policy header and puts it on its
// own scripts; the layout reads x-nonce for its inline guard. The browser gets the policy as enforcing or
// report-only depending on CSP_MODE (see server/security/csp.ts).
export function proxy(request: NextRequest) {
	const mode = cspMode();
	if (mode === "off") return NextResponse.next();
	const nonce = Buffer.from(
		crypto.getRandomValues(new Uint8Array(16)),
	).toString("base64");
	const policy = buildCsp(nonce, {
		dev: process.env.NODE_ENV === "development",
		reportOnly: mode === "report",
	});
	const requestHeaders = new Headers(request.headers);
	requestHeaders.set("x-nonce", nonce);
	requestHeaders.set("Content-Security-Policy", policy);
	const response = NextResponse.next({ request: { headers: requestHeaders } });
	response.headers.set(
		mode === "enforce"
			? "Content-Security-Policy"
			: "Content-Security-Policy-Report-Only",
		policy,
	);
	response.headers.set("Reporting-Endpoints", 'csp="/api/csp-report"');
	return response;
}

export const config = {
	matcher: [
		{
			// Pages only: not API routes, Nhanh integrations, Next assets, optimized or stored pictures, or files.
			source:
				"/((?!api/|integrations/|commerce/|_next/static|_next/image|anh-banner/|anh-mau/|media/|icons/|contracts/|favicon|icon|apple-icon|manifest|robots|sitemap|opengraph-image|\\.well-known/).*)",
			missing: [
				{ type: "header", key: "next-router-prefetch" },
				{ type: "header", key: "purpose", value: "prefetch" },
			],
		},
	],
};
