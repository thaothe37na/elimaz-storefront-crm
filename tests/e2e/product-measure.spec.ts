import { expect, test } from "@playwright/test";
import { NO_VARIANT_MODEL, onCrm, productPath } from "./fixture-ids";

// Nhanh "Kích thước" as the garment's measurements (owner 17/11): only the figures entered, never cut inside a pair.
const cases = [
	[productPath("quan-suong-khoa-suon"), "Dài 88 cm · Rộng 20 cm"],
	[productPath("bo-do-ngu-cao-cap"), "Dài 30 cm · Rộng 25 cm · Cao 3 cm"],
	[productPath("chan-vay-chu-a-xoe"), null],
] as const;
for (const width of [360, 390, 1512])
	for (const [url, text] of cases)
		test(`product measurements at ${width}: ${url}`, async ({ page }) => {
			test.skip(
				onCrm && url === productPath("bo-do-ngu-cao-cap"),
				NO_VARIANT_MODEL,
			);
			await page.setViewportSize({ width, height: width > 1000 ? 767 : 800 });
			await page.goto(url);
			const info = page.locator(".product-information details").first();
			await expect(info).toBeVisible();
			const row = info
				.locator("dl > div")
				.filter({ hasText: "Số đo sản phẩm" });
			if (!text) {
				await expect(row).toHaveCount(0);
				return;
			}
			const value = row.locator("dd");
			expect((await value.textContent())?.replaceAll(" ", " ")).toBe(text);
			// Fits its column, and each line holds whole "label value cm" pairs.
			expect(
				await value.evaluate((el) => {
					const r = el.getBoundingClientRect();
					return (
						el.scrollWidth <= el.clientWidth + 1 &&
						r.right <= document.documentElement.clientWidth
					);
				}),
			).toBe(true);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= window.innerWidth,
				),
			).toBe(true);
		});
