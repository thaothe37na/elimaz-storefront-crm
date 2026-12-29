// The shop's article in "Thông tin sản phẩm" (owner 29/12, mockup "Mô tả trong Thông tin sản phẩm"): points and facts
// first, then the article with its headings, photos and lists; a long one is cut with "Xem thêm".
import { expect, type Page, test } from "@playwright/test";
import { onCrm, productPath } from "./fixture-ids";

// Articles live in the fixture (src/server/commerce/fixture.ts fixtureArticles); the CRM seed carries none.
test.skip(onCrm, "the CRM seed has no articles");

const LONG = "quan-suong-tron",
	SHORT = "chan-vay-dang-dai-cap-cao",
	NONE = "so-mi-co-duc-mau-nau";
const info = (page: Page) =>
	page.locator(".product-information > details").first();
const article = (page: Page) => info(page).locator(".pd-article-body");
const noSideScroll = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [width, height] of [
	[360, 780],
	[390, 844],
	[820, 1180],
	[1512, 767],
])
	test(`long article: cut, opened and folded again at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await page.goto(productPath(LONG));
		await expect(info(page).locator("dl.spec + .pd-article")).toBeVisible();
		const more = info(page).getByRole("button", { name: "Xem thêm" });
		await expect(more).toHaveAttribute("aria-expanded", "false");
		expect((await article(page).boundingBox())!.height).toBe(320);
		await more.click();
		const fold = info(page).getByRole("button", { name: "Thu gọn" });
		await expect(fold).toHaveAttribute("aria-expanded", "true");
		await expect(
			article(page).getByRole("heading", { name: "Bảo quản" }),
		).toBeVisible();
		await expect(article(page)).toContainText("Là ở mặt trái & nhiệt độ thấp");
		// Photos: the article's column on phones, at most 480px on wider screens, never stretched.
		const photo = article(page).locator("img").first();
		await photo.scrollIntoViewIfNeeded();
		await expect
			.poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth))
			.toBeGreaterThan(0);
		const box = (await photo.boundingBox())!;
		const column = (await article(page).boundingBox())!;
		expect(box.width).toBeCloseTo(Math.min(column.width, 480), 0);
		expect(await noSideScroll(page)).toBe(true);
		await fold.scrollIntoViewIfNeeded();
		await fold.click();
		await expect(more).toHaveAttribute("aria-expanded", "false");
		expect((await article(page).boundingBox())!.height).toBe(320);
		await expect(
			article(page).getByRole("heading", { name: "Chất liệu và cảm giác mặc" }),
		).toBeInViewport();
	});

test("short article shows whole, without a button; no article, no block", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(productPath(SHORT));
	await expect(article(page)).toContainText("Dáng dài, cạp cao");
	await expect(info(page).locator(".pd-article button")).toHaveCount(0);
	await expect(article(page)).not.toHaveClass(/is-cut/);
	await page.goto(productPath(NONE));
	await expect(info(page).locator("dl.spec")).toBeVisible();
	await expect(info(page).locator(".pd-article")).toHaveCount(0);
});

test("photos still on their way: the article is already cut, and stays so when they arrive", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	let release = () => {};
	const held = new Promise<void>((r) => {
		release = r;
	});
	await page.route("**/media/fixture/product-*.jpg", async (r) => {
		await held;
		await r.continue();
	});
	await page.goto(productPath(LONG), { waitUntil: "domcontentloaded" });
	const more = info(page).getByRole("button", { name: "Xem thêm" });
	await more.scrollIntoViewIfNeeded();
	expect((await article(page).boundingBox())!.height).toBe(320);
	release();
	await expect
		.poll(() =>
			article(page)
				.locator("img")
				.first()
				.evaluate((i: HTMLImageElement) => i.naturalWidth),
		)
		.toBeGreaterThan(0);
	expect((await article(page).boundingBox())!.height).toBe(320);
	await expect(more).toBeVisible();
});

test("a photo that cannot load leaves no broken picture or caption", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.route("**/media/fixture/product-5.jpg", (r) => r.abort());
	await page.goto(productPath(LONG));
	await info(page).getByRole("button", { name: "Xem thêm" }).click();
	await article(page).scrollIntoViewIfNeeded();
	await expect(article(page).locator("figcaption")).toBeHidden();
	await expect(article(page).locator("figure:visible")).toHaveCount(1);
});

test("the page source carries the article; lists do not", async ({
	request,
}) => {
	const html = await (await request.get(productPath(LONG))).text();
	expect(html).toContain("<h2>Gợi ý phối đồ</h2>");
	// No "Mô tả ngắn" on this model: the search snippet uses the article's own lines.
	expect(html).toMatch(/<meta name="description"[^>]*Mặt vải mịn/);
	expect(await (await request.get("/san-pham")).text()).not.toContain(
		"Gợi ý phối đồ",
	);
});
