import { expect, type Page, test } from "@playwright/test";

// Owner 06/11/2026 approved four corner sizes (mockup "góc bo 4 cỡ + chữ tối thiểu 12px", DESIGN.md §3): 2px controls
// and small photos, 8px info boxes, 14px cards, round. This catches any new radius on the main shopper pages, and the
// four labels the same mockup raised to 12px.
const SCALE = new Set(["0px", "2px", "8px", "14px"]);

async function offScale(page: Page) {
	await page.evaluate(async () => {
		for (let y = 0; y < document.body.scrollHeight; y += 700) {
			scrollTo(0, y);
			await new Promise((r) => setTimeout(r, 40));
		}
		scrollTo(0, 0);
	});
	return page.evaluate(
		(scale) => {
			const ok = new Set(scale);
			const found = new Set<string>();
			for (const e of document.querySelectorAll("body *")) {
				const cs = getComputedStyle(e);
				const r = e.getBoundingClientRect();
				if (cs.display === "none" || !r.width) continue;
				for (const k of ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]) {
					const v = cs.getPropertyValue(
						`border-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).slice(1)}-radius`,
					);
					if (ok.has(v) || v.includes("%") || Number.parseFloat(v) >= 99)
						continue;
					// A radius of half the box or more already draws a full round end: that is "round".
					if (Number.parseFloat(v) >= Math.min(r.width, r.height) / 2) continue;
					found.add(
						`${e.tagName.toLowerCase()}.${[...e.classList].join(".")} ${v}`,
					);
				}
			}
			return [...found];
		},
		[...SCALE],
	);
}

for (const width of [390, 1512]) {
	test(`corners stay on the 2/8/14/round scale at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		const pages = ["/", "/san-pham", "/gio-hang", "/yeu-thich"];
		await page.goto("/san-pham");
		const product = await page
			.locator('a[href^="/san-pham/"]')
			.first()
			.getAttribute("href");
		if (product) pages.push(product);
		for (const path of pages) {
			await page.goto(path);
			await page.waitForLoadState("networkidle");
			expect(await offScale(page), path).toEqual([]);
		}
	});

	test(`approved small labels are at least 12px at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/");
		const sizes = await page.evaluate(() =>
			[
				...document.querySelectorAll(
					".hfs-off, .cats-deal .cd-off, .contact-label, .la-occ button",
				),
			]
				.filter((e) => e.getBoundingClientRect().width)
				.map(
					(e) =>
						[
							e.className,
							Number.parseFloat(getComputedStyle(e).fontSize),
						] as const,
				),
		);
		for (const [name, size] of sizes)
			expect(size, String(name)).toBeGreaterThanOrEqual(12);
	});
}
