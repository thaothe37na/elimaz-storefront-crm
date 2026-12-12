import { expect, type Page, test } from "@playwright/test";

/**
 * Search-engine data (owner 08/11): canonical links, own descriptions, schema.org JSON-LD and a complete sitemap.
 * None of it is visible; these checks read the page head and the JSON-LD blocks the way Google does.
 */
async function jsonLd(page: Page) {
	const blocks = await page
		.locator('script[type="application/ld+json"]')
		.allTextContents();
	return blocks.flatMap((text) => {
		const data = JSON.parse(text);
		return Array.isArray(data) ? data : [data];
	});
}
const canonical = (page: Page) =>
	page.locator('link[rel="canonical"]').getAttribute("href");

test("home: one canonical without ad parameters, shop and site search data", async ({
	page,
}) => {
	await page.goto("/?fbclid=abc&utm_source=facebook");
	expect(new URL((await canonical(page))!).search).toBe("");
	const data = await jsonLd(page);
	const org = data.find((d) => d["@type"] === "Organization");
	const site = data.find((d) => d["@type"] === "WebSite");
	expect(org).toMatchObject({ name: "ELIMAZ" });
	expect(org.logo).toMatch(/\/icon\.png$/);
	expect(site.potentialAction.target.urlTemplate).toMatch(
		/\/tim-kiem\?q=\{search_term_string\}$/,
	);
});

test("product page: canonical without ?mau=, Product data matching the page, breadcrumbs", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (m) => {
		if (m.type() === "error" && /hydrat/i.test(m.text())) errors.push(m.text());
	});
	await page.goto("/san-pham");
	// WebKit reports a fetch cancelled by the next navigation as a page error; let the list page finish first.
	await page.waitForLoadState("networkidle");
	const href = await page
		.locator('a[href^="/san-pham/"]')
		.first()
		.getAttribute("href");
	const path = href!.split("?")[0];
	await page.goto(`${path}?mau=XANH`);
	expect(new URL((await canonical(page))!).pathname).toBe(path);
	expect(new URL((await canonical(page))!).search).toBe("");

	const name = (await page.locator("h1#product-title").textContent())!.trim();
	const description = await page
		.locator('meta[name="description"]')
		.getAttribute("content");
	expect(description!.startsWith(name)).toBe(true);
	expect(description!.length).toBeLessThanOrEqual(160);

	const data = await jsonLd(page);
	const product = data.find((d) => d["@type"] === "Product");
	// The snippet names a price only outside a sale (a sale price would outlive the sale in Google).
	if (product.offers.priceValidUntil) expect(description).not.toMatch(/giá/);
	else expect(description).toMatch(/giá (từ )?[\d.]+\s₫/);
	expect(product.name).toBe(name);
	expect(product.url).toMatch(new RegExp(`${path}$`));
	expect(product.image.length).toBeGreaterThan(0);
	expect(product.offers.priceCurrency).toBe("VND");
	expect(product.offers.availability).toMatch(
		/schema\.org\/(InStock|OutOfStock)$/,
	);
	// The price Google reads is one the shopper sees on the page.
	const price = product.offers.price ?? product.offers.lowPrice;
	const shown = new Intl.NumberFormat("vi-VN").format(price);
	await expect(page.locator("main")).toContainText(shown);

	const crumbs = data.find((d) => d["@type"] === "BreadcrumbList");
	const items = crumbs.itemListElement;
	expect(items[0].name).toBe("Trang chủ");
	expect(items.at(-1).name).toBe(name);
	expect(items.map((i: { position: number }) => i.position)).toEqual(
		items.map((_: unknown, i: number) => i + 1),
	);
	expect(errors).toEqual([]);
});

test("category list: own title and description, filters and sort point to the category", async ({
	page,
}) => {
	await page.goto("/san-pham");
	const link = page.locator('a[href*="/san-pham?categoryId="]').first();
	const categoryId = new URL(
		(await link.getAttribute("href"))!,
		"http://x",
	).searchParams.get("categoryId")!;
	await page.goto(
		`/san-pham?categoryId=${categoryId}&sort=price-asc&variantSize=M&utm_source=zalo`,
	);
	const url = new URL((await canonical(page))!);
	expect(url.pathname + url.search).toBe(`/san-pham?categoryId=${categoryId}`);
	const name = (await page.locator("h1").first().textContent())!.trim();
	await expect(page).toHaveTitle(
		new RegExp(`^${name} – Thời trang (công sở )?nữ · ELIMAZ$`),
	);
	const description = await page
		.locator('meta[name="description"]')
		.getAttribute("content");
	expect(description).toMatch(new RegExp(`^${name} ELIMAZ: \\d+ mẫu`));
});

test("a category id that no longer exists points to the whole catalogue", async ({
	page,
}) => {
	await page.goto("/san-pham?categoryId=nhanh-cat-da-xoa&sort=newest");
	const url = new URL((await canonical(page))!);
	expect(url.pathname + url.search).toBe("/san-pham");
});

test("searches stay out of the index, their product links are still followed", async ({
	page,
}) => {
	for (const url of ["/tim-kiem?q=so+mi", "/san-pham?q=so+mi"]) {
		await page.goto(url);
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
			"content",
			/noindex, follow/,
		);
	}
});

test("info pages: own description and canonical; a page still being written stays out", async ({
	page,
}) => {
	await page.goto("/thong-tin/giao-hang");
	expect(
		await page.locator('meta[name="description"]').getAttribute("content"),
	).toMatch(/^Chính sách vận chuyển ELIMAZ: /);
	expect(new URL((await canonical(page))!).pathname).toBe(
		"/thong-tin/giao-hang",
	);
	await page.goto("/thong-tin/lien-he");
	await expect(page).toHaveTitle("Liên hệ · ELIMAZ");
	await page.goto("/thong-tin/kiem-hang");
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
		"content",
		/noindex/,
	);
});

test("sitemap lists every model with photos (not only the first 100), the categories and the info pages", async ({
	request,
}) => {
	const xml = await (await request.get("/sitemap.xml")).text();
	test.skip(!xml.includes("<loc>"), "SITE_URL is not set for this server");
	// Every page of the public catalogue, following its cursor.
	type Item = { slug: string; mediaStatus: string };
	const items: Item[] = [];
	let cursor: string | null = null;
	do {
		const body = await (
			await request.get(
				"/commerce/v1/catalog?size=100" + (cursor ? `&cursor=${cursor}` : ""),
			)
		).json();
		items.push(...body.data.items);
		cursor = body.data.next;
	} while (cursor);
	const withPhotos = items.filter((p) => p.mediaStatus === "AVAILABLE");
	expect(withPhotos.length).toBeGreaterThan(0);
	for (const p of withPhotos)
		expect(xml).toContain(`/san-pham/${p.slug}</loc>`);
	// Models without photos stay out, as before.
	for (const p of items.filter((p) => p.mediaStatus !== "AVAILABLE"))
		expect(xml).not.toContain(`/san-pham/${p.slug}</loc>`);
	expect((xml.match(/\/san-pham\/[^<]+<\/loc>/g) ?? []).length).toBe(
		withPhotos.length,
	);
	expect(xml).toContain("/san-pham?categoryId=");
	expect(xml).toContain("/thong-tin/giao-hang</loc>");
	expect(xml).toContain("/cam-nang/");
	expect(xml).toContain("<image:loc>");
	// Never a search, cart, account or unfinished page.
	expect(xml).not.toMatch(/tim-kiem|gio-hang|tai-khoan|dat-hang|kiem-hang/);
});
