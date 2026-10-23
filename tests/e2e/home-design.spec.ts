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
		// Phones: two priced picks inside the banner; desktop: "Mẫu mới ra mắt" beside it.
		if (width < 1000) {
			const picks = hero
				.locator(".home-hero-slide")
				.first()
				.locator(".hero-pick");
			await expect(picks.first()).toBeVisible();
			await expect(picks.first()).toContainText("₫");
			await expect(hero.locator(".home-hero-shelf")).toBeHidden();
		} else {
			await expect(hero.getByText("Mẫu mới ra mắt")).toBeVisible();
			await expect(hero.locator(".home-hero-picks").first()).toBeHidden();
		}
		// Free shipping is counted from this cart (SITE_FREE_SHIP_THRESHOLD=500000 in e2e).
		await expect(page.locator(".home-shipping")).toContainText(
			/Miễn phí giao hàng cho đơn từ 500\.000/,
		);
		const circles = page.getByRole("navigation", { name: "Danh mục" });
		await expect(circles.getByRole("link", { name: "Tất cả" })).toBeVisible();
		// Categories reach the first phone screen.
		if (width < 1000) {
			const box = await circles.boundingBox();
			expect((box?.y ?? 9999) + (box?.height ?? 0)).toBeLessThan(900);
		}
		const latest = page.getByRole("region", { name: "Thiết kế mới" });
		await latest
			.getByRole("button", { name: "Quần dài nữ", exact: true })
			.click();
		await expect(
			latest.getByRole("button", { name: "Quần dài nữ", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(latest.locator(".product-card")).toHaveCount(2);
		await latest.getByRole("button", { name: "Tất cả", exact: true }).click();
		// No product carries a Nhanh label in fixtures: only "Mẫu mới nên thử" (newest) shows, never a guessed shelf.
		const duo = page.getByRole("region", { name: "Kệ nổi bật" });
		await expect(
			duo.getByRole("link", { name: "Mẫu mới nên thử" }),
		).toBeVisible();
		await expect(
			duo.getByRole("link", { name: "Giá tốt mỗi ngày" }),
		).toHaveCount(0);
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
	await page.goto("/");
	await expect(page.locator(".home-shipping")).toContainText(
		/Miễn phí giao hàng cho đơn từ 500\.000/,
	);
	await expect(page.locator(".home-shipping")).not.toContainText("Mua thêm");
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

test("a shelf opens its full list", async ({ page }) => {
	await page.goto("/goi-y/mau-moi-nen-thu");
	await expect(
		page.getByRole("heading", { level: 1, name: "Mẫu mới nên thử" }),
	).toBeVisible();
	await expect(page.locator(".product-card").first()).toBeVisible();
	await page.goto("/goi-y/gia-tot-moi-ngay");
	await expect(
		page.getByText(/đang chọn những mẫu giá tốt nhất/),
	).toBeVisible();
});
