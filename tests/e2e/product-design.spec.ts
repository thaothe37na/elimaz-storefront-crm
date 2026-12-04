import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { productPath } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

test("mobile product dock returns missing-size focus and cannot add an unavailable size", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	const dock = page.getByRole("complementary", {
		name: "Mua sản phẩm đang xem",
	});
	// Owner 17/11: on a phone the bar shows from the first screen, while the buy row is still below
	// (tests/e2e/product-bar-first-screen.spec.ts has every case).
	await expect(dock).toBeVisible();
	await page.evaluate(() => scrollBy(0, 1600));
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
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		// Owner 04/11: the care section shows only when the model has real material or care lines
		// (this fixture model has none), never an "đang cập nhật" filler.
		await expect(page.locator(".product-care-disclosure")).toHaveCount(0);
		// Lab accordions: a chevron that turns when the section opens.
		// The first section starts open; the next one starts closed.
		const box = page.locator("details.acc").nth(1);
		await expect(box).not.toHaveAttribute("open", "");
		const acc = box.locator("> summary");
		await expect(acc).toBeVisible();
		const accIcon = acc.locator(".ico");
		const closed = await accIcon.evaluate((el) => getComputedStyle(el).transform);
		await acc.click();
		await expect(box).toHaveAttribute("open", "");
		expect(
			await accIcon.evaluate((el) => getComputedStyle(el).transform),
		).not.toBe(closed);
		await acc.click();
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
// the colour. Lab "Thanh lịch tối giản" (03/11): phones swipe through the photos with dots under them; laptops show
// every photo of the colour in two columns. EA26.147 has 3 (Xanh), 2 (Vàng) and 1 (Cam) photos.
for (const width of [390, 1440])
	test(`gallery shows only the chosen colour's photos at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(productPath("so-mi-co-duc-ea26-147"));
		const slides = page.locator(".gallery-slide");
		const dots = page.locator(".gallery-dots i");
		const track = page.locator(".product-gallery-track");
		const shown = () =>
			track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth));
		const swatch = (c: string) =>
			page.getByRole("button", { name: `Chọn màu ${c}`, exact: true });
		await expect(swatch("Xanh")).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator(".variant-section p strong").first()).toHaveText(
			"Xanh",
		);
		await expect(slides).toHaveCount(3);
		if (width < 760) {
			await expect(dots).toHaveCount(3);
			// Moving through the photos never changes the colour.
			await track.focus();
			await page.keyboard.press("ArrowRight");
			await page.keyboard.press("ArrowRight");
			await page.keyboard.press("ArrowRight");
			await expect.poll(shown).toBe(2);
			await expect(dots.nth(2)).toHaveClass("on");
		} else {
			await expect(page.locator(".gallery-dots")).toBeHidden();
			const [a, b] = [
				await slides.nth(0).boundingBox(),
				await slides.nth(1).boundingBox(),
			];
			expect(Math.abs(a!.y - b!.y)).toBeLessThanOrEqual(1);
		}
		await expect(swatch("Xanh")).toHaveAttribute("aria-pressed", "true");
		// A size chosen before switching colour is kept when the new colour has it.
		await page
			.getByRole("button", { name: "Chọn size M", exact: true })
			.click();
		await swatch("Vàng").click();
		await expect(slides).toHaveCount(2);
		if (width < 760) await expect.poll(shown).toBe(0);
		await expect(
			page.getByRole("button", { name: "Chọn size M", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		// One photo: no dots.
		await swatch("Cam").click();
		await expect(slides).toHaveCount(1);
		await expect(dots).toHaveCount(0);
		// The zoom view can switch colour, and returns focus where it was opened.
		const zoom = page.getByRole("button", {
			name: "Phóng to ảnh · Cam",
			exact: true,
		});
		await zoom.click();
		const dialog = page.getByRole("dialog", { name: "Xem ảnh" });
		await expect(dialog).toContainText("Cam · EA26.147");
		await dialog.getByRole("button", { name: "Xanh", exact: true }).click();
		await expect(dialog).toContainText("Xanh · 1 / 3 · EA26.147");
		await page.keyboard.press("Escape");
		await expect(swatch("Xanh")).toHaveAttribute("aria-pressed", "true");
		await expect(slides).toHaveCount(3);
		await page.screenshot({
			path: `docs/release/screenshots/product-gallery-${width}.png`,
		});
	});
// Lab layout on laptops: two photo columns on the left, the details on the right with room between them, nothing
// sideways; a one-photo colour keeps the same columns.
for (const [width, height] of [
	[1024, 640],
	[1280, 720],
	[1440, 733],
	[1920, 960],
] as const)
	test(`laptop gallery: photos left in two columns at ${width}x${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.goto(productPath("so-mi-co-duc-ea26-147"));
		const box = (selector: string) =>
			page
				.locator(selector)
				.first()
				.boundingBox()
				.then((b) => b!);
		const photos = await box(".product-gallery-track");
		const panel = await box(".product-panel");
		// Lab multi-size layer (owner 03/11): the gap follows the width, 32px at its smallest.
		expect(panel.x).toBeGreaterThanOrEqual(photos.x + photos.width + 32);
		const first = await box(".gallery-slide");
		expect(Math.abs(first.height / first.width - 4 / 3)).toBeLessThan(0.02);
		await expect(page.locator(".gallery-dots")).toBeHidden();
		await noSidewaysOverflow(page);
		await page
			.getByRole("button", { name: "Chọn màu Cam", exact: true })
			.click();
		expect((await box(".product-gallery-track")).x).toBe(photos.x);
		expect((await box(".product-panel")).x).toBe(panel.x);
		await noSidewaysOverflow(page);
	});
async function noSidewaysOverflow(page: import("@playwright/test").Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
}
// Owner 28/10: product pages hide the TabBar on phones, so the bag sits beside the pinned search; it shows the
// count after adding and stays reachable after the toast closes and while scrolling. Desktop keeps its own bag.
for (const [width, height] of [
	[360, 740],
	[390, 844],
	[430, 932],
	[759, 800],
] as const)
	test(`phone header: menu, wordmark, search and bag in one row at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.goto(productPath("so-mi-co-duc-ea26-147"));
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
		await expect(page.locator(".site-header")).toHaveCount(0);
	});
test("laptop header has one bag", async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 800 });
	await page.goto("/");
	await expect(
		page
			.locator(".site-header")
			.getByRole("link", { name: "Giỏ hàng", exact: true }),
	).toHaveCount(1);
	await expect(
		page
			.locator(".header-actions")
			.getByRole("link", { name: "Giỏ hàng", exact: true }),
	).toBeVisible();
});

for (const [width, height] of [
	[390, 844],
	[1512, 767],
] as const)
	test(`a long Nhanh name stays two lines with "…" and a ▾ for the whole name; the top bar reads like the lab at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		// Lab top bar, word for word (owner 04/11 "theo thiết kế").
		const top = page.locator(".top.announcement");
		await expect(top).toContainText("Miễn phí giao từ 500.000 ₫");
		if (width >= 760) {
			await expect(top).toContainText("Đổi size 7 ngày");
			await expect(top).toContainText("Kiểm hàng khi nhận");
		}
		const title = page.getByRole("heading", { level: 1 });
		const more = page.locator(".ptitle-more");
		// A short name: no ▾.
		await expect(title).toHaveText("Chân váy chữ A xòe");
		await expect(more).toHaveCount(0);
		const long =
			"Set Bộ Nữ Công Sở Áo Tay Ngắn Cổ Sơ Mi Phối Trắng Kết Hợp Chân Váy Xếp Ly Dài Màu Ghi Cao Cấp Thanh Lịch Dự Tiệc";
		await title.evaluate((h, text) => {
			h.textContent = text;
		}, long);
		await expect(more).toBeVisible();
		await expect(more).toHaveAttribute("aria-expanded", "false");
		const lines = () =>
			title.evaluate((h) =>
				Math.round(
					h.getBoundingClientRect().height /
						Number.parseFloat(getComputedStyle(h).lineHeight),
				),
			);
		expect(await lines()).toBe(2);
		// The ▾ is a full tap target and sits beside the title, never over it.
		const box = (await more.boundingBox())!;
		const head = (await title.boundingBox())!;
		expect(box.width).toBeGreaterThanOrEqual(44);
		expect(box.x).toBeGreaterThanOrEqual(head.x + head.width - 1);
		await more.click();
		await expect(more).toHaveAttribute("aria-expanded", "true");
		expect(await lines()).toBeGreaterThan(2);
		await more.click();
		expect(await lines()).toBe(2);
		// Nothing on the page is pushed sideways.
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBeLessThanOrEqual(width);
	});
