import { expect, type Page, test } from "@playwright/test";
import { onCrm } from "./fixture-ids";

// Screenshot baselines of the owner-approved pages (DESIGN.md §6, roadmap step 6, 06/11/2026). They catch unplanned
// visual drift: a change that moves, resizes or recolours an approved page fails here. When the owner has approved
// a new look, refresh ONCE after they say it is done (not after every tweak while tuning):
//   PLAYWRIGHT_PRODUCTION=1 npx playwright test -c <isolated config> tests/e2e/visual-baseline.spec.ts --update-snapshots
// Baselines are rendered on macOS (file suffix -darwin); fonts differ on other systems, so run them on this Mac only.
// Motion is frozen with "reduce motion" (banner autoplay, running bar, search hints stand still) and animations off.

const VIEWPORTS = [
	{ name: "phone", width: 390, height: 844 },
	{ name: "laptop", width: 1512, height: 767 },
];

test.use({ reducedMotion: "reduce" });
// The baselines are shots of the fixture data (its photos, names, carriers). On the CRM source the same pages show the
// CRM's own photos and carriers, so a pixel comparison against them is meaningless there; they run on the fixture source.
test.skip(onCrm, "baselines are of the fixture data, not of the CRM source");

async function settle(page: Page) {
	await page.evaluate(() => document.fonts.ready);
	// Every visible photo loaded and faded in, so the shot does not catch a half-faded image.
	await page.waitForFunction(() =>
		[...document.images]
			.filter((img) => {
				const r = img.getBoundingClientRect();
				// On screen in both directions: slides parked to the side of a carousel stay lazy and never load.
				return (
					r.width > 0 &&
					r.top < innerHeight &&
					r.bottom > 0 &&
					r.left < innerWidth &&
					r.right > 0
				);
			})
			.every((img) => img.complete),
	);
	await page.evaluate(() =>
		document.querySelectorAll("img").forEach((img) => img.classList.add("in")),
	);
	await page.waitForTimeout(400);
}

// Strict: a corner-radius change on the cards is ~0.1% of the screen, so a ratio would miss it; allow 40 pixels of
// anti-aliasing noise only.
const shot = {
	animations: "disabled",
	caret: "hide",
	maxDiffPixels: 40,
} as const;

for (const vp of VIEWPORTS) {
	test.describe(`approved pages at ${vp.width}x${vp.height}`, () => {
		test.beforeEach(async ({ page }) => {
			await page.setViewportSize({ width: vp.width, height: vp.height });
		});

		test("home: first screen and the first shelf", async ({ page }) => {
			await page.goto("/");
			await settle(page);
			await expect(page).toHaveScreenshot(`home-top-${vp.name}.png`, shot);
			// Bring the first section title that starts below the first screen to just under the sticky header.
			const moved = await page.evaluate(() => {
				const title = [...document.querySelectorAll(".sec-h")].find(
					(el) => el.getBoundingClientRect().top > innerHeight * 0.6,
				);
				if (!title) return false;
				window.scrollTo(0, title.getBoundingClientRect().top + scrollY - 80);
				return true;
			});
			expect(moved).toBe(true);
			await settle(page);
			await expect(page).toHaveScreenshot(`home-shelf-${vp.name}.png`, shot);
		});

		test("product list", async ({ page }) => {
			await page.goto("/san-pham");
			await settle(page);
			await expect(page).toHaveScreenshot(`list-${vp.name}.png`, shot);
		});

		test("product page", async ({ page }) => {
			await page.goto("/san-pham");
			const href = await page
				.locator('a[href^="/san-pham/"]')
				.first()
				.getAttribute("href");
			expect(href).toBeTruthy();
			await page.goto(href as string);
			await settle(page);
			await expect(page).toHaveScreenshot(`product-${vp.name}.png`, shot);
		});

		test("search panel", async ({ page }) => {
			await page.goto("/");
			await page
				.getByRole("button", { name: /Tìm kiếm/ })
				.first()
				.click();
			await settle(page);
			await expect(page).toHaveScreenshot(`search-${vp.name}.png`, shot);
		});
	});
}
