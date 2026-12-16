import { type NextRequest, NextResponse } from "next/server";
import {
	movedCategorySearch,
	movedProductPath,
} from "./server/crm/legacy-redirect";
import { CODE_PATTERN, affiliateSecret } from "./server/affiliate/cookie";
import { buildCsp, cspMode } from "./server/security/csp";

// A fresh nonce per page request: Next reads it from the request's Content-Security-Policy header and puts it on its
// own scripts; the layout reads x-nonce for its inline guard. The browser gets the policy as enforcing or
// report-only depending on CSP_MODE (see server/security/csp.ts).
export function proxy(request: NextRequest) {
	// CTV link in the page address (?ref=CODE, only with AFFILIATE_ENABLED): hand over to /r/CODE, which records the click
	// and sets the cookie, then lands on this same address without ref. Off: the parameter is ignored as before.
	const ref = request.nextUrl.searchParams.get("ref");
	if (
		ref !== null &&
		(request.method === "GET" || request.method === "HEAD") &&
		!request.nextUrl.pathname.startsWith("/r/") &&
		affiliateSecret()
	) {
		const clean = request.nextUrl.clone();
		clean.searchParams.delete("ref");
		if (!CODE_PATTERN.test(ref)) return NextResponse.redirect(clean, 302);
		const url = request.nextUrl.clone();
		url.pathname = `/r/${ref}`;
		url.search = "";
		url.searchParams.set("to", clean.pathname + clean.search);
		return NextResponse.redirect(url, 302);
	}
	// CRM mode (Task 215): an old product URL (before the CRM) moves for good to the same model's CRM page, query kept.
	const moved = movedProductPath(request.nextUrl.pathname);
	if (moved) {
		const url = request.nextUrl.clone();
		url.pathname = moved;
		return NextResponse.redirect(url, 301);
	}
	// CRM mode (Task 215b): an old category listing (before the CRM) moves to the CRM category, every other parameter kept.
	const search = movedCategorySearch(
		request.nextUrl.pathname,
		request.nextUrl.searchParams,
	);
	if (search) {
		const url = request.nextUrl.clone();
		url.search = `?${search.toString()}`;
		return NextResponse.redirect(url, 301);
	}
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
			// Pages only: not API routes, Next assets, optimized or stored pictures, or files.
			source:
				"/((?!api/|commerce/|_next/static|_next/image|anh-banner/|anh-mau/|media/|icons/|contracts/|favicon|icon|apple-icon|manifest|robots|sitemap|opengraph-image|\\.well-known/).*)",
			missing: [
				{ type: "header", key: "next-router-prefetch" },
				{ type: "header", key: "purpose", value: "prefetch" },
			],
		},
	],
};
