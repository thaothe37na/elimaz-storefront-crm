import { expect, type Page, test } from "@playwright/test";
import { productPath, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Owner 06/11 ("A, cả giỏ", mockup "nút Đặt hàng"): on phones "Đặt hàng" in the bottom bar takes the right half of the
// checkout bar, and of the cart bar beside "Tất cả" and the total — 50px tall, 15px bold (it was ~99px wide, 14px).
// Laptops keep their own bar (the button column stays 332px wide, as before).
async function seed(page: Page) {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 4 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
}

async function measure(page: Page, bar: string) {
	const box = page.locator(`${bar}:visible`).first();
	await expect(box).toBeVisible();
	const btn = box.locator(".btn").first();
	await expect(btn).toBeVisible();
	const b = (await btn.boundingBox())!;
	const r = (await box.boundingBox())!;
	const font = await btn.evaluate((e) => {
		const cs = getComputedStyle(e);
		return [Number.parseFloat(cs.fontSize), Number(cs.fontWeight)];
	});
	return { b, r, font };
}

for (const width of [360, 390]) {
	test(`checkout bar: "Đặt hàng" takes half the bar at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await seed(page);
		await page.goto("/dat-hang");
		await page.evaluate(() => scrollTo(0, 500));
		const { b, r, font } = await measure(page, ".odock");
		expect(Math.round(b.height)).toBe(50);
		expect(font).toEqual([15, 700]);
		// Right half of the bar (12px padding each side, 10px gap).
		expect(b.width).toBeGreaterThanOrEqual((r.width - 34) / 2 - 1);
		expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});

	test(`cart bar: "Đặt hàng" is 50px and fills its column at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await seed(page);
		await page.goto("/gio-hang");
		await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
		const { b, r, font } = await measure(page, ".cart-total-bar");
		expect(Math.round(b.height)).toBe(50);
		expect(font).toEqual([15, 700]);
		expect(b.width).toBeGreaterThan(r.width * 0.3);
		expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width);
	});
}

test("laptop checkout bar keeps its button column", async ({ page }) => {
	await page.setViewportSize({ width: 1512, height: 767 });
	await seed(page);
	await page.goto("/dat-hang");
	// On laptops the summary stays in view, so the bar rarely slides in; its layout is checked directly.
	const cols = await page
		.locator(".odock")
		.first()
		.evaluate((e) => getComputedStyle(e).gridTemplateColumns);
	expect(cols.split(" ").at(-1)).toBe("332px");
});

// Owner 07/11 ("Chọn A", mockup "thanh mua sản phẩm"): on phones the product bar puts the price and size on one thin
// line on top, then the chat square and two equal 50px buttons, bold 15px. At 360px the price used to be cut.
for (const width of [360, 390]) {
	for (const picked of [false, true]) {
		test(`product bar at ${width}px, ${picked ? "size picked" : "no size yet"}`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(productPath("chan-vay-chu-a-xoe"));
			if (picked)
				await page
					.locator(".pinfo .sizes button:not([disabled])")
					.last()
					.click();
			await page.evaluate(() => scrollBy(0, 1600));
			const dock = page.locator(".product-sticky-buy");
			await expect(dock).toBeVisible();
			// Measure once the bar has finished sliding in.
			await expect
				.poll(() => dock.evaluate((e) => getComputedStyle(e).transform))
				.toBe("none");
			const add = (await dock.locator(".add-line").boundingBox())!;
			const buy = (await dock.locator(".buy-now").boundingBox())!;
			const info = (await dock.locator(".dk-i").boundingBox())!;
			const bar = (await dock.boundingBox())!;
			expect(Math.abs(add.width - buy.width)).toBeLessThanOrEqual(1);
			expect(Math.round(add.height)).toBe(50);
			expect(Math.round(buy.height)).toBe(50);
			expect(Math.abs(add.y - buy.y)).toBeLessThanOrEqual(1);
			// The price line sits above the buttons, across the bar, and is not cut.
			expect(info.y + info.height).toBeLessThanOrEqual(add.y);
			expect(buy.x + buy.width).toBeLessThanOrEqual(bar.x + bar.width);
			const price = dock.locator(".dk-meta .money");
			expect(
				await price.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
			).toBe(true);
			await expect(dock.locator(".dk-meta small")).toHaveText(
				picked ? /Size/ : "Chưa chọn size",
			);
			for (const b of [dock.locator(".add-line"), dock.locator(".buy-now")])
				expect(
					await b.evaluate((e) => {
						const cs = getComputedStyle(e);
						return [Number.parseFloat(cs.fontSize), Number(cs.fontWeight)];
					}),
				).toEqual([15, 700]);
		});
	}
}
