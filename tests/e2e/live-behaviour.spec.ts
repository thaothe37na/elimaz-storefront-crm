import { expect, type Page, test } from "@playwright/test";
import { productPath } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Owner 04/11 (list of 153 differences, items 25–28, 47, 64 and the drawer answers): these work exactly as on the
// live site. Keep them that way unless the owner approves a change.

const rect = (page: Page, selector: string) =>
	page
		.locator(selector)
		.first()
		.evaluate((e) => {
			const r = e.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom };
		});

test("Zalo button: the Zalo logo with a hover label, hidden while a dialog is open (item 25)", async ({
	page,
}, info) => {
	await page.setViewportSize({ width: 1512, height: 767 });
	await page.goto("/san-pham");
	const zalo = page.getByRole("link", { name: "Zalo ELIMAZ" }).last();
	await expect(zalo.locator("img")).toHaveAttribute(
		"src",
		"/media/contact/zalo.webp",
	);
	// The hover label exists only where there is a mouse (touch phones hide it, as live).
	if (!info.project.use.hasTouch) {
		await zalo.hover();
		await expect(zalo.locator(".contact-label")).toBeVisible();
	}
	await page.locator(".product-card .quick-add").first().click();
	await expect(page.locator(".contact-actions")).toBeHidden();
	// The product page keeps it too (the live site shows it there).
	await page.keyboard.press("Escape");
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	await expect(page.locator(".contact-actions img")).toBeVisible();
});

for (const width of [390, 1512])
	test(`footer: Zalo OA card, social marks and payment blocks at ${width}px (items 26–28)`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		const footer = page.locator("footer.ffoot");
		const oa = footer.locator("a.footer-zalo-follow");
		await expect(oa).toContainText("Quan tâm Zalo OA ELIMAZ");
		await expect(oa).toContainText("Hàng mới và ưu đãi gửi thẳng vào Zalo");
		await expect(oa.locator("img")).toBeVisible();
		await expect(footer.getByText("Tìm ELIMAZ trên")).toBeVisible();
		await expect(
			footer.locator(".footer-social a svg, .footer-social a img").first(),
		).toBeVisible();
		await expect(footer.getByText("Chúng tôi chấp nhận")).toBeVisible();
		await expect(footer.locator(".footer-payments svg")).toBeVisible();
	});

test("laptop quick add opens over its card with colour names and a plain button (item 64)", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1512, height: 767 });
	await page.goto("/san-pham");
	const button = page.locator(".product-card .quick-add").first();
	const card = await button.evaluate((e) => {
		const r = e.closest(".product-card")!.getBoundingClientRect();
		return { x: r.x, y: r.y };
	});
	await button.click();
	const panel = await rect(page, ".dialog-quick");
	expect(Math.round(panel.w)).toBe(360);
	expect(Math.abs(panel.x - Math.max(16, card.x))).toBeLessThanOrEqual(1);
	await expect(
		page.locator(".dialog-quick .colors-named .nm").first(),
	).not.toBeEmpty();
	await expect(page.locator(".dialog-quick footer button")).toHaveText(
		/^(Chọn size để thêm|Thêm vào giỏ hàng|Chưa mở bán)$/,
	);
});

// The under-the-chip panel was replaced on laptops by the SHEIN-style filter column (owner 04/11, later the same day):
// from 1000px the chips are hidden and Size / Màu sắc are sections of the column, open from the start.
test("laptop Size / Màu sắc filters sit in the column beside the list (owner 04/11)", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1512, height: 767 });
	await page.goto("/san-pham");
	await expect(page.locator(".quick-filters .qf button").first()).toBeHidden();
	const side = page.getByRole("complementary", { name: "Bộ lọc sản phẩm" });
	await expect(side).toBeVisible();
	for (const name of ["Size", "Màu sắc"])
		await expect(
			side.getByRole("button", { name, exact: true }),
		).toHaveAttribute("aria-expanded", "true");
	const list = await rect(page, ".list-main");
	const column = await rect(page, ".fside");
	expect(column.x + column.w).toBeLessThanOrEqual(list.x);
	await side.getByRole("checkbox", { name: /^M\b/ }).check();
	await expect(page).toHaveURL(/variantSize=M/);
	await expect(page.locator(".dialog-filter")).toHaveCount(0);
});

test("tablets slide sheets up from the bottom, as live (owner 04/11)", async ({
	page,
}) => {
	await page.setViewportSize({ width: 900, height: 800 });
	await page.goto("/san-pham");
	await page.locator(".product-card .quick-add").first().click();
	// After the slide-up animation: full width, resting on the bottom edge.
	await expect
		.poll(async () => {
			const r = await rect(page, ".dialog-quick");
			return [Math.round(r.w), Math.round(r.bottom)];
		})
		.toEqual([900, 800]);
});
