import { expect, type Page, test } from "@playwright/test";
import { openSearch } from "./search";
import { categoryId, productPath, variantId } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Approved 2026-10-24 after the SHEIN review: focused cart/checkout, sticky cart total, quick add, search
// suggestions, "Đã thêm vào giỏ", checkout promises.
async function cart(
	page: Page,
	lines = [{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 }],
) {
	await page.goto("/");
	await page.evaluate(
		(lines) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({ version: 1, lines }),
			),
		lines,
	);
}

for (const width of [390, 1440])
	test(`cart and checkout keep only a way back, the wordmark and "Thanh toán an toàn" at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await cart(page);
		await page.goto("/san-pham");
		// The last shopping page is stored after hydration; wait for it before leaving (slow CI machines).
		await expect
			.poll(() =>
				page.evaluate(() => sessionStorage.getItem("elimaz-last-browse")),
			)
			.toBe("/san-pham");
		await page.goto("/gio-hang");
		await expect(page.locator(".cart-item")).toHaveCount(1);
		const header = page.locator(".focus-header");
		await expect(
			header.getByRole("link", { name: /^ELIMAZ.* — Trang chủ$/ }),
		).toBeVisible();
		await expect(header).toContainText(
			width < 1000 ? "Mua tiếp" : "Tiếp tục mua sắm",
		);
		await expect(
			page.getByRole("search", { name: "Tìm sản phẩm" }),
		).toHaveCount(0);
		await expect(page.locator(".tab-bar")).toHaveCount(0);
		await expect(page.locator(".footer")).toHaveCount(0);
		await expect(page.locator(".focus-footer")).toContainText(
			"Kiểm tra hàng khi nhận",
		);
		// The back link returns to the last shopping page.
		await expect(header.locator(".focus-back")).toHaveAttribute(
			"href",
			"/san-pham",
		);
		const bar = page.locator(".cart-total-bar");
		if (width < 1000) {
			await expect(bar).toBeVisible();
			await expect(bar).toContainText("Tạm tính (1 món)");
			// Nothing on the page hides behind the bar.
			await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
			const foot = await page.locator(".focus-footer").boundingBox();
			const dock = await bar.boundingBox();
			// The page ends where the bar starts (the body reserves the bar's height, rounded up to whole pixels).
			expect(
				Math.abs((foot?.y ?? 0) + (foot?.height ?? 0) - (dock?.y ?? 0)),
			).toBeLessThanOrEqual(1);
		} else await expect(bar).toBeHidden();
		await page.screenshot({
			path: `docs/release/screenshots/focused-cart-${width}.png`,
			fullPage: true,
		});
		await page.goto("/dat-hang");
		await expect(page.locator(".checkout-trust")).toContainText(
			"Kiểm tra hàng khi nhận",
		);
		await expect(page.locator(".focus-header .focus-back")).toHaveAttribute(
			"href",
			"/gio-hang",
		);
		await expect(
			page.getByRole("link", { name: "← Quay lại giỏ hàng" }),
		).toHaveCount(0);
		await expect(page.locator(".checkout-cod")).toContainText(
			"Thanh toán khi nhận hàng",
		);
		await page.screenshot({
			path: `docs/release/screenshots/focused-checkout-${width}.png`,
			fullPage: true,
		});
		// The order result page keeps the full header so the shopper can shop on.
		await page.goto("/");
		await expect(page.locator(".site-header")).toBeVisible();
	});

for (const width of [390, 1440])
	test(`quick add from a card picks colour and size without leaving the list at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
		const card = page
			.locator(".product-card")
			.filter({ hasText: "Chân váy chữ A xòe" });
		await expect(card.locator(".card-code")).toHaveCount(0);
		await card
			.getByRole("button", { name: /^Thêm nhanh Chân váy chữ A xòe/ })
			.click();
		const sheet = page.getByRole("dialog", { name: "Chân váy chữ A xòe" });
		await expect(sheet).toBeVisible();
		const add = sheet.getByRole("button", { name: "Chọn size để thêm" });
		await expect(add).toBeDisabled();
		// Out-of-stock sizes cannot be chosen.
		await sheet.getByRole("button", { name: "Chọn màu Xanh than" }).click();
		await expect(
			sheet.getByRole("button", { name: "Chọn size L (hết hàng)" }),
		).toBeDisabled();
		await sheet.getByRole("button", { name: "Chọn size XL" }).click();
		await page.screenshot({
			path: `docs/release/screenshots/quick-add-${width}.png`,
		});
		await sheet.getByRole("button", { name: "Thêm vào giỏ hàng" }).click();
		await expect(sheet).toBeHidden();
		await expect(
			page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
		).toBeVisible();
		await expect(page).toHaveURL(
			new RegExp(`/san-pham\\?categoryId=${categoryId("test-skirts")}$`),
		);
		expect(
			await page.evaluate(() => localStorage.getItem("elimaz-cart-v1")),
		).toContain(variantId("test-skirt-navy-xl"));
	});

test("the search panel offers keywords before typing and searches the shown hint", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const form = await openSearch(page);
	const input = form.getByRole("searchbox", {
		name: "Tìm sản phẩm",
		exact: true,
	});
	const hint = await input.getAttribute("placeholder");
	expect(hint).toBeTruthy();
	await input.click();
	await expect(form.getByText("Gợi ý tìm kiếm")).toBeVisible();
	// The chips are this month's best sellers and the categories (search-keywords.ts, 30/10), not fixed words.
	const chip = form
		.getByRole("region", { name: "Gợi ý tìm kiếm" })
		.getByRole("button")
		.first();
	const word = (await chip.textContent())?.trim() ?? "";
	expect(word).toBeTruthy();
	await chip.click();
	await expect(input).toHaveValue(word);
	await input.fill("");
	await input.press("Enter");
	await expect(page).toHaveURL(/tim-kiem\?q=/);
});

test("product page says “Đã thêm vào giỏ” for a moment and shows size measurements on hover", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	const xl = page.getByRole("button", { name: "Chọn size XL" });
	await expect(xl).toHaveAttribute("data-hint", /Size XL: Vòng eo 78–83 cm/);
	await xl.click();
	const buy = page.getByRole("button", { name: "Thêm vào giỏ hàng" }).first();
	await buy.click();
	await expect(buy).toContainText("Đã thêm vào giỏ");
	await expect(buy).toHaveText("Thêm vào giỏ", { timeout: 3000 });
});

for (const width of [390, 1280])
	test(`filter price boxes show an example at ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/san-pham");
		// Phones: the "Bộ lọc" sheet; laptops (owner 04/11): the filter column beside the list.
		const box =
			width >= 1000
				? page.getByRole("complementary", { name: "Bộ lọc sản phẩm" })
				: page.getByRole("dialog", { name: "Bộ lọc" });
		if (width < 1000)
			await page
				.getByRole("button", { name: "Bộ lọc sản phẩm", exact: true })
				.click();
		for (const label of ["Giá từ", "Giá đến"]) {
			const field = box.getByLabel(label);
			await expect(field).toHaveAttribute("placeholder", /[Vv]í dụ/);
			// The example fits inside the box, not cut off.
			expect(
				await field.evaluate((el) => {
					const i = el as HTMLInputElement;
					const c = document.createElement("canvas").getContext("2d")!;
					const cs = getComputedStyle(i);
					c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
					const room =
						i.clientWidth -
						parseFloat(cs.paddingLeft) -
						parseFloat(cs.paddingRight);
					return c.measureText(i.placeholder).width <= room;
				}),
			).toBe(true);
		}
	});

// Owner 2026-10-24 (after Yody): the add-to-cart toast is a small card in one fixed spot on every page and scroll
// position (phones under the pinned search, desktop under the bag icon); the "Đã thêm vào giỏ" button stays brown.
for (const [width, height, top] of [
	// Lab "Thanh lịch tối giản" toast: 66px from the top on phones (just under the sticky header once the top bar
	// has scrolled away), 132px on laptops.
	[360, 740, 66],
	[393, 852, 66],
	[1440, 900, 132],
] as const)
	test(`add-to-cart toast sits in one fixed spot at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		const spot = async () => {
			const toast = page.locator(".added-toast");
			await expect(toast).toBeVisible();
			// Measured once the 200 ms slide-in has finished.
			await expect
				.poll(async () => Math.round((await toast.boundingBox())!.y))
				.toBe(top);
			const box = (await toast.boundingBox())!;
			expect(box.width).toBeLessThanOrEqual(width >= 760 ? 380 : width - 24);
			expect(box.x + box.width).toBeLessThanOrEqual(width - 7);
			await toast.getByRole("button", { name: "Đóng thông báo" }).click();
			await expect(toast).toBeHidden();
		};
		for (const scrolled of [false, true]) {
			await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
			if (scrolled) await page.evaluate(() => scrollBy(0, 450)); // touch WebKit has no mouse wheel
			await page
				.locator(".product-card")
				.first()
				.getByRole("button", { name: /^Thêm nhanh/ })
				.click();
			const sheet = page.locator(".dialog-quick");
			await sheet
				.getByRole("button", { name: /^Chọn size/ })
				.filter({ hasNotText: "hết" })
				.first()
				.click();
			await sheet.getByRole("button", { name: "Thêm vào giỏ hàng" }).click();
			await spot();
		}
		await page.goto(productPath("chan-vay-chu-a-xoe"));
		await page.getByRole("button", { name: "Chọn size XL" }).click();
		const buy = page.getByRole("button", { name: "Thêm vào giỏ hàng" }).first();
		await buy.click();
		await expect(buy).toContainText("Đã thêm vào giỏ");
		// Lab "Thanh lịch tối giản" (owner 03/11: "giống 100%"): the added state turns the outline green for a
		// moment. The pointer leaves first.
		await page.mouse.move(0, 0);
		expect(
			await buy.evaluate((b) => [
				getComputedStyle(b).borderTopColor,
				getComputedStyle(b).color,
			]),
		).toEqual(["rgb(62, 98, 82)", "rgb(62, 98, 82)"]);
		await spot();
	});

test("the chosen colour photo has a thin brand-colour frame", async ({
	page,
}) => {
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	const chosen = page.locator('.colors button[aria-pressed="true"]');
	await expect(chosen).toHaveCount(1);
	// Owner 04/11: the frame sits on the photo, the name under it turns dark and bold.
	const style = await chosen.evaluate((b) => {
		const cs = getComputedStyle(b.querySelector(".ph") ?? b);
		return [
			cs.borderTopColor,
			cs.borderTopWidth,
			getComputedStyle(b).color,
			cs.boxShadow,
		];
	});
	// Owner 04/11 ("sửa viền highlight cho đẹp"), brighter 05/11 (option B): no border on the photo, a 2.5px bright
	// moss-green ring set 2px off it by a white gap; since 07/11 (audit) the ring is the thin ink ring of the card
	// colour picks. The name stays dark.
	expect(style).toEqual([
		"rgb(43, 38, 36)",
		"0px",
		"rgb(43, 38, 36)",
		"rgb(255, 255, 255) 0px 0px 0px 2px, rgb(43, 38, 36) 0px 0px 0px 3.5px",
	]);
});
