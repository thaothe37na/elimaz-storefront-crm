#!/usr/bin/env node
// Screenshots of storefront pages at the widths DESIGN.md §6 requires, for the design-critic agent and for the owner.
// Read-only: it only opens pages. Usage:
//   node scripts/design-shots.mjs --base http://127.0.0.1:4180 --out /tmp/shots [--quick] [--full] / /san-pham ...
// --quick: only 390x844 and 1512x767 (the owner's laptop). --full: whole page instead of the first screen.
// Pages default to home, product list and the first product. Writes PNGs plus index.json (file, page, width, height).
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = args.indexOf(name);
	return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const flag = (name) => {
	const i = args.indexOf(name);
	if (i < 0) return false;
	args.splice(i, 1);
	return true;
};
const base = opt("--base", "http://127.0.0.1:4180").replace(/\/$/, "");
const out = path.resolve(opt("--out", "design-shots"));
const quick = flag("--quick");
const full = flag("--full");
const ALL = [
	[360, 780], [390, 844], [430, 932], [768, 1024], [1024, 768],
	[1280, 720], [1366, 768], [1440, 900], [1512, 767], [1920, 1080],
];
const sizes = quick ? [[390, 844], [1512, 767]] : ALL;

const browser = await chromium.launch();
const page0 = await browser.newPage();
let pages = args.length ? args : ["/", "/san-pham"];
if (!args.length) {
	await page0.goto(`${base}/san-pham`, { waitUntil: "load" });
	const href = await page0.locator('a[href^="/san-pham/"]').first().getAttribute("href");
	if (href) pages.push(href);
}
await page0.close();
fs.mkdirSync(out, { recursive: true });
const index = [];
for (const [width, height] of sizes) {
	const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width < 768 ? 2 : 1 });
	const page = await ctx.newPage();
	for (const p of pages) {
		await page.goto(base + p, { waitUntil: "load", timeout: 90_000 });
		await page.evaluate(() => document.fonts.ready);
		await page.waitForTimeout(1200);
		// Lab images fade in when they enter the screen; show them all for the picture.
		await page.evaluate(() => document.querySelectorAll("img").forEach((img) => img.classList.add("in")));
		await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
		const slug = (p.replace(/\?.*$/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home").slice(0, 40);
		const file = `${slug}-${width}x${height}.png`;
		await page.screenshot({ path: path.join(out, file), fullPage: full });
		index.push({ file, page: p, width, height });
	}
	await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify({ base, taken: new Date().toISOString(), shots: index }, null, 1));
console.log(`${index.length} screenshots in ${out}`);
