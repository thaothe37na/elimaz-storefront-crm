import { expect, test } from "@playwright/test";

// 05/11 font review (owner kept Mulish + system font + Playfair wordmark). Playfair is loaded as one weight of the
// Latin file and has no ₫ sign, so only the ELIMAZ wordmark may use it; Mulish must carry ă đ ơ ư and the toned
// letters (its "vietnamese" file) so menu words such as "Sơ mi" / "Đầm" never fall back to another font.
const PAGES = ["/", "/san-pham", "/gio-hang"];

for (const width of [390, 1512]) {
	for (const path of PAGES) {
		test(`only the wordmark uses Playfair on ${path} at ${width}px`, async ({ page }) => {
			await page.setViewportSize({ width, height: width < 600 ? 844 : 767 });
			await page.goto(path);
			await page.evaluate(() => document.fonts.ready);
			const found = await page.evaluate(() => {
				const out: { text: string; weight: string }[] = [];
				for (const el of document.querySelectorAll("body *")) {
					const cs = getComputedStyle(el);
					if (!/playfair/i.test(cs.fontFamily)) continue;
					const text = [...el.childNodes]
						.filter((n) => n.nodeType === Node.TEXT_NODE)
						.map((n) => n.textContent?.trim() ?? "")
						.join("");
					if (text) out.push({ text, weight: cs.fontWeight });
				}
				return out;
			});
			expect(found.length).toBeGreaterThan(0);
			for (const item of found) {
				expect(item).toEqual({ text: "ELIMAZ", weight: "500" });
			}
		});
	}
}

test("Mulish covers Vietnamese letters and prices never use Playfair", async ({ page }) => {
	await page.setViewportSize({ width: 1512, height: 767 });
	await page.goto("/san-pham");
	await page.evaluate(() => document.fonts.ready);
	const result = await page.evaluate(async () => {
		const family = getComputedStyle(document.documentElement)
			.getPropertyValue("--font-mulish")
			.split(",")[0]
			.trim();
		// Force the faces for these letters to load, then ask whether the family itself covers them.
		await document.fonts.load(`16px ${family}`, "ăđơư Ăơ Đầm Sơ mi");
		const faces = [...document.fonts].filter(
			(f) => f.family.replace(/['"]/g, "") === family.replace(/['"]/g, "") && f.status === "loaded",
		);
		const covers = (cp: number) =>
			faces.some((f) =>
				f.unicodeRange.split(",").some((r) => {
					const m = r.trim().replace(/^U\+/i, "").split("-");
					const lo = parseInt(m[0].replace(/\?/g, "0"), 16);
					const hi = m[1] ? parseInt(m[1], 16) : parseInt(m[0].replace(/\?/g, "F"), 16);
					return cp >= lo && cp <= hi;
				}),
			);
		const prices = [...document.querySelectorAll(".money")].map((el) => getComputedStyle(el).fontFamily);
		return {
			letters: ["ă", "đ", "ơ", "ư", "ầ"].map((c) => [c, covers(c.codePointAt(0)!)]),
			prices: prices.length,
			playfairPrices: prices.filter((f) => /playfair/i.test(f)).length,
		};
	});
	expect(result.letters).toEqual([
		["ă", true],
		["đ", true],
		["ơ", true],
		["ư", true],
		["ầ", true],
	]);
	expect(result.prices).toBeGreaterThan(0);
	expect(result.playfairPrices).toBe(0);
});
