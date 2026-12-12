import type { Page } from "@playwright/test";

// Every CSP violation a page sees, including ones whose error the code swallows (a caught `new Function`), read
// after each page because a navigation resets the window.
export async function watchCsp(page: Page) {
	await page.addInitScript(() => {
		const w = window as unknown as { __csp: string[] };
		w.__csp = [];
		// eval is blocked but expected: zod's caught `new Function` probe (see server/security/csp-report.ts).
		document.addEventListener("securitypolicyviolation", (e) =>
			e.blockedURI === "eval"
				? undefined
				: w.__csp.push(
						`${e.effectiveDirective} ${e.blockedURI} @ ${location.pathname}`,
					),
		);
	});
	const all: string[] = [];
	return {
		all,
		async collect() {
			all.push(
				...(await page.evaluate(
					() => (window as unknown as { __csp?: string[] }).__csp ?? [],
				)),
			);
		},
	};
}
