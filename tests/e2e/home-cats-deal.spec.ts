import { expect, test } from "@playwright/test";

// Owner-approved 05/11: every home category tile says what is in it now — model count, lowest price and the best
// running discount — on laptops as a row of tiles (photo over text 760–1279px so five fit one row) and on phones as a
// swipe row of round photos with the discount chip.
for (const width of [1512, 1024, 820, 390]) {
	test(`home category tiles show count, price and deal at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		const nav = page.getByRole("navigation", { name: "Danh mục" });
		const tiles = nav.locator("a.cat-deal");
		const count = await tiles.count();
		expect(count).toBeGreaterThan(0);
		for (let i = 0; i < count; i++) {
			const tile = tiles.nth(i);
			await expect(tile.locator(".cd-tx > b")).not.toHaveText("");
			await expect(tile).toHaveAttribute("href", /categoryId=/);
			const deal = tile.locator(".cd-deal");
			const chip = tile.locator(".cd-off");
			// A deal label and the chip come together, or neither does.
			expect(await deal.count()).toBe(await chip.count());
			if (await deal.count()) {
				await expect(deal).toHaveText(/^Giảm đến \d{1,2}%$/);
				await expect(chip).toHaveText(/^−\d{1,2}%$/);
			}
			const meta = tile.locator(".cd-tx small");
			await expect(meta).toHaveText(/^\d+ mẫu( · từ [\d.]+\s₫)?$/);
			if (width < 760) {
				await expect(meta).toBeHidden();
				if (await chip.count()) await expect(chip).toBeVisible();
			} else {
				await expect(meta).toBeVisible();
				if (await deal.count()) await expect(deal).toBeVisible();
			}
		}
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		// Up to five categories sit on one row from 760px up: no tile left alone on a second row.
		if (width >= 760 && count <= 5) {
			const tops = await tiles.evaluateAll((els) =>
				els.map((e) => Math.round(e.getBoundingClientRect().top)),
			);
			expect(new Set(tops).size).toBe(1);
		}
		// Photos stay inside their tile.
		const inside = await tiles.evaluateAll((els) =>
			els.every((e) => {
				const t = e.getBoundingClientRect();
				const ph = e.querySelector(".cd-ph")?.getBoundingClientRect();
				return (
					!!ph &&
					ph.top >= t.top - 1 &&
					ph.left >= t.left - 1 &&
					ph.right <= t.right + 1
				);
			}),
		);
		expect(inside).toBe(true);
	});
}
