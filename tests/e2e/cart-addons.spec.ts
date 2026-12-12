import { expect, type Page, test } from "@playwright/test";
import { crmStaff } from "./crm-staff";
import { onCrm, variantId } from "./fixture-ids";

// Owner 06/11 (mockup "bộ phối + mua thêm", option A): the cart's "Mua thêm để được miễn phí giao" block is a plain
// heading with the gap in a small line and compact row cards — photo, one-line name, price and one "Thêm" (the old
// card had a heart, a quick bag and a "Thêm" button). Phones swipe one card at a time, laptops show 3 columns.
// The block lists best sellers, and the e2e fixture catalogue has no sales figures, so it only appears with real
// catalogue data: run on an isolated copy with a copy of .dev-data (FIXTURE_CATALOG_FILE / FIXTURE_DATA_DIR) and
// E2E_CART_VARIANT set to a variant under the free-ship threshold; on the bare fixture the tests are skipped.
async function cartUnderThreshold(page: Page) {
	await page.goto("/");
	await page.evaluate(
		(variantId) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId, quantity: 1 }],
				}),
			),
		process.env.E2E_CART_VARIANT ?? variantId("test-skirt-navy-xl"),
	);
	await page.goto("/gio-hang");
	await expect(page.locator(".cart-items")).toBeVisible();
	// On the CRM source the sales figures are the CRM's orders of the last 30 days, copied by the web every 10 min:
	// place one (drafts do not count) and wait for the copy.
	if (onCrm && !(await page.locator("#mua-them").count())) {
		test.setTimeout(test.info().timeout + 12 * 60_000);
		await crmStaff("POST", "/api/v1/orders", {
			intent: "new",
			customer: { fullName: "E2E ban chay" },
			items: [
				{ variantId: variantId("test-shirt-pink-m").replace(/^crm-/, ""), qty: 1 },
			],
			shippingFee: 0,
		});
		for (
			let waited = 0;
			!(await page.locator("#mua-them").count()) && waited < 660;
			waited += 20
		) {
			await page.waitForTimeout(20_000);
			await page.reload();
			await expect(page.locator(".cart-items")).toBeVisible();
		}
	}
	test.skip(
		!(await page.locator("#mua-them").count()),
		"no best sellers in this catalogue (fixture data has no sales figures)",
	);
	const block = page.getByRole("region", {
		name: "Món giúp bạn được miễn phí giao",
	});
	await expect(block).toBeVisible();
	return block;
}

for (const [width, height] of [
	[360, 800],
	[390, 844],
	[1512, 767],
]) {
	test(`cart add-ons are compact rows with one button at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		const block = await cartUnderThreshold(page);
		await expect(block.locator(".ao-gap")).toHaveText(/^Còn thiếu [\d.]+\s₫$/);
		const heading = block.getByRole("heading", { level: 2 });
		expect(
			Number.parseFloat(
				await heading.evaluate((e) => getComputedStyle(e).fontSize),
			),
		).toBe(18);
		// No beige slab any more.
		expect(
			await block.evaluate((e) => getComputedStyle(e).backgroundColor),
		).toBe("rgba(0, 0, 0, 0)");
		const cards = block.locator(".addon-card");
		const count = await cards.count();
		expect(count).toBeGreaterThan(0);
		expect(count).toBeLessThanOrEqual(6);
		for (let i = 0; i < count; i++) {
			const card = cards.nth(i);
			// One action per card: "Thêm"; photo and name open the product.
			await expect(card.getByRole("button")).toHaveCount(1);
			await expect(card.getByRole("button")).toHaveText("Thêm");
			await expect(card.locator(".heart, .quick")).toHaveCount(0);
			const links = card.locator('a[href^="/san-pham/"]');
			await expect(links).toHaveCount(2);
			// Name on one line, never wider than the card.
			const nm = (await card.locator(".nm").boundingBox())!;
			const box = (await card.boundingBox())!;
			expect(nm.height).toBeLessThanOrEqual(22);
			expect(nm.x + nm.width).toBeLessThanOrEqual(box.x + box.width);
			const btn = (await card.getByRole("button").boundingBox())!;
			expect(btn.height).toBeGreaterThanOrEqual(44);
		}
		const rail = (await block.locator(".rail").boundingBox())!;
		const first = (await cards.first().boundingBox())!;
		if (width >= 1000) {
			// Three columns, every card on screen without scrolling sideways.
			expect(Math.abs(first.width - (rail.width - 24) / 3)).toBeLessThanOrEqual(
				2,
			);
			if (count >= 3) {
				const third = (await cards.nth(2).boundingBox())!;
				expect(Math.abs(third.y - first.y)).toBeLessThanOrEqual(1);
				expect(third.x + third.width).toBeLessThanOrEqual(
					rail.x + rail.width + 1,
				);
			}
		} else {
			// Phones: one card and the edge of the next.
			expect(first.width / rail.width).toBeGreaterThan(0.7);
			expect(first.width / rail.width).toBeLessThan(0.85);
		}
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
}

test("a cart add-on's Thêm opens the size picker", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const block = await cartUnderThreshold(page);
	await block.locator(".addon-card").first().getByRole("button").click();
	await expect(page.getByRole("dialog")).toBeVisible();
});
