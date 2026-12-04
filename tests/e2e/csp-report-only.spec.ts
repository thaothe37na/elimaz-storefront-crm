import { expect, test } from "@playwright/test";
import { watchCsp } from "../csp-watch";
import { productPath } from "./fixture-ids";

// Default CSP_MODE=report: the nonce policy is sent report-only, and the main shopping path triggers no report
// (a report here would become a blocked feature the day CSP_MODE=enforce is set).
test("report-only policy on pages, and no violation on the shopping path", async ({
	page,
}) => {
	const csp = await watchCsp(page);
	const res = await page.goto("/");
	const headers = res?.headers() ?? {};
	expect(headers["content-security-policy-report-only"]).toMatch(
		/'nonce-[^']+' 'strict-dynamic'/,
	);
	expect(headers["content-security-policy-report-only"]).not.toContain(
		"upgrade-insecure-requests",
	);
	expect(headers["content-security-policy"]).toBe(
		"object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://www.facebook.com",
	);
	await page.waitForTimeout(800);
	await csp.collect();
	for (const path of [
		"/san-pham",
		productPath("chan-vay-chu-a-xoe"),
		"/gio-hang",
		"/dat-hang",
		"/tra-cuu",
	]) {
		await page.goto(path);
		// Not "networkidle": some pages keep a request open (prefetch, polling).
		await page.waitForLoadState("load");
		await page.waitForTimeout(800);
		await csp.collect();
	}
	expect(csp.all).toEqual([]);
});
