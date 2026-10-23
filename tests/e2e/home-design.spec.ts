import { expect, test } from "@playwright/test";

for (const width of [390, 1440])
	test(`home follows approved discovery layout at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		const hero = page.getByRole("region", { name: "À découvrir · ELIMAZ" });
		await expect(hero).toBeVisible();
		await hero.getByRole("button", { name: "Banner tiếp theo" }).click();
		await expect(
			hero.getByRole("link", { name: "Khám phá chân váy" }),
		).toBeVisible();
		await expect(
			hero.getByRole("button", { name: "Xem banner 2" }),
		).toHaveAttribute("aria-current", "true");
		await hero.getByRole("button", { name: "Xem banner 3" }).click();
		await expect(
			hero.getByRole("link", { name: "Khám phá quần" }),
		).toBeVisible();
		await hero.getByRole("button", { name: "Xem banner 1" }).click();
		const latest = page.getByRole("region", { name: "Thiết kế mới" });
		await latest
			.getByRole("button", { name: "Quần dài nữ", exact: true })
			.click();
		await expect(
			latest.getByRole("button", { name: "Quần dài nữ", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(latest.locator(".product-card")).toHaveCount(2);
		await latest.getByRole("button", { name: "Tất cả", exact: true }).click();
		await expect(
			page.getByRole("heading", { name: "ELIMAZ tuyển chọn" }),
		).toBeVisible();
		await expect(page.locator(".home-story-images img")).toHaveCount(2);
		await expect(
			page.getByRole("heading", { name: "Tư vấn cùng ELIMAZ", exact: true }),
		).toBeVisible();
		await page.waitForFunction(
			() => document.querySelector(".home-campaign-track")?.scrollLeft === 0,
		);
		await page.evaluate(() => scrollTo(0, 0));
		await page.screenshot({
			path: `docs/release/screenshots/home-hero-${width}.png`,
		});
		await page.screenshot({
			path: `docs/release/screenshots/home-design-${width}.png`,
			fullPage: true,
		});
	});
