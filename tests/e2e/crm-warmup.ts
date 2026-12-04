// Global setup of playwright.crm.config.ts only: the CRM suites start a fresh `next dev`, which compiles each route on
// its first request (11 s for the home page on GitHub's runner) and each page's browser code on its first visit. The
// first test that crosses several cold routes in a row (register → verify → sign in → /tai-khoan) then runs out of its
// 5 s waits. Opening every route once here, in the suite's own browser engine, before any test, leaves the timing of
// the tests themselves as on a warm server. Reads only; any answer is fine.
import { chromium, webkit } from "@playwright/test";

export default async function warmUp() {
	const origin = process.env.E2E_CRM_ORIGIN;
	if (!origin) return;
	for (const path of [
		"/",
		"/san-pham",
		"/san-pham/khong-co-mau-nay",
		"/danh-muc",
		"/tim-kiem",
		"/gio-hang",
		"/dat-hang",
		"/ket-qua-dat-hang",
		"/don-hang/ELIMAZ-khong-co",
		"/don-hang/ELIMAZ-khong-co/ho-tro",
		"/don-hang/ELIMAZ-khong-co/doi-hang",
		"/yeu-cau/khong-co",
		"/tai-khoan",
		"/tai-khoan/dang-nhap",
		"/tra-cuu",
		"/yeu-thich",
		"/uu-dai",
		"/gop-y",
		"/cam-nang",
		"/cam-nang/khong-co",
		"/thong-tin/giao-hang",
		"/thanh-vien",
		"/quan-tri",
		"/so-do-trang",
		// API routes (each compiles on its first call too; a GET is enough, any status will do).
		"/api/auth/session",
		"/api/engagement/promotions",
		"/api/health",
		"/commerce/v1/categories",
	])
		await fetch(origin + path, { signal: AbortSignal.timeout(120_000) }).catch(
			() => undefined,
		);
	// The browser code of the pages shoppers walk through (compiled on the first visit by a browser).
	const engine = process.env.CRM_E2E_SUITE === "webkit" ? webkit : chromium;
	const browser = await engine.launch();
	try {
		const page = await browser.newPage();
		for (const path of [
			"/",
			"/san-pham",
			"/gio-hang",
			"/dat-hang",
			"/tai-khoan/dang-ky",
			"/tai-khoan/dang-nhap",
			"/tai-khoan/xac-minh",
			"/tai-khoan",
			"/don-hang/ELIMAZ-khong-co",
			"/don-hang/ELIMAZ-khong-co/ho-tro",
			"/yeu-cau/khong-co",
			"/tra-cuu",
			"/thong-tin/giao-hang",
			"/cam-nang",
			"/yeu-thich",
			"/gop-y",
		])
			await page
				.goto(origin + path, { waitUntil: "load", timeout: 120_000 })
				.catch(() => undefined);
	} finally {
		await browser.close();
	}
}
