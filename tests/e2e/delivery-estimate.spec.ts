import { expect, test } from "@playwright/test";
import { productPath, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Fixture mode stands in for the CRM delivery times with 3–5 days.
const dates = /Thứ (Hai|Ba|Tư|Năm|Sáu|Bảy)|Chủ nhật/;

test("product page shows the expected delivery dates merged with the delivery row", async ({
	page,
}) => {
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	const block = page.locator(".delivery-estimate");
	await expect(block).toContainText("Dự kiến nhận hàng:");
	await expect(block.locator("strong")).toContainText(dates);
	await expect(block).toContainText("Miễn phí giao từ 500.000");
	await expect(block).toContainText("Thanh toán khi nhận hàng");
	// The old separate "Giao hàng" row is gone (no duplicate).
	await expect(
		page.getByRole("button", { name: /^Giao hàng Miễn phí/ }),
	).toHaveCount(0);
	// The row itself is the button (lab "Thanh lịch tối giản" perks row).
	await block.click();
	await expect(
		page.getByRole("dialog", { name: "Thông tin giao hàng" }),
	).toBeVisible();
});

test("checkout shows the expected delivery dates for the chosen province", async ({
	page,
}) => {
	await page.goto("/");
	await page.evaluate((v: Record<string, string>) =>
		localStorage.setItem(
			"elimaz-cart-v1",
			JSON.stringify({
				version: 1,
				lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
			}),
		), variantIds("test-skirt-navy-xl"));
	await page.goto("/dat-hang");
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	const line = page.locator("#shipping-section .delivery-estimate");
	await expect(line).toContainText(
		"Dự kiến nhận hàng tại Tỉnh/thành thử nghiệm A:",
	);
	await expect(line.locator("strong")).toContainText(dates);
});

// Owner 06/11 (review items 2–4): the date range never breaks inside, each tick keeps to its words with no hanging
// "·"; on phones "Đánh giá sản phẩm" stays on one line with the sign-in link under it; "Hướng dẫn chọn size" has a
// 44px tap area without moving anything.
for (const width of [360, 390, 430, 768, 1024, 1512])
	test(`product page delivery line, reviews heading and size guide link at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		const block = page.locator(".delivery-estimate");
		await expect(block.locator("strong")).toContainText(dates);
		const d = await block.evaluate((el) => {
			const strong = el.querySelector("strong")!;
			const lh = Number.parseFloat(getComputedStyle(strong).lineHeight);
			const checks = [...el.querySelectorAll("small .de-chk")].map((c) => ({
				lines: Math.round(c.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(c).lineHeight)),
				tick: c.firstElementChild?.tagName.toLowerCase(),
				text: c.textContent?.replace(/\s+/g, " ").trim(),
			}));
			return {
				rangeLines: Math.round(strong.getBoundingClientRect().height / lh),
				checks,
				dots: /·/.test(el.querySelector("small")!.textContent ?? ""),
			};
		});
		expect(d.rangeLines).toBe(1);
		expect(d.dots).toBe(false);
		expect(d.checks.map((c) => c.text)).toEqual([
			"Miễn phí giao từ 500.000 ₫",
			"Thanh toán khi nhận hàng",
		]);
		for (const c of d.checks) expect(c).toMatchObject({ lines: 1, tick: "svg" });

		const link = page.getByRole("link", { name: "Đăng nhập để đánh giá" });
		await link.scrollIntoViewIfNeeded();
		const heading = page.locator("#reviews-heading");
		const h = await heading.evaluate((el) => ({
			lines: Math.round(el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight)),
		}));
		expect(h.lines).toBe(1);
		const hb = (await heading.boundingBox())!;
		const lb = (await link.boundingBox())!;
		if (width < 600) {
			// Under the heading, lined up with it on the left.
			expect(lb.y).toBeGreaterThanOrEqual(hb.y + hb.height - 1);
			expect(Math.abs(lb.x - hb.x)).toBeLessThanOrEqual(1);
		} else {
			expect(lb.x).toBeGreaterThan(hb.x + hb.width);
		}

		const guide = page.locator(".pinfo .opt-h").getByRole("button", { name: "Hướng dẫn chọn size" });
		const gb = (await guide.boundingBox())!;
		expect(gb.height).toBeGreaterThanOrEqual(44);
		// The tap area takes no room: the size buttons still start right under the heading.
		const head = (await page.locator(".pinfo .variant-section:has(.size-choices) .opt-h").boundingBox())!;
		expect(head.height).toBeLessThan(30);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
		).toBe(true);
	});
