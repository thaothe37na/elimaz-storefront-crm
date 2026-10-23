/**
 * "Tôi là con người" check (Cloudflare Turnstile, owner request 2026-10-24). The browser gets a token from the
 * Turnstile widget — shown only when Cloudflare is unsure about the visitor — and sends it in the
 * x-captcha-response header (the same header the better-auth captcha plugin reads). Off until both
 * TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are configured (local, e2e), so nothing changes before that.
 */
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const configured = () => {
	const site = process.env.TURNSTILE_SITE_KEY?.trim(),
		secret = process.env.TURNSTILE_SECRET_KEY?.trim();
	// Both keys or neither: with only the secret the server would demand tokens the page cannot produce (every
	// order blocked); a "site key" equal to the secret would publish the secret in the HTML.
	return site && secret && site !== secret ? { site, secret } : undefined;
};
export const turnstileSecret = () => configured()?.secret;
export const turnstileSiteKey = () => configured()?.site;

export async function verifyHuman(
	request: Request,
	fetchImpl: typeof fetch = fetch,
	secret = turnstileSecret(),
) {
	if (!secret) return true;
	const token = request.headers.get("x-captcha-response");
	if (!token || token.length > 2048) return false;
	const ip = request.headers.get("cf-connecting-ip") ?? undefined;
	try {
		const response = await fetchImpl(SITEVERIFY, {
			method: "POST",
			body: new URLSearchParams({
				secret,
				response: token,
				...(ip ? { remoteip: ip } : {}),
			}),
			signal: AbortSignal.timeout(8000),
		});
		const result = (await response.json()) as { success?: unknown };
		return result.success === true;
	} catch {
		// Fail closed: a check that could not run does not let the request through.
		return false;
	}
}
