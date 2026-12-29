// Loaded into the web server by playwright.email.config.ts: mail to Resend is written to MAIL_LOG instead of being sent.
const { appendFileSync } = require("node:fs");
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
	const url = String(input?.url ?? input);
	if (!url.startsWith("https://api.resend.com/")) return real(input, init);
	const auth = new Headers(init?.headers).get("authorization");
	appendFileSync(
		process.env.MAIL_LOG,
		`${JSON.stringify({ url, auth, ...JSON.parse(init.body) })}\n`,
	);
	return Response.json({ id: "thu" });
};
