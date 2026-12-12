import { expect, test } from "@playwright/test";
import { onCrm, productPath, variantId, variantIds } from "../e2e/fixture-ids";
import { restoreFixtureStockOnCrm } from "../e2e/crm-staff";

restoreFixtureStockOnCrm();

// Task 218: the fixture programmes TEST-FLASH-* are not exported to the CRM. The flash sale is the second round
// (owner's decision pending), so playwright.crm.config.ts runs the CRM suites with FLASH_SALE_ENABLED=0
// (docs/tasks/task-218.md, "Không xuất (cố ý)" and the row "Mã giảm ELIMAZTHU10, flash TEST-FLASH-*").
const FLASH_ON_CRM =
	"flash sale = second round: no TEST-FLASH-* programme in the CRM, FLASH_SALE_ENABLED=0 (task-218)";

// Spec 22 with flags ON. Fixture programmes: TEST-FLASH-1 (skirt 449.000, running), TEST-FLASH-2 (upcoming), ELIMAZTHU10.
test("offers page shows the running programme with a countdown and its products", async ({
	page,
}) => {
	test.skip(onCrm, FLASH_ON_CRM);
	await page.goto("/uu-dai");
	await expect(page.locator(".offers-hero .eyebrow")).toHaveText(
		"Ưu đãi thử nghiệm",
	);
	await expect(page.locator(".offers-clock")).toContainText("Kết thúc sau");
	await expect(
		page.locator("#san-pham-uu-dai .product-card").first(),
	).toBeVisible();
	await expect(
		page.locator("footer").getByRole("link", { name: "Ưu đãi", exact: true }),
	).toBeVisible();
});
test("PDP shows the flash price, the struck list price and the end time", async ({
	page,
}) => {
	test.skip(onCrm, FLASH_ON_CRM);
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	await expect(page.locator(".discount-pill").first()).toBeVisible();
	await expect(page.locator(".pdp-sale-band")).toBeVisible();
	await expect(page.locator("main")).toContainText("449.000");
});
test("checkout: flash price is charged, voucher skips the sale item and freeship follows the threshold", async ({
	page,
}) => {
	test.skip(onCrm, FLASH_ON_CRM);
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [
						{ variantId: v["test-skirt-navy-xl"], quantity: 1 },
						{ variantId: v["test-shirt-pink-m"], quantity: 1 },
					],
				}),
			),
		variantIds("test-skirt-navy-xl", "test-shirt-pink-m"),
	);
	// Cart already charges the flash price (lab cart line: the discount tag and "Thành tiền" in red).
	await page.goto("/gio-hang");
	await expect(page.locator(".cart-item .ltag.sale").first()).toContainText(
		"Giảm 10%",
	);
	// Lab tag "Giảm 30% đến 20/11": the last day as day/month, never "20-11".
	const tag = await page.locator(".cart-item .ltag.sale").first().textContent();
	if (tag?.includes("đến")) expect(tag).toMatch(/đến \d{2}\/\d{2}$/);
	await expect(page.locator("main")).toContainText("848.000");
	// Owner 29/10: sale prices in red, the saving spelled out (cart and checkout).
	const RED = "rgb(192, 57, 43)";
	const sale = page.locator(".cart-line-total .money.sale").first();
	await expect(sale).toContainText("449.000");
	await expect(sale).toHaveCSS("color", RED);
	await expect(page.locator(".cart-summary .line-pair.discount")).toContainText(
		"50.000",
	);
	await expect(page.locator(".cart-summary .cart-saved")).toContainText(
		"Bạn tiết kiệm 50.000",
	);
	await page.goto("/dat-hang");
	const line = page.locator(".checkout-summary .checkout-price.is-sale");
	await expect(line.locator("b")).toContainText("449.000");
	await expect(line.locator("b")).toHaveCSS("color", RED);
	await expect(line.locator("s")).toContainText("499.000");
	await expect(
		page.locator(".checkout-summary .line-pair.discount").first(),
	).toContainText("50.000");
	await page.getByText("Nhập mã ưu đãi").click();
	await page.getByLabel("Mã ưu đãi").fill("SAIMA");
	await page.getByRole("button", { name: "Áp dụng" }).click();
	await expect(page.locator(".checkout-coupon [role=alert]")).toHaveText(
		"Mã ưu đãi không đúng hoặc không còn áp dụng.",
	);
	await page.getByLabel("Mã ưu đãi").fill("elimazthu10");
	await page.getByRole("button", { name: "Áp dụng" }).click();
	await expect(page.locator(".coupon-applied")).toContainText("ELIMAZTHU10");
	await expect(page.locator(".coupon-applied")).toContainText("39.900");
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử ưu đãi");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000000");
	await page
		.getByLabel("Số nhà, tên đường", { exact: true })
		.fill("Địa chỉ thử nghiệm");
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	const summary = page.locator(".checkout-summary");
	await expect(summary.getByTestId("coupon-line")).toContainText("39.900");
	// 449.000 (flash) + 399.000 − 39.900 = 808.100; merchandise ≥ 500.000 → free shipping.
	await expect(summary.getByTestId("checkout-total")).toContainText("808.100");
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/);
});
test("membership page and footer entry are visible while loyalty is on", async ({
	page,
}) => {
	await page.goto("/thanh-vien");
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "Tích điểm khi mua sắm cùng ELIMAZ",
		}),
	).toBeVisible();
	await expect(page.locator("main")).toContainText("1.000đ");
	await expect(
		page.locator("footer").getByRole("link", { name: "Thành viên" }),
	).toBeVisible();
});
for (const width of [800, 1000, 1280, 1512]) {
	// Owner 05/11 ("Bỏ mục Ưu đãi"): the menu row has no "Ưu đãi" entry, not even inside "Thêm", while offers run;
	// the flash sale block on the home carries them instead.
	test(`laptop menu has no "Ưu đãi" entry and stays on one row at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		const row = page.getByRole("navigation", { name: "Điều hướng chính" });
		await expect(row).toBeVisible();
		await expect(
			row.getByRole("link", { name: "Ưu đãi", exact: true }),
		).toHaveCount(0);
		const more = row.getByRole("button", { name: "Thêm" });
		if (await more.count()) {
			await more.click();
			await expect(
				page
					.locator("#desktop-nav-panel")
					.getByRole("link", { name: "Ưu đãi", exact: true }),
			).toHaveCount(0);
			await page.keyboard.press("Escape");
		}
		// One line, inside the window: no entry wraps and the row never scrolls.
		const box = await row.evaluate((nav) => ({
			overflow: nav.scrollWidth - nav.clientWidth,
			tall: [...nav.children].filter(
				(c) => c.getBoundingClientRect().height > 46,
			).length,
			right: Math.max(
				...[...nav.children].map((c) => c.getBoundingClientRect().right),
			),
		}));
		expect(box.overflow).toBeLessThanOrEqual(0);
		expect(box.tall).toBe(0);
		expect(box.right).toBeLessThanOrEqual(width);
	});
}

// Home flash sale, style C strip (owner 05/11; the old card grid is no longer on the home page — rewritten 07/11):
// every piece shows its sale price whole, keeps its quick add on the photo (a 44px tap area) and opens "Thêm nhanh".
for (const width of [360, 390, 430, 1512])
	test(`home flash sale strip at ${width}px: whole prices, quick add on the photo`, async ({
		page,
	}) => {
		test.skip(onCrm, FLASH_ON_CRM);
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		const strip = page.locator(".home-flash-strip");
		await strip.scrollIntoViewIfNeeded();
		await expect(strip).toBeVisible();
		const card = strip.locator(".hfs-w").first();
		const m = await card.evaluate((w) => {
			const photo = w.querySelector(".hfs-ph")!.getBoundingClientRect();
			const quick = w.querySelector(".hfs-qa")!.getBoundingClientRect();
			const price = w.querySelector(".hfs-p")! as HTMLElement;
			const hit = getComputedStyle(w.querySelector(".hfs-qa")!, "::before");
			return {
				// Its middle is on the photo (on laptops it sits on the photo's edge by design).
				quickOnPhoto:
					(quick.left + quick.right) / 2 >= photo.left &&
					(quick.left + quick.right) / 2 <= photo.right &&
					(quick.top + quick.bottom) / 2 >= photo.top &&
					(quick.top + quick.bottom) / 2 <= photo.bottom,
				priceWhole: price.scrollWidth <= price.clientWidth + 1,
				hitArea: hit.content !== "none",
			};
		});
		expect(m).toEqual({ quickOnPhoto: true, priceWhole: true, hitArea: true });
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		await card.getByRole("button", { name: /^Thêm nhanh/ }).click();
		await expect(page.locator(".dialog-quick")).toBeVisible();
	});

// Owner 05/11 ("căn lề bằng với bên dưới"): the flash sale title and pieces share the page gutter of the sections
// below, at every width.
for (const width of [390, 760, 1000, 1512, 1920])
	test(`home flash sale lines up with the sections below at ${width}px`, async ({
		page,
	}) => {
		test.skip(onCrm, FLASH_ON_CRM);
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		const edges = (selector: string) =>
			page
				.locator(selector)
				.first()
				.evaluate((e) => {
					const r = e.getBoundingClientRect();
					return [Math.round(r.left), Math.round(r.right)];
				});
		await expect(page.locator(".home-flash-strip .hfs-row")).toBeVisible();
		// The strip is a framed band (banner and flash sale share one frame, 05–06/11): its frame takes the gutter of
		// the sections below; its title and pieces sit inside it.
		// Phones: the band runs edge to edge and its title starts on the page gutter.
		const below = await edges(".g-top");
		if (width < 760)
			expect((await edges(".home-flash-strip .hfs-t"))[0]).toBe(below[0]);
		else expect(await edges(".home-flash-strip")).toEqual(below);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});

// Owner 06/11 chose option B for the product page price: no pink card, the sale price on the white page, and one small
// line under it with the offer and its time left in red and the saving in grey; "Kích cỡ: chưa chọn" before a pick.
for (const width of [360, 390, 768, 1024, 1512, 1920])
	test(`PDP sale price is option B (no card, one offer line) at ${width}px`, async ({
		page,
	}) => {
		test.skip(onCrm, FLASH_ON_CRM);
		await page.setViewportSize({ width, height: 900 });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		const price = page.locator(".pinfo > .product-price.sale-price");
		const line = price.locator(".sale-line");
		await expect(line).toBeVisible();
		await expect(line.locator(".t")).toHaveText(
			/^Flash sale( (còn \d+ ngày|kết thúc sau [\d :]+))?$/,
		);
		await expect(line).toContainText(/Tiết kiệm \d/);
		const m = await price.evaluate((el) => {
			const cs = getComputedStyle(el);
			const r = el.getBoundingClientRect();
			const l = el.querySelector(".sale-line")!.getBoundingClientRect();
			const money = el.querySelector(".money.sale")!;
			const was = el.querySelector("s.was")!;
			return {
				bg: cs.backgroundColor,
				pad: cs.padding,
				lineInside: l.left >= r.left - 0.5 && l.right <= r.right + 0.5,
				lineUnder: l.top >= money.getBoundingClientRect().bottom - 1,
				money: getComputedStyle(money).fontSize,
				was: getComputedStyle(was).fontSize,
				red: getComputedStyle(el.querySelector(".sale-line .t")!).color,
				grey: getComputedStyle(el.querySelector(".sale-line .save")!).color,
			};
		});
		expect(m).toMatchObject({
			bg: "rgba(0, 0, 0, 0)",
			pad: "0px",
			lineInside: true,
			lineUnder: true,
			money: "26px",
			was: "15px",
			red: "rgb(192, 57, 43)",
			grey: "rgb(110, 101, 96)",
		});
		// The old card pieces are gone: no gift label, no dashed second half.
		await expect(page.locator(".pinfo .band-sale")).toHaveCount(0);
		await expect(page.locator(".pinfo .pdp-sale-band")).toHaveCount(1);
		const sizeHead = page
			.locator(".pinfo .variant-section .opt-h")
			.filter({ hasText: "Kích cỡ:" });
		await expect(sizeHead.locator(".pick-none")).toHaveText("chưa chọn");
		await page
			.locator(".pinfo .size-choices button:not([disabled])")
			.first()
			.click();
		await expect(sizeHead.locator(".pick-none")).toHaveCount(0);
		await expect(sizeHead.locator("b")).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});

// Owner 06/11 fix A: on the sale's last day the offer line is long; when it wraps, "Tiết kiệm …" starts its own line
// (no "·" left hanging), and a long price takes the struck price and the % tag to the next line together.
for (const width of [360, 390, 430, 768, 1024, 1512])
	test(`PDP sale price on the last day and with a long price at ${width}px`, async ({
		page,
	}) => {
		test.skip(onCrm, FLASH_ON_CRM);
		// The fixture flash sale ends 48h after the hour; 46h17m later less than a day is left.
		await page.clock.setFixedTime(Date.now() + 46 * 3600_000 + 17 * 60_000);
		await page.setViewportSize({ width, height: 900 });
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		const price = page.locator(".pinfo > .product-price.sale-price");
		await expect(price.locator(".sale-line .t")).toHaveText(
			/^Flash sale kết thúc sau \d\d : \d\d : \d\d$/,
		);
		await expect(price.locator(".sale-line")).not.toContainText("·");
		const layout = () =>
			price.evaluate((el) => {
				const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
				const r = el.getBoundingClientRect();
				const t = box(".sale-line .t"),
					save = box(".sale-line .save");
				const money = box(".money.sale"),
					was = box("s.was"),
					pill = box(".discount-pill");
				return {
					saveWrapped: save.top >= t.bottom - 1,
					saveAtLeft: Math.abs(save.left - r.left) <= 1,
					saveAfterT: save.left > t.right,
					wasWrapped: was.top >= money.bottom - 1,
					// Same line as the struck price, right after it.
					pillWithWas:
						pill.top < was.bottom &&
						pill.bottom > was.top &&
						pill.left > was.right,
					inside: [t, save, money, was, pill].every(
						(b) => b.right <= r.right + 0.5,
					),
				};
			});
		const check = (m: Awaited<ReturnType<typeof layout>>) => {
			// Either one line, or "Tiết kiệm" starts the next line at the left edge.
			expect(m.saveWrapped ? m.saveAtLeft : m.saveAfterT).toBe(true);
			expect(m.pillWithWas).toBe(true);
			expect(m.inside).toBe(true);
		};
		check(await layout());
		// The longest real prices are 7 digits: try one in place of the fixture's.
		await price.evaluate((el) => {
			const put = (s: string, v: string) => {
				const n = [...el.querySelector(s)!.childNodes].find(
					(c) => c.nodeType === 3 && /\d/.test(c.textContent ?? ""),
				);
				if (n) n.textContent = v;
			};
			put(".money.sale", "1.192.300 ₫");
			put("s.was", "1.590.000 ₫");
		});
		const m = await layout();
		check(m);
		if (m.wasWrapped) expect(m.pillWithWas).toBe(true);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
