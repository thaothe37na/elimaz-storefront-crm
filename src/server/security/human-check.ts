/**
 * "Tôi là con người" check (Cloudflare Turnstile, owner request 2026-10-24). The browser gets a token from the
 * Turnstile widget — shown only when Cloudflare is unsure about the visitor — and sends it in the
 * x-captcha-response header (the same header the better-auth captcha plugin reads). Off while
 * TURNSTILE_SECRET_KEY is unset (local, e2e), so nothing changes until the keys are configured.
 */
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const turnstileSecret = () =>
	process.env.TURNSTILE_SECRET_KEY?.trim() || undefined;
export const turnstileSiteKey = () =>
	process.env.TURNSTILE_SITE_KEY?.trim() || undefined;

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
