// Global setup of playwright.crm.config.ts only: the CRM suites start a fresh `next dev`, which compiles each route on
// its first request (11 s for the home page on GitHub's runner). The first test that crosses several cold routes in a
// row (register → verify → sign in → /tai-khoan) then runs out of its 5 s waits. Asking every route once here, before
// any test, leaves the timing of the tests themselves as on a warm server. Reads only; any answer is fine.
export default async function warmUp() {
	const origin = process.env.E2E_CRM_ORIGIN;
	if (!origin) return;
	for (const path of [
		"/",
		"/san-pham",
		"/san-pham/khong-co-mau-nay",
		"/gio-hang",
		"/dat-hang",
		"/tai-khoan",
		"/tai-khoan/dang-nhap",
		"/tai-khoan/dang-ky",
		"/tai-khoan/xac-minh",
		"/tai-khoan/thong-tin",
		"/tra-cuu",
		"/yeu-thich",
		"/uu-dai",
		"/gop-y",
		// API routes (each compiles on its first call too; a GET is enough, any status will do).
		"/api/auth/session",
		"/api/engagement/promotions",
		"/api/health",
		"/commerce/v1/categories",
	])
		await fetch(origin + path, { signal: AbortSignal.timeout(120_000) }).catch(
			() => undefined,
		);
}
