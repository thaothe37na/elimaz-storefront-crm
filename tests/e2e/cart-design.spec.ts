import { expect, type Page, test } from "@playwright/test";
import { NO_EXACT_STOCK, onCrm, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

async function cart(
	page: Page,
	lines: { variantId: string; quantity: number }[],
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
	await page.goto("/gio-hang");
	await expect(page.locator(".cart-item")).toHaveCount(lines.length);
}
test("editing color/size merges the target SKU and retains only IDs and quantities", async ({
	page,
}) => {
	await cart(page, [
		{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 },
		{ variantId: variantId("test-skirt-black-m"), quantity: 2 },
	]);
	await page
		.locator(".cart-item")
		.filter({ hasText: "Xanh than · Size XL" })
		.getByRole("button", { name: /Đổi màu\/size/ })
		.click();
	const dialog = page.getByRole("dialog", { name: "Đổi màu và kích cỡ" });
	await dialog
		.getByRole("button", { name: "Chọn màu Đen", exact: true })
		.click();
	await dialog
		.getByRole("button", { name: "Chọn size M", exact: true })
		.click();
	await expect(dialog.getByText(/gộp thành 3 sản phẩm/)).toBeVisible();
	await dialog
		.getByRole("button", { name: "Cập nhật giỏ hàng", exact: true })
		.click();
	await expect(dialog).not.toBeVisible();
	await expect(page.locator(".cart-item")).toHaveCount(1);
	expect(
		await page.evaluate(
			() => JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines,
		),
	).toEqual([{ variantId: variantId("test-skirt-black-m"), quantity: 3 }]);
	await expect(page.locator(".cart-focus-anchor")).toBeFocused();
	await page.reload();
	await expect(page.getByText("Đen · Size M", { exact: true })).toBeVisible();
});
test("removal asks first, can be undone in place, and keeps the cart on screen", async ({
	page,
}) => {
	await cart(page, [
		{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
		{ variantId: variantId("test-skirt-black-m"), quantity: 1 },
	]);
	const removeShirt = page.getByRole("button", {
		name: "Bỏ Sơ mi cổ đức dài tay",
		exact: true,
	});
	await removeShirt.scrollIntoViewIfNeeded();
	const scrolled = await page.evaluate(() => scrollY);
	// Owner 29/10: a confirm first; "Giữ lại trong giỏ" changes nothing.
	await removeShirt.click();
	const ask = page.getByRole("dialog", { name: "Xóa sản phẩm này khỏi giỏ?" });
	await expect(ask).toContainText("Sơ mi cổ đức dài tay");
	await expect(ask).toContainText("Hồng · Size M · SL 1");
	await ask.getByRole("button", { name: "Giữ lại trong giỏ" }).click();
	await expect(ask).toHaveCount(0);
	await expect(page.locator(".cart-item")).toHaveCount(2);
	await removeShirt.click();
	await ask.getByRole("button", { name: "Xóa", exact: true }).click();
	await expect(page.locator(".cart-item")).toHaveCount(1);
	await expect(page.getByText("Đang kiểm tra giỏ hàng…")).toHaveCount(0);
	// The undo strip sits where the row was (first), focused, and the page did not scroll.
	const undo = page.locator(".cart-undo");
	await expect(page.locator(".cart-items > *").first()).toHaveClass(
		/cart-undo/,
	);
	await expect(undo.getByRole("button", { name: "Hoàn tác" })).toBeFocused();
	expect(await page.evaluate(() => scrollY)).toBe(scrolled);
	await expect(undo).toContainText("Đã xóa Sơ mi cổ đức dài tay");
	await undo.getByRole("button", { name: "Hoàn tác" }).click();
	await expect(page.locator(".cart-item")).toHaveCount(2);
	// Back in its old place, above the skirt.
	await expect(page.locator(".cart-item h3").first()).toContainText(
		"Sơ mi cổ đức dài tay",
	);
	await expect(undo).toHaveCount(0);
	// "−" at quantity 1 asks too.
	await page
		.getByRole("button", { name: "Giảm số lượng Sơ mi cổ đức dài tay" })
		.click();
	await ask.getByRole("button", { name: "Xóa", exact: true }).click();
	await expect(page.locator(".cart-item")).toHaveCount(1);
	// The undo offer disappears by itself after 6 seconds.
	await expect(undo).toHaveCount(0, { timeout: 8000 });
	await expect(page.locator(".cart-item")).toHaveCount(1);
});
test("a stale edit cannot overwrite a quantity changed in another tab", async ({
	page,
	context,
}) => {
	await cart(page, [
		{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 },
	]);
	await page.getByRole("button", { name: /Đổi màu\/size/ }).click();
	const other = await context.newPage();
	await other.goto("/gio-hang");
	await other
		.getByRole("button", {
			name: "Tăng số lượng Chân váy chữ A xòe",
			exact: true,
		})
		.click();
	const dialog = page.getByRole("dialog", { name: "Đổi màu và kích cỡ" });
	await dialog
		.getByRole("button", { name: "Cập nhật giỏ hàng", exact: true })
		.click();
	await expect(dialog.getByRole("alert")).toContainText("Giỏ đã thay đổi");
	expect(
		await page.evaluate(
			() =>
				JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines[0].quantity,
		),
	).toBe(2);
	await other.close();
});
test("short stock must be corrected or unticked; a line no longer sold waits apart and does not block", async ({
	page,
}) => {
	test.skip(onCrm, NO_EXACT_STOCK);
	await cart(page, [
		{ variantId: variantId("test-skirt-navy-xl"), quantity: 4 },
		{ variantId: "missing-sku", quantity: 1 },
	]);
	await expect(
		page.getByText("Chỉ còn 3 sản phẩm; bạn đang chọn 4."),
	).toBeVisible();
	// The missing SKU sits apart under "Không đặt được" (07/11: it is not "tạm" — it is no longer sold), cannot be
	// ticked, and is not counted.
	await expect(page.getByText("Không đặt được (1)")).toBeVisible();
	await expect(
		page.getByRole("checkbox", { name: "Chọn mua sản phẩm" }),
	).toBeDisabled();
	// The visible "Đặt hàng": the summary on laptops, the bottom bar on phones (07/11).
	const order = page
		.locator(".cart-summary, .cart-total-bar")
		.getByRole("link", { name: /^Đặt hàng \(/ });
	await expect(order).toHaveCount(0);
	await page.getByRole("button", { name: "Cập nhật còn 3" }).click();
	await expect(order).toHaveText(/Đặt hàng \(3\)/);
	// Unticking the only line leaves nothing to order.
	await page
		.getByRole("checkbox", { name: "Chọn mua Chân váy chữ A xòe" })
		.uncheck();
	await expect(order).toHaveCount(0);
	await expect(
		page
			.locator(".cart-summary, .cart-total-bar")
			.getByRole("button", { name: /^Chọn món/ }),
	).toBeDisabled();
	await page.getByRole("button", { name: "Bỏ sản phẩm", exact: true }).click();
	await page
		.getByRole("dialog", { name: "Xóa sản phẩm này khỏi giỏ?" })
		.getByRole("button", { name: "Xóa", exact: true })
		.click();
	await expect(page.locator(".cart-item")).toHaveCount(1);
});
for (const width of [390, 1440])
	test(`cart and variant editor layout at ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await cart(page, [
			{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
			{ variantId: variantId("test-skirt-black-m"), quantity: 2 },
		]);
		await expect(
			page.getByRole("complementary", { name: "Liên hệ ELIMAZ" }),
		).toHaveCount(0);
		await page.screenshot({
			path: `docs/release/screenshots/cart-design-${width}.png`,
			fullPage: true,
		});
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		await page
			.getByRole("button", {
				name: /^Đổi màu\/size Sơ mi cổ đức dài tay:/,
			})
			.click();
		const dialog = page.getByRole("dialog", { name: "Đổi màu và kích cỡ" });
		await expect(dialog).toBeVisible();
		await dialog.evaluate((el) =>
			Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
		);
		await dialog.screenshot({
			path: `docs/release/screenshots/cart-editor-${width}.png`,
		});
		const { default: AxeBuilder } = await import("@axe-core/playwright");
		const result = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
			.analyze();
		expect(
			result.violations.filter(
				(v) => v.impact === "critical" || v.impact === "serious",
			),
		).toEqual([]);
	});
test("failed SKU lookup preserves the cart and retry restores the same selections", async ({
	page,
}) => {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-shirt-pink-m"], quantity: 2 }],
				}),
			),
		variantIds("test-shirt-pink-m"),
	);
	await page.route("**/commerce/v1/cart-products?*", (route) =>
		route.fulfill({
			status: 503,
			contentType: "application/json",
			body: JSON.stringify({ error: { code: "CRM_UNAVAILABLE" } }),
		}),
	);
	await page.goto("/gio-hang");
	await expect(
		page.getByRole("alert").filter({ hasText: "Chưa tải được thông tin giỏ" }),
	).toContainText("Các lựa chọn vẫn được giữ");
	expect(
		await page.evaluate(
			() =>
				JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines[0].quantity,
		),
	).toBe(2);
	await page.unroute("**/commerce/v1/cart-products?*");
	await page.getByRole("button", { name: "Thử lại", exact: true }).click();
	await expect(page.locator(".cart-item")).toHaveCount(1);
	await expect(page.getByText("Hồng · Size M", { exact: true })).toBeVisible();
});
