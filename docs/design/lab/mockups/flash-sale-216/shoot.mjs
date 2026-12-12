#!/usr/bin/env node
// Task 216 mockup screenshots. Opens pages of a running dev copy of this app (fixture data, PROMO_FLASH_ENABLED=1),
// injects flash-mock.css/js and captures "Hiện tại" and "Đề xuất" at 390, 1512 and 360. Read-only: opens pages only.
// It is not an e2e test. Usage (from apps/storefront-crm):
//   node docs/design/lab/mockups/flash-sale-216/shoot.mjs --base http://127.0.0.1:4186 [--only id1,id2]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, f) => (args.includes(n) ? args[args.indexOf(n) + 1] : f);
const base = opt("--base", "http://127.0.0.1:4186").replace(/\/$/, "");
const only = opt("--only", "")?.split(",").filter(Boolean) ?? [];
const out = path.join(dir, "img");
fs.mkdirSync(out, { recursive: true });
const css = fs.readFileSync(path.join(dir, "flash-mock.css"), "utf8");
const js = fs.readFileSync(path.join(dir, "flash-mock.js"), "utf8");

const PDP = "/san-pham/chan-vay-chu-a-xoe?mau=Xanh%20than";
const H = { 390: 844, 360: 780, 1512: 767 };
// [id, path, width, call (null = current site), {scroll: selector, full, cart}]
const SHOTS = [];
const add = (id, url, w, call, o = {}) => SHOTS.push({ id, url, w, call, ...o });
for (const w of [390, 1512, 360]) {
	add(`home-hien-tai-${w}`, "/", w, null, { scroll: ".home-top", offset: w < 760 ? 230 : 0 });
	add(`home-chay-4-${w}`, "/", w, "FM.home({phase:'running',count:4})", { scroll: ".fs-home" });
}
add("home-hien-tai-dau-390", "/", 390, null);
add("home-chay-4-dau-390", "/", 390, "FM.home({phase:'running',count:4})");
add("home-chay-4-dau-1512", "/", 1512, "FM.home({phase:'running',count:4})");
for (const w of [390, 1512]) {
	add(`home-chay-12-${w}`, "/", w, "FM.home({phase:'running',count:12})", { scroll: ".fs-home" });
	add(`home-chay-1-${w}`, "/", w, "FM.home({phase:'running',count:1})", { scroll: ".fs-home" });
	add(`home-sap-mo-${w}`, "/", w, "FM.home({phase:'upcoming',count:4})", { scroll: ".fs-home" });
	add(`home-ket-thuc-${w}`, "/", w, "FM.home({phase:'ended',count:4})", { scroll: ".fs-home" });
	add(`home-tam-ngung-${w}`, "/", w, "FM.home({phase:'paused',count:4})", { scroll: ".fs-home" });
}
add("home-khong-co-dot-390", "/", 390, "FM.home({phase:'none'})", { scroll: ".home-top", offset: 230 });
add("home-chay-12-360", "/", 360, "FM.home({phase:'running',count:12})", { scroll: ".fs-home" });
for (const w of [390, 1512, 360]) {
	add(`trang-hien-tai-${w}`, "/san-pham?collection=flash-sale", w, null);
	add(`trang-flash-${w}`, "/san-pham", w, "FM.page({count:12})", { full: w < 760 });
}
const pdpScroll = { scroll: ".pinfo .product-panel, .pinfo", offset: 0 };
for (const w of [390, 1512, 360]) {
	add(`pdp-hien-tai-${w}`, PDP, w, null, w < 760 ? pdpScroll : {});
	add(`pdp-chay-${w}`, PDP, w, `FM.pdp({phase:'running',long:${w === 360}})`, w < 760 ? pdpScroll : {});
}
for (const w of [390, 1512]) {
	add(`pdp-sap-mo-${w}`, PDP, w, "FM.pdp({phase:'upcoming'})", w < 760 ? pdpScroll : {});
	add(`pdp-het-suat-${w}`, PDP, w, "FM.pdp({phase:'out'})", w < 760 ? pdpScroll : {});
	add(`pdp-tam-ngung-${w}`, PDP, w, "FM.pdp({phase:'paused'})", w < 760 ? pdpScroll : {});
	add(`sdt-${w}`, PDP, w, `FM.pdp({phase:'running'});FM.sheet({kind:'phone',wide:${w > 999}})`, w < 760 ? pdpScroll : {});
}
add("pdp-du-so-luong-390", PDP, 390, "FM.pdp({phase:'limit'})", pdpScroll);
add("sdt-loi-390", PDP, 390, "FM.pdp({phase:'running'});FM.sheet({kind:'error'})", pdpScroll);
add("sdt-dang-dong-390", PDP, 390, "FM.pdp({phase:'running'});FM.sheet({kind:'busy'})", pdpScroll);
add("sdt-dang-dong-360", PDP, 360, "FM.pdp({phase:'running',long:true});FM.sheet({kind:'busy',long:true})", pdpScroll);
add("sdt-dang-dong-1512", PDP, 1512, "FM.pdp({phase:'running'});FM.sheet({kind:'busy',wide:true})");
add("sdt-vua-het-390", PDP, 390, "FM.pdp({phase:'running'});FM.sheet({kind:'soldout'})", pdpScroll);
add("sdt-du-so-luong-390", PDP, 390, "FM.pdp({phase:'running'});FM.sheet({kind:'limit'})", pdpScroll);
add("sdt-qua-nhanh-390", PDP, 390, "FM.pdp({phase:'running'});FM.sheet({kind:'fast'})", pdpScroll);
for (const w of [390, 1512, 360]) {
	add(`dat-hang-hien-tai-${w}`, "/dat-hang", w, null, { cart: true, full: w < 760 });
	add(`giu-suat-${w}`, "/dat-hang", w, `FM.hold({state:'hold',long:${w === 360}})`, { cart: true, full: true });
}
add("giu-suat-het-gio-390", "/dat-hang", 390, "FM.hold({state:'expired'})", { cart: true });
add("giu-suat-het-gio-1512", "/dat-hang", 1512, "FM.hold({state:'expired'})", { cart: true });

const browser = await chromium.launch();
const index = [];
for (const s of SHOTS) {
	if (only.length && !only.includes(s.id)) continue;
	const ctx = await browser.newContext({ viewport: { width: s.w, height: H[s.w] }, deviceScaleFactor: s.w < 760 ? 2 : 1 });
	if (s.cart)
		await ctx.addInitScript(() =>
			localStorage.setItem("elimaz-cart-v1", JSON.stringify({ version: 1, lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }] })),
		);
	// Cookie banner and floating Zalo out of the picture (they are not part of this change).
	await ctx.addInitScript(() => {
		try {
			localStorage.setItem("elimaz-cookie-consent", "accepted");
		} catch {}
	});
	const page = await ctx.newPage();
	await page.goto(base + s.url, { waitUntil: "load", timeout: 120_000 });
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(1500);
	await page.evaluate(() => document.querySelectorAll("img").forEach((i) => i.classList.add("in")));
	await page.addStyleTag({ content: "nextjs-portal,.contact-zalo,.cookie-consent{display:none!important}" });
	if (s.call) {
		await page.addStyleTag({ content: css });
		await page.addScriptTag({ content: js });
		await page.evaluate(s.call);
		await page.waitForTimeout(400);
	}
	if (s.scroll)
		await page.evaluate(
			([sel, off]) => {
				const el = document.querySelector(sel);
				if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - (off ?? 0) - (innerWidth < 1000 ? 64 : 130));
			},
			[s.scroll, s.offset],
		);
	await page.waitForTimeout(500);
	const file = `${s.id}.jpg`;
	await page.screenshot({ path: path.join(out, file), fullPage: !!s.full, type: "jpeg", quality: 80 });
	index.push({ file, url: s.url, width: s.w, call: s.call ?? "hiện tại" });
	await ctx.close();
	process.stdout.write(".");
}
await browser.close();
if (!only.length) fs.writeFileSync(path.join(out, "index.json"), JSON.stringify(index, null, 1));
console.log(`\n${index.length} ảnh → ${out}`);
