import { expect, test } from "@playwright/test";

for (const width of [390, 1440])
	test(`home follows the approved layout at ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		const hero = page.getByRole("region", { name: "Nổi bật tại ELIMAZ" });
		await expect(hero).toBeVisible();
		await hero.getByRole("button", { name: "Xem banner 2" }).click();
		await expect(
			hero.getByRole("link", { name: "Xem chân váy" }),
		).toBeVisible();
		await expect(
			hero.getByRole("button", { name: "Xem banner 2" }),
		).toHaveAttribute("aria-current", "true");
		await hero.getByRole("button", { name: "Xem banner 1" }).click();
		// Lab "Thanh lịch tối giản" (owner 03/11): one banner across the page, photos under the copy (phones: 4:5;
		// laptops: 600px with three photos side by side).
		const box = await hero.boundingBox();
		if (width < 760)
			expect(Math.round(box?.height ?? 0)).toBe(Math.round((width * 5) / 4));
		else expect(box?.height ?? 999).toBeLessThanOrEqual(620);
		// Owner 28/10: no free-shipping / size-exchange strip on the home (the red bar at the top already says it).
		await expect(page.locator(".home-shipping")).toHaveCount(0);
		const cats = page.getByRole("region", { name: "Mua theo nhu cầu" });
		await expect(cats.getByRole("link", { name: "Tất cả" })).toBeVisible();
		await expect(
			cats
				.getByRole("navigation", { name: "Danh mục" })
				.getByRole("link")
				.first(),
		).toBeVisible();
		const latest = page.getByRole("region", { name: "Thiết kế mới" });
		await latest
			.getByRole("button", { name: "Quần dài nữ", exact: true })
			.click();
		await expect(
			latest.getByRole("button", { name: "Quần dài nữ", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(latest.locator(".product-card")).toHaveCount(2);
		await latest.getByRole("button", { name: "Tất cả", exact: true }).click();
		// Label shelves were removed (owner 28/10): no "Kệ nổi bật" on the home.
		await expect(page.getByRole("region", { name: "Kệ nổi bật" })).toHaveCount(
			0,
		);
		const forYou = page.getByRole("region", { name: "Có thể bạn thích" });
		await expect(forYou.locator(".product-card").first()).toBeVisible();
		await expect(
			forYou.getByRole("link", { name: "Xem thêm sản phẩm" }),
		).toHaveAttribute("href", "/san-pham");
		await page.evaluate(() => scrollTo(0, 0));
		await page.screenshot({
			path: `docs/release/screenshots/home-hero-${width}.png`,
		});
		await page.screenshot({
			path: `docs/release/screenshots/home-design-${width}.png`,
			fullPage: true,
		});
	});

test("checkout shows what is still missing for free shipping; the homepage only states the rule", async ({
	page,
}) => {
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await page.getByRole("button", { name: "Chọn màu Đen", exact: true }).click();
	await page.getByRole("button", { name: "Chọn size M", exact: true }).click();
	await page
		.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
		.first()
		.click();
	await expect(
		page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	await page.goto("/dat-hang");
	await expect(page.locator(".checkout-freeship")).toContainText(
		/Mua thêm .+ để được miễn phí giao hàng/,
	);
	await expect(
		page.getByRole("progressbar", { name: "Tiến độ miễn phí giao hàng" }),
	).toBeVisible();
});

test("Có thể bạn thích starts with the category the shopper viewed", async ({
	page,
}) => {
	await page.goto("/san-pham/quan-suong-khoa-suon");
	await page.waitForFunction(() =>
		localStorage.getItem("elimaz-recent-v1")?.includes("quan-suong"),
	);
	await page.goto("/");
	const first = page
		.getByRole("region", { name: "Có thể bạn thích" })
		.locator(".product-card h3")
		.first();
	await expect(first).toContainText(/Quần/);
});
