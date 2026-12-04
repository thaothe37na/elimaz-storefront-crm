import { expect, type Page, test } from "@playwright/test";
import { openSearch } from "./search";
import { categoryId, productPath, variantId } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

/**
 * Layout matrix (owner rule 2026-10-24: "cover hết toàn bộ case"): every cart size, very long names and big
 * quantities, on every common width from small phones to wide desktops. Each case checks the things that broke
 * before: sideways overflow, content leaving the screen, sticky panels sliding under the header, the main button
 * off-screen, fixed bars hiding the end of the page.
 */
const widths = [
	[320, 640],
	[360, 740],
	[390, 844],
	[414, 896],
	[844, 390], // phone turned sideways: little height for sticky bars
	[768, 1024],
	[1024, 768],
	[1280, 800],
	[1440, 900],
	[1920, 1080],
] as const;
const variants = [
	variantId("test-shirt-147-0-m"),
	variantId("test-shirt-147-1-m"),
	variantId("test-shirt-147-2-m"),
	variantId("test-pants-plain-0-m"),
	variantId("test-pants-plain-1-m"),
	variantId("test-pants-plain-2-m"),
	variantId("test-skirt-long-0-m"),
	variantId("test-shirt-collar-0-s"),
];
const LONG =
	"Sơ mi lụa cổ đức tay dài phối nơ cổ chất liệu cao cấp mềm mại thoáng mát dành cho dân văn phòng và giáo viên phiên bản giới hạn";
const carts = {
	"1 món": variants.slice(0, 1).map((v) => ({ variantId: v, quantity: 1 })),
	"3 món": variants.slice(0, 3).map((v) => ({ variantId: v, quantity: 1 })),
	"4 món": variants.slice(0, 4).map((v) => ({ variantId: v, quantity: 1 })),
	"8 món": variants.map((v) => ({ variantId: v, quantity: 1 })),
	"8 món, tên dài, SL lớn": variants.map((v) => ({
		variantId: v,
		quantity: 5,
	})),
};

async function setCart(
	page: Page,
	lines: { variantId: string; quantity: number }[],
) {
	await page.goto("/san-pham");
	await page.evaluate(
		(lines) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({ version: 1, lines }),
			),
		lines,
	);
}
/** Very long product names, as Nhanh may hold them: rewrite the cart's product lookup on its way in. */
async function longNames(page: Page) {
	await page.route("**/commerce/v1/cart-products?*", async (route) => {
		const res = await route.fetch();
		const body = await res.json();
		for (const p of body.data.items) p.name = LONG;
		await route.fulfill({ response: res, json: body });
	});
}
async function noSidewaysOverflow(page: Page, what: string) {
	const bad = await page.evaluate(() => {
		if (document.documentElement.scrollWidth > innerWidth + 1)
			return `page ${document.documentElement.scrollWidth}px > ${innerWidth}px`;
		const offenders = [
			...document.querySelectorAll(
				".focus-header *, .site-header *, .cart-item *, .cart-summary *, .checkout-summary *, .cart-total-bar *, .order-dock *, .product-card *, .dialog-content *",
			),
		].filter((el) => {
			const r = el.getBoundingClientRect();
			if (!r.width || getComputedStyle(el).visibility === "hidden")
				return false;
			// Horizontal scrollers (chips, galleries) may hold items past the edge by design.
			if (
				el.closest(
					".quick-filters, .category-tabs, .gallery, .search-suggestions, .search-keywords, .rail, .chips",
				)
			)
				return false;
			return r.left < -1 || r.right > innerWidth + 1;
		});
		return offenders.length
			? offenders
					.slice(0, 3)
					.map((el) => `${el.tagName}.${el.className}`)
					.join(", ")
			: "";
	});
	expect(bad, `${what}: content outside the screen`).toBe("");
}
async function stickyClearOfHeader(page: Page, selector: string, what: string) {
	// Where a sticky panel stops must be below the header, or it slides under it while stuck.
	const gap = await page.evaluate((selector) => {
		const head = document.querySelector(".focus-header, .site-header");
		const panel = document.querySelector(selector);
		if (!head || !panel) return 0;
		const style = getComputedStyle(panel);
		if (style.position !== "sticky") return 0;
		return Number.parseFloat(style.top) - head.getBoundingClientRect().height;
	}, selector);
	expect(
		gap,
		`${what}: sticky panel stops under the header`,
	).toBeGreaterThanOrEqual(0);
}
async function endNotHidden(page: Page, bar: string, what: string) {
	const bars = page.locator(bar);
	if (!(await bars.count()) || !(await bars.first().isVisible())) return;
	// Only a bar fixed to the screen can hide the end of the page (desktop keeps the dock in the summary).
	if (
		(await bars.first().evaluate((el) => getComputedStyle(el).position)) !==
		"fixed"
	)
		return;
	await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
	await page.waitForTimeout(250);
	// Laptops: the bar slides in only while the summary's own button is out of sight; at the end of the page that
	// button is back in view and the bar has gone back into the summary, so nothing can be covered.
	await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
	await page.waitForTimeout(250);
	const covered = await page.evaluate((bar) => {
		const el = document.querySelector(bar);
		if (!el || getComputedStyle(el).position !== "fixed") return 0;
		if (getComputedStyle(el).visibility === "hidden") return 0;
		const fixed = el.getBoundingClientRect();
		const last = document
			.querySelector(".focus-footer")
			?.getBoundingClientRect();
		return fixed && last ? last.bottom - fixed.top : 0;
	}, bar);
	expect(
		covered,
		`${what}: the end of the page hides behind ${bar}`,
	).toBeLessThanOrEqual(1);
	await page.evaluate(() => scrollTo(0, 0));
}

for (const [width, height] of widths)
	test.describe(`${width}×${height}`, () => {
		test.beforeEach(async ({ page }) => {
			await page.setViewportSize({ width, height });
		});
		for (const [name, lines] of Object.entries(carts))
			test(`cart and checkout, ${name}`, async ({ page }) => {
				const label = `${width}px ${name}`;
				if (name.includes("tên dài")) await longNames(page);
				await setCart(page, lines);
				await page.goto("/gio-hang");
				await expect(page.locator(".cart-item")).toHaveCount(lines.length);
				await page.waitForTimeout(300);
				await noSidewaysOverflow(page, label + " cart");
				await stickyClearOfHeader(page, ".cart-summary", label + " cart");
				await endNotHidden(page, ".cart-total-bar", label + " cart");
				// The way to checkout is on screen without scrolling: the bar on phones, the summary on desktop.
				// Lab layout from 760px; short landscape screens keep the bar too.
				const go =
					width < 760 || height < 560
						? page
								.locator(".cart-total-bar")
								.getByRole("link", { name: "Đặt hàng" })
						: page
								.locator(".cart-summary")
								.getByRole("link", { name: /^Đặt hàng \(/ });
				await expect(go).toBeInViewport();

				await page.goto("/dat-hang");
				await expect(page.locator(".checkout-summary")).toBeVisible();
				await page.waitForTimeout(400);
				await noSidewaysOverflow(page, label + " checkout");
				await stickyClearOfHeader(
					page,
					".checkout-summary",
					label + " checkout",
				);
				await endNotHidden(page, ".order-dock", label + " checkout");
				// "Đặt hàng" and the total are on screen on load for any number of lines.
				const order = page
					.locator(".order-dock")
					.getByRole("button", { name: "Đặt hàng" });
				// Phones: the dock with "Đặt hàng" is always on screen.
				if (width < 760 || height < 560) await expect(order).toBeInViewport();
				if (width >= 760) {
					// Desktop keeps the full order list open (owner chose this layout, 2026-10-24).
					await expect(page.locator(".summary-toggle")).toHaveAttribute(
						"open",
						"",
					);
					await expect(page.locator(".checkout-products article")).toHaveCount(
						lines.length,
					);
				}
				if ((width === 390 || width === 1440) && lines.length === 8)
					await page.screenshot({
						path: `docs/release/screenshots/matrix-checkout-${width}-${name.includes("dài") ? "long" : "8"}.png`,
						fullPage: false,
					});
				if (width < 760) {
					// Phones: the list opens from the arrow and shows every line.
					await page.locator(".summary-toggle summary").click();
					await expect(page.locator(".checkout-products article")).toHaveCount(
						lines.length,
					);
					await noSidewaysOverflow(page, label + " checkout opened");
				}
			});
		test("product list, chips, filters, empty result, quick add, search panel", async ({
			page,
		}) => {
			const label = `${width}px`;
			await page.goto("/san-pham");
			await noSidewaysOverflow(page, label + " list");
			if (width >= 1000) {
				// Laptops (owner 04/11, SHEIN): the filter column beside the list replaces the Size / Màu chips.
				const side = page.getByRole("complementary", {
					name: "Bộ lọc sản phẩm",
				});
				await expect(side).toBeVisible();
				await side.getByRole("checkbox", { name: /^M\b/ }).check();
			} else {
				await page.getByRole("button", { name: "Size", exact: true }).click();
				const sheet = page.getByRole("dialog", { name: "Size" });
				// Nothing chosen yet: "Xem tất cả" (07/11 audit G2-09).
				await expect(
					sheet.getByRole("button", { name: /^Xem (\d+ sản phẩm|tất cả)$/ }),
				).toBeInViewport();
				// Tablets: the sheet slides in; measure once it has arrived.
				await sheet.evaluate((el) =>
					Promise.all(
						el.getAnimations({ subtree: true }).map((a) => a.finished),
					),
				);
				await noSidewaysOverflow(page, label + " size sheet");
				await sheet.getByRole("button", { name: /^Size M,/ }).click();
				await sheet.getByRole("button", { name: /^Xem \d+ sản phẩm$/ }).click();
			}
			await expect(page).toHaveURL(/variantSize=M/);
			await noSidewaysOverflow(page, label + " filtered");
			await page.goto(
				"/san-pham?variantSize=S&color=" + encodeURIComponent("Tím"),
			);
			await expect(page.locator(".filter-empty")).toBeVisible();
			await noSidewaysOverflow(page, label + " empty result");
			await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
			await page
				.locator(".product-card")
				.first()
				.getByRole("button", { name: /^Thêm nhanh/ })
				.click();
			const quick = page.locator(".dialog-quick");
			await expect(quick).toBeVisible();
			await quick.evaluate((el) =>
				Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
			);
			await expect(
				quick.getByRole("button", {
					name: /Thêm vào giỏ hàng|Chọn size để thêm/,
				}),
			).toBeInViewport();
			await noSidewaysOverflow(page, label + " quick add");
			await page.keyboard.press("Escape");
			await page.goto("/");
			await openSearch(page);
			await expect(page.getByText("Gợi ý tìm kiếm")).toBeVisible();
			await noSidewaysOverflow(page, label + " search panel");
		});
	});

test("reduced motion: cart, checkout and quick add still work and fit", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.setViewportSize({ width: 390, height: 844 });
	await setCart(page, carts["3 món"]);
	await page.goto("/gio-hang");
	await expect(page.locator(".cart-item")).toHaveCount(3);
	await noSidewaysOverflow(page, "reduced motion cart");
	await page.goto("/dat-hang");
	await expect(
		page.locator(".order-dock").getByRole("button", { name: "Đặt hàng" }),
	).toBeInViewport();
	await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
	await page
		.locator(".product-card")
		.first()
		.getByRole("button", { name: /^Thêm nhanh/ })
		.click();
	await expect(page.locator(".dialog-quick")).toBeVisible();
	await noSidewaysOverflow(page, "reduced motion quick add");
});

// Lab "Thanh lịch tối giản" (owner 03/11/2026): on laptops the photos stay in view beside the details (both columns
// stick under the header), so the longer buy panel never leaves an empty band. Phones keep the single column.
for (const [width, height] of [
	[1024, 768],
	[1440, 900],
	[1920, 1080],
] as const)
	test(`product photos stay beside the details at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		for (const slug of ["chan-vay-chu-a-xoe", "quan-suong-khoa-suon"]) {
			await page.goto(productPath(slug));
			await page.waitForTimeout(500);
			const layout = await page.evaluate(() => {
				const gallery =
					document.querySelector(".product-gallery")?.parentElement;
				const panel = document.querySelector(".product-panel");
				return gallery && panel
					? {
							sticky: getComputedStyle(gallery).position,
							side:
								panel.getBoundingClientRect().left >=
								gallery.getBoundingClientRect().right,
							inPanel: !!panel.querySelector(".product-information"),
						}
					: null;
			});
			expect(layout, slug).toEqual({
				sticky: "sticky",
				side: true,
				inPanel: true,
			});
			await noSidewaysOverflow(page, `${width}px ${slug}`);
		}
	});

// Owner 2026-10-25: on phones "Mẫu mới nên thử" is one swipe row showing every product; desktop keeps the grid.
