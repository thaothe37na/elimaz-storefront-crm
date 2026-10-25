import { expect, test } from "@playwright/test";

// Owner 2026-10-25: page changes felt slow on phones. Touch screens have no hover, so links that stay on screen
// are prefetched (capped per page view); a tap then opens an already-loaded page.
test.use({
	hasTouch: true,
	isMobile: true,
	viewport: { width: 393, height: 852 },
});

test("touch screens prefetch the product pages on screen, within a budget", async ({
	page,
}) => {
	const prefetched = new Set<string>();
	page.on("request", (r) => {
		const h = r.headers();
		if (h.rsc === "1" && h["next-router-prefetch"] === "1") {
			prefetched.add(new URL(r.url()).pathname);
		}
	});
	await page.goto("/san-pham");
	await expect
		.poll(
			() => [...prefetched].filter((p) => p.startsWith("/san-pham/")).length,
			{
				timeout: 8000,
			},
		)
		.toBeGreaterThan(0);
	// Scrolling the whole list never prefetches more than the budget.
	for (let i = 0; i < 8; i++) {
		await page.evaluate(() => scrollBy(0, 600));
		await page.waitForTimeout(700);
	}
	expect(prefetched.size).toBeLessThanOrEqual(12);
	// The prefetched page opens without asking the server for its content again.
	const target = [...prefetched].find((p) => p.startsWith("/san-pham/"))!;
	await page.evaluate(() => scrollTo(0, 0));
	const fetched: string[] = [];
	page.on("request", (r) => {
		if (r.headers().rsc === "1" && !r.headers()["next-router-prefetch"])
			fetched.push(new URL(r.url()).pathname);
	});
	await page.locator(`a[href^="${target}"]`).first().tap();
	await expect(page).toHaveURL(new RegExp(target));
	expect(fetched.filter((p) => p === target)).toEqual([]);
});
