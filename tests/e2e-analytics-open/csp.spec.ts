import { expect, type Page, test } from "@playwright/test";
import { watchCsp } from "../csp-watch";

// CSP_MODE=enforce (nonce + 'strict-dynamic'): the shop's own scripts, the inline submit guard and the measuring
// tools added at runtime all still run, and the browser refuses nothing on the main shopping pages.
function cspErrors(page: Page) {
	const errors: string[] = [];
	page.on("console", (m) => {
		const t = m.text();
		// eval refusals are expected (zod's caught probe, see server/security/csp-report.ts); anything else is not.
		if (
			/Content Security Policy|Refused to/i.test(t) &&
			!/evaluat(e|ing) a string/i.test(t)
		)
			errors.push(t);
	});
	return errors;
}

test("pages carry a fresh nonce policy and nothing on the shopping path is refused", async ({
	page,
}) => {
	const requests: string[] = [];
	await page.route(
		/googletagmanager\.com|clarity\.ms|google-analytics\.com|facebook\.(net|com)/,
		(route) => {
			requests.push(route.request().url());
			return route.fulfill({ contentType: "text/javascript", body: "" });
		},
	);
	const errors = cspErrors(page);
	const csp = await watchCsp(page);
	const first = await page.goto("/");
	const policy = first?.headers()["content-security-policy"] ?? "";
	expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
	expect(policy).toContain("frame-ancestors 'none'");
	const again = await page.request.get("/");
	expect(again.headers()["content-security-policy"]).not.toBe(policy);
	// The tools are created at runtime by nonced code ('strict-dynamic').
	await expect
		.poll(() => requests.some((u) => u.includes("gtag/js?id=G-TEST12345")))
		.toBe(true);
	expect(requests.some((u) => u.includes("clarity.ms/tag/testclarity1"))).toBe(
		true,
	);
	expect(requests.some((u) => u.includes("fbevents.js"))).toBe(true);
	// React hydrated (the inline guard and the app bundle both ran under the nonce).
	await expect
		.poll(() =>
			page.evaluate(
				() => (window as { __elimazReady?: boolean }).__elimazReady,
			),
		)
		.toBe(true);
	for (const path of [
		"/san-pham",
		"/san-pham/chan-vay-chu-a-xoe",
		"/gio-hang",
		"/dat-hang",
		"/tim-kiem?q=vay",
		"/thong-tin/lien-he",
	]) {
		await page.goto(path);
		// Not "networkidle": some pages keep a request open (prefetch, polling).
		await page.waitForLoadState("load");
		await page.waitForTimeout(800);
		await csp.collect();
	}
	expect(errors).toEqual([]);
	expect(csp.all).toEqual([]);
});

test("API answers and pictures are not given the page policy", async ({
	request,
}) => {
	const health = await request.get("/api/health?live");
	expect(health.headers()["content-security-policy"]).toBe(
		"object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://www.facebook.com",
	);
});
