import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("mobile product dock returns missing-size focus and cannot add an unavailable size", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	const dock = page.getByRole("complementary", {
		name: "Mua sản phẩm đang xem",
	});
	await expect(dock).toBeVisible();
	const galleryBox = await page.locator(".product-gallery-track").boundingBox();
	expect(galleryBox!.x).toBe(0);
	expect(galleryBox!.width).toBe(390);
	// One photo per colour: no dots or thumbnails (the gallery shows the chosen colour only).
	await expect(page.locator(".gallery-dots button")).toHaveCount(0);
	await expect(page.locator(".gallery-controls > .icon-button")).toHaveCount(0);

	await page.screenshot({
		path: "docs/release/screenshots/product-dock-390.png",
	});
	await dock.getByRole("button", { name: "Thêm vào giỏ", exact: true }).click();
	await expect(
		page.locator(".size-choices button:not(:disabled)").first(),
	).toBeFocused();
	await page.getByRole("button", { name: "Chọn size L", exact: true }).click();
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
	await expect(
		dock.getByRole("button", { name: "Tạm hết size", exact: true }),
	).toBeDisabled();
	await page.getByRole("button", { name: "Chọn size XL", exact: true }).click();
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
	await dock.getByRole("button", { name: "Thêm vào giỏ", exact: true }).click();
	await expect(
		page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	await expect(
		page
			.getByRole("status", { name: "Đã thêm vào giỏ hàng" })
			.getByText(/Xanh than · Size XL/),
	).toBeVisible();
});
for (const width of [390, 1440])
	test(`size guidance and policy presentation at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/san-pham/chan-vay-chu-a-xoe");
		const care = page.locator(".product-care-disclosure > summary");
		await expect(care).toBeVisible();
		expect(
			await care.evaluate((el) => getComputedStyle(el, "::after").content),
		).toBe('"+"');
		await care.click();
		expect(
			await care.evaluate((el) => getComputedStyle(el, "::after").content),
		).toBe('"−"');
		await care.click();
		await expect(page.locator(".product-panel .product-meta")).toContainText(
			"ECV26.002",
		);
		await page
			.getByRole("button", { name: "Hướng dẫn chọn size", exact: true })
			.click();
		const dialog = page.getByRole("dialog", { name: "Hướng dẫn size" });
		// No model-specific table yet: the shop's skirt chart (waist above the navel) is shown, not empty dashes.
		await expect(dialog.getByRole("table")).toContainText("đo trên rốn 5 cm");
		await dialog.getByRole("button", { name: "Cách đo", exact: true }).click();
		await expect(
			dialog.getByRole("heading", { name: "Vòng eo", exact: true }),
		).toBeVisible();
		await expect(dialog.getByText(/không phải số đo cơ thể/)).toBeVisible();
		await dialog.screenshot({
			path: `docs/release/screenshots/size-guide-${width}.png`,
		});
		const axe = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
			.analyze();
		expect(
			axe.violations.filter(
				(v) => v.impact === "critical" || v.impact === "serious",
			),
		).toEqual([]);
		await page.keyboard.press("Escape");
		await expect(
			page.getByRole("button", { name: "Hướng dẫn chọn size", exact: true }),
		).toBeFocused();
		// "Giao hàng" is now the approved "Dự kiến nhận hàng" block; it still opens the shipping information.
		await page.locator(".delivery-estimate-open").click();
		const policy = page.getByRole("dialog", { name: "Thông tin giao hàng" });
		if (width === 390) {
			const rect = await policy.boundingBox();
			expect(rect!.y).toBeGreaterThan(200);
			expect(rect!.width).toBe(390);
		}
		await expect(
			policy.getByRole("link", { name: /Xem chính sách đầy đủ/ }),
		).toHaveAttribute("target", "_blank");
		await page.keyboard.press("Escape");
		await page.screenshot({
			path: `docs/release/screenshots/product-detail-${width}.png`,
			fullPage: true,
		});
	});
// Owner 27/10: the gallery shows only the chosen colour's photos, without labels; nothing in the gallery changes
// the colour. EA26.147 has 3 (Xanh), 2 (Vàng) and 1 (Cam) photos.
for (const width of [390, 1440])
	test(`gallery shows only the chosen colour's photos at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/san-pham/so-mi-co-duc-ea26-147");
		const thumbs = page.locator(".gallery-thumbnails button");
		const dots = page.locator(".gallery-dots button");
		const track = page.locator(".product-gallery-track");
		const shown = () =>
			track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth));
		const swatch = (c: string) =>
			page.getByRole("button", { name: `Chọn màu ${c}`, exact: true });
		await expect(swatch("Xanh")).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator(".variant-section p strong").first()).toHaveText(
			"Xanh",
		);
		await expect(thumbs).toHaveCount(3);
		await expect(dots).toHaveCount(3);
		await expect(page.locator(".gallery-thumbnails span")).toHaveCount(0);
		await expect(page.locator(".gallery-slide")).toHaveCount(3);
		await expect(page.locator(".gallery-counter").first()).toHaveText("1 / 3");
		// Moving through the photos never changes the colour.
		await track.focus();
		await page.keyboard.press("ArrowRight");
		await page.keyboard.press("ArrowRight");
		await page.keyboard.press("ArrowRight");
		await expect.poll(shown).toBe(2);
		await expect(swatch("Xanh")).toHaveAttribute("aria-pressed", "true");
		await thumbs.nth(1).click();
		await expect.poll(shown).toBe(1);
		// A size chosen before switching colour is kept when the new colour has it.
		await page
			.getByRole("button", { name: "Chọn size M", exact: true })
			.click();
		await swatch("Vàng").click();
		await expect(thumbs).toHaveCount(2);
		await expect.poll(shown).toBe(0);
		await expect(
			page.getByRole("button", { name: "Chọn size M", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		// One photo: no dots, thumbnails or counter.
		await swatch("Cam").click();
		await expect(thumbs).toHaveCount(0);
		await expect(dots).toHaveCount(0);
		await expect(page.locator(".gallery-slide")).toHaveCount(1);
		await expect(page.locator(".gallery-counter")).toHaveCount(0);
		// The zoom view can switch colour, and returns focus where it was opened.
		const zoom = page.getByRole("button", {
			name: "Phóng to ảnh · Cam",
			exact: true,
		});
		await zoom.click();
		const dialog = page.getByRole("dialog", { name: "Xem ảnh" });
		await expect(dialog).toContainText("Cam · EA26.147");
		await dialog.getByRole("button", { name: "Xanh", exact: true }).click();
		await expect(dialog).toContainText("Xanh · 1/3 · EA26.147");
		await page.keyboard.press("Escape");
		await expect(swatch("Xanh")).toHaveAttribute("aria-pressed", "true");
		await expect(thumbs).toHaveCount(3);
		await page.screenshot({
			path: `docs/release/screenshots/product-gallery-${width}.png`,
		});
	});
// Owner 27/10, layout B: on desktop the thumbnails sit in a column left of the photo, the photo is shown whole at 2:3,
// and a short scroll fits all of it under the pinned header. EA26.147 Xanh has 3 photos, Cam 1; chân váy has 1 per colour.
for (const [width, height] of [
	[1000, 1400],
	[1024, 640],
	[1280, 720],
	[1440, 733],
	[1920, 960],
] as const)
	test(`desktop gallery: thumbnails left, whole photo at ${width}x${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.goto("/san-pham/so-mi-co-duc-ea26-147");
		const box = (selector: string) =>
			page
				.locator(selector)
				.first()
				.boundingBox()
				.then((b) => b!);
		const photo = await box(".product-gallery-track");
		const thumbs = await box(".gallery-thumbnails");
		const panel = await box(".product-panel");
		expect(thumbs.x + thumbs.width).toBeLessThanOrEqual(photo.x);
		expect(Math.abs(thumbs.y - photo.y)).toBeLessThanOrEqual(1);
		expect(Math.abs(photo.height / photo.width - 1.5)).toBeLessThan(0.01);
		// Fits under the 135px pinned header with room to spare.
		expect(photo.height).toBeLessThanOrEqual(Math.max(480, height - 150));
		expect(thumbs.y + thumbs.height).toBeLessThanOrEqual(
			photo.y + photo.height,
		);
		expect(panel.x).toBeGreaterThanOrEqual(photo.x + photo.width + 40);
		await expect(page.locator(".gallery-dots")).toBeHidden();
		await noSidewaysOverflow(page);
		// A one-photo colour keeps the column, so the page does not shift sideways.
		await page
			.getByRole("button", { name: "Chọn màu Cam", exact: true })
			.click();
		await expect(page.locator(".gallery-thumbnails button")).toHaveCount(0);
		expect((await box(".product-gallery-track")).x).toBe(photo.x);
		expect((await box(".product-panel")).x).toBe(panel.x);
		// One photo for every colour: no empty thumbnail column beside it.
		await page.goto("/san-pham/chan-vay-chu-a-xoe");
		const single = await box(".product-gallery-track");
		const crumbs = await box(".product-page > .breadcrumbs");
		expect(Math.abs(single.x - crumbs.x)).toBeLessThanOrEqual(1);
		await noSidewaysOverflow(page);
	});
async function noSidewaysOverflow(page: import("@playwright/test").Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
}
test("hovering a thumbnail previews that photo; leaving goes back (owner 27/10)", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/san-pham/so-mi-co-duc-ea26-147");
	test.skip(
		!(await page.evaluate(
			() => matchMedia("(hover: hover) and (pointer: fine)").matches,
		)),
		"touch screens have no hover; a tap chooses the photo",
	);
	const track = page.locator(".product-gallery-track");
	const shown = () =>
		track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth));
	const thumbs = page.locator(".gallery-thumbnails button");
	await expect.poll(shown).toBe(0);
	await thumbs.nth(2).hover();
	await expect.poll(shown).toBe(2);
	await expect(page.locator(".gallery-dots button").nth(2)).toHaveAttribute(
		"aria-current",
		"true",
	);
	await expect(thumbs.nth(0)).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("heading", { level: 1 }).hover();
	await expect.poll(shown).toBe(0);
	await thumbs.nth(1).click();
	await expect.poll(shown).toBe(1);
	await expect(thumbs.nth(1)).toHaveAttribute("aria-pressed", "true");
});
// Owner 28/10: product pages hide the TabBar on phones, so the bag sits beside the pinned search; it shows the
// count after adding and stays reachable after the toast closes and while scrolling. Desktop keeps its own bag.
for (const [width, height] of [
	[360, 740],
	[390, 844],
	[430, 932],
	[999, 800],
] as const)
	test(`phone header: menu, wordmark, search and bag in one row at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.goto("/san-pham/so-mi-co-duc-ea26-147");
		const header = page.locator(".site-header");
		const bag = header.getByRole("link", { name: "Giỏ hàng", exact: true });
		await expect(bag).toHaveCount(1);
		await expect(bag).toBeVisible();
		// Lab "Thanh lịch tối giản" (03/11): the magnifier sits just left of the bag, the menu button on the left.
		const search = await header
			.getByRole("button", { name: "Tìm kiếm", exact: true })
			.boundingBox();
		const menu = await header
			.getByRole("button", { name: "Mở danh mục", exact: true })
			.boundingBox();
		const box = await bag.boundingBox();
		expect(box!.x).toBeGreaterThanOrEqual(search!.x + search!.width);
		expect(box!.x + box!.width).toBeLessThanOrEqual(width);
		expect(menu!.x).toBeLessThan(search!.x);
		for (const b of [search!, menu!])
			expect(
				Math.abs(box!.y + box!.height / 2 - (b.y + b.height / 2)),
			).toBeLessThanOrEqual(2);
		expect((await header.boundingBox())!.height).toBeLessThanOrEqual(58);
		await expect(bag.locator(".cart-count")).toHaveCount(0);
		await noSidewaysOverflow(page);
		await page
			.getByRole("button", { name: "Chọn size M", exact: true })
			.click();
		await page
			.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
			.click();
		await expect(bag.locator(".cart-count")).toHaveText("1");
		await page.keyboard.press("Escape");
		await expect(page.locator(".added-toast")).toHaveCount(0);
		await page.evaluate(() =>
			window.scrollTo(0, document.body.scrollHeight / 2),
		);
		await expect(bag).toBeInViewport();
		await bag.click();
		await expect(page).toHaveURL(/\/gio-hang$/);
		// The cart and checkout keep their own focused header, without the bag.
		await expect(page.locator(".header-cart-phone")).toHaveCount(0);
	});
test("desktop shows only its own header bag", async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 800 });
	await page.goto("/");
	await expect(page.locator(".header-cart-phone")).toBeHidden();
	await expect(
		page
			.locator(".header-actions")
			.getByRole("link", { name: "Giỏ hàng", exact: true }),
	).toBeVisible();
});
