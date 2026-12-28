import { currentSite } from "../../../server/site/current";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// RFC 9116 security.txt, served at /.well-known/security.txt (rewrite in next.config): where to report a security
// problem. SITE_SECURITY_EMAIL, else the shop's SITE_EMAIL; neither set = 404 rather than an empty contact.
export function GET() {
	const email =
		process.env.SITE_SECURITY_EMAIL?.trim() || currentSite().business.email;
	if (!email) return new Response("Not found", { status: 404 });
	const base = (process.env.SITE_URL || process.env.APP_ORIGIN || "").replace(
		/\/$/,
		"",
	);
	// Renewed on every request: the file always states a date about a year ahead, as the RFC asks.
	const expires = new Date(Date.now() + 360 * 86400_000)
		.toISOString()
		.replace(/\.\d+Z$/, "Z");
	const lines = [
		`Contact: mailto:${email}`,
		`Expires: ${expires}`,
		"Preferred-Languages: vi, en",
		...(base ? [`Canonical: ${base}/.well-known/security.txt`] : []),
	];
	return new Response(`${lines.join("\n")}\n`, {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=86400",
		},
	});
}
