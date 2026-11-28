// The CRM's public file server (Task 464; Task 211 «Việc phát hiện thêm»): product photos, look photos and banner
// pictures of the CRM (FILES_PUBLIC_BASE_URL on the CRM) are loaded from it when COMMERCE_SOURCE=crm. next.config.ts
// lets next/image fetch from it (remotePatterns, read at build time) and the page CSP allows it in img-src (banner
// pictures are a plain <picture>). Unset or not an https origin → nothing is added (the fixture path is unchanged).
// No imports: next.config.ts loads this file.

/** CRM_FILES_ORIGIN as `https://host[:port]`, or null when unset or not a bare https origin. */
export function crmFilesOrigin(
	env: Record<string, string | undefined> = process.env,
): URL | null {
	const raw = env.CRM_FILES_ORIGIN?.trim();
	if (!raw) return null;
	try {
		const url = new URL(raw);
		if (
			url.protocol !== "https:" ||
			url.username ||
			url.password ||
			url.search ||
			url.hash ||
			(url.pathname !== "/" && url.pathname !== "")
		)
			return null;
		return new URL(url.origin);
	} catch {
		return null;
	}
}
