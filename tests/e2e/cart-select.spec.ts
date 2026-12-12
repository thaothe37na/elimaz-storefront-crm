import { expect, type Page, test } from "@playwright/test";
import { variantId } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Owner 29/10 (approved mockup docs/storefront/gio-hang-banner-2026-10-29): tick which lines to buy, confirm before
// removing, move to the wishlist instead; checkout and the order take only the ticked lines, the rest stays in the cart.
async function cart(
	page: Page,
	lines: { variantId: string; quantity: number }[],
) {
	await page.goto("/");
	await page.evaluate((lines) => {
		localStorage.setItem(
			"elimaz-cart-v1",
			JSON.stringify({ version: 1, lines }),
		);
		localStorage.removeItem("elimaz-cart-skip-v1");
	}, lines);
	await page.goto("/gio-hang");
	await expect(page.locator(".cart-item")).toHaveCount(lines.length);
}
const tick = (page: Page, name: string) =>
	page.getByRole("checkbox", { name: "Chọn mua " + name, exact: true });
const summary = (page: Page) => page.locator(".cart-summary");
// The visible order controls: the summary card on laptops, the bottom bar on phones (07/11: the phone summary has no
// button of its own). Hidden copies are not matched by role queries.
const orderArea = (page: Page) =>
	page.locator(".cart-summary, .cart-total-bar");

test("only the ticked lines go to checkout and into the order; the rest stays in the cart", async ({
	page,
}) => {
	await cart(page, [
		{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 },
		{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
	]);
	await expect(
		orderArea(page).getByRole("link", { name: /^Đặt hàng \(2\)/ }),
	).toBeVisible();
	await expect(summary(page).locator(".cart-subtotal")).toContainText(
		"898.000",
	);
	await tick(page, "Sơ mi cổ đức dài tay").uncheck();
	await expect(summary(page).locator(".cart-subtotal")).toContainText(
		"499.000",
	);
	await expect(summary(page)).toContainText("Tiền hàng (1 món)");
	// Partly ticked: "Chọn tất cả" shows the mixed state.
	expect(
		await page
			.locator(".cart-select-row input")
			.evaluate((el) => (el as HTMLInputElement).indeterminate),
	).toBe(true);
	// The choice survives a reload.
	await page.reload();
	await expect(tick(page, "Sơ mi cổ đức dài tay")).not.toBeChecked();
	await expect(tick(page, "Chân váy chữ A xòe")).toBeChecked();
	await orderArea(page)
		.getByRole("link", { name: /^Đặt hàng \(1\)/ })
		.click();

	await expect(page).toHaveURL(/\/dat-hang$/);
	const box = page.locator(".checkout-summary");
	await expect(box.locator(".checkout-products article")).toHaveCount(1);
	await expect(box).toContainText("Chân váy chữ A xòe");
	await expect(box).not.toContainText("Sơ mi cổ đức dài tay");
	await expect(box).toContainText(
		"Còn 1 món khác trong giỏ, không có trong đơn này.",
	);
	await page
		.getByLabel("Họ và tên", { exact: true })
		.fill("Khách thử chọn món");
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
	await expect(box.getByTestId("checkout-total")).toContainText("529.000");
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/);
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	// The order took the skirt only: the shirt is still in the cart.
	await expect
		.poll(() =>
			page.evaluate(
				() => JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines,
			),
		)
		.toEqual([{ variantId: variantId("test-shirt-pink-m"), quantity: 1 }]);
	await page.goto("/gio-hang");
	await expect(page.locator(".cart-item")).toHaveCount(1);
	await expect(page.locator(".cart-item h3")).toContainText(
		"Sơ mi cổ đức dài tay",
	);
});

test("nothing ticked: checkout says so instead of an empty order", async ({
	page,
}) => {
	await cart(page, [
		{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
	]);
	await page.locator(".cart-select-row").getByText("Chọn tất cả (1)").click();
	await expect(
		orderArea(page).getByRole("button", { name: /^Chọn món/ }),
	).toBeDisabled();
	await page.goto("/dat-hang");
	await expect(
		page.getByRole("heading", { name: "Chưa chọn món nào để đặt" }),
	).toBeVisible();
	await page
		.locator(".state-page")
		.getByRole("link", { name: "Quay lại giỏ hàng" })
		.click();
	await expect(page).toHaveURL(/\/gio-hang$/);
});

test("remove the ticked lines at once, undo, and move one to the wishlist", async ({
	page,
}) => {
	await cart(page, [
		{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 },
		{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
		{ variantId: variantId("test-pants-brown-m"), quantity: 1 },
	]);
	await tick(page, "Chân váy chữ A xòe").uncheck();
	await page.getByRole("button", { name: "Xóa đã chọn (2)" }).click();
	const many = page.getByRole("dialog", {
		name: "Xóa 2 sản phẩm đã chọn?",
	});
	await many.getByRole("button", { name: "Xóa", exact: true }).click();
	await expect(page.locator(".cart-item")).toHaveCount(1);
	const undo = page.locator(".cart-undo");
	await expect(undo).toContainText("Đã xóa 2 sản phẩm");
	await undo.getByRole("button", { name: "Hoàn tác" }).click();
	await expect(page.locator(".cart-item")).toHaveCount(3);
	await expect(page.locator(".cart-item h3")).toHaveText([
		"Chân váy chữ A xòe",
		"Sơ mi cổ đức dài tay",
		/Quần/,
	]);

	await page
		.getByRole("button", { name: "Bỏ Sơ mi cổ đức dài tay", exact: true })
		.click();
	await page
		.getByRole("dialog", { name: "Xóa sản phẩm này khỏi giỏ?" })
		.getByRole("button", { name: "Chuyển vào Yêu thích" })
		.click();
	await expect(page.locator(".cart-item")).toHaveCount(2);
	await expect(undo).toContainText(
		"Đã chuyển vào Yêu thích Sơ mi cổ đức dài tay",
	);
	expect(
		await page.evaluate(() =>
			JSON.parse(localStorage.getItem("elimaz-wishlist-v1") ?? "[]").map(
				(w: { variantId: string }) => w.variantId,
			),
		),
	).toContain(variantId("test-shirt-pink-m"));
});

for (const [width, height] of [
	[390, 844],
	[1512, 767],
] as const)
	test(`new cart layout, confirm and sold-out group at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await cart(page, [
			{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
			{ variantId: variantId("test-skirt-black-m"), quantity: 2 },
			{ variantId: variantId("test-skirt-navy-l"), quantity: 1 },
		]);
		// navy L has none left: it waits under "Tạm hết hàng" and offers another colour/size.
		await expect(page.getByText("Tạm hết hàng (1)")).toBeVisible();
		await expect(page.getByText("Hết màu Xanh than · size L.")).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Chọn màu hoặc size khác" }),
		).toBeVisible();
		await expect(page.getByText("Chọn tất cả (2)")).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		if (width < 1000) {
			const bar = page.locator(".cart-total-bar");
			await expect(bar).toContainText("Tạm tính (3 món)");
			await expect(
				bar.getByRole("link", { name: "Đặt hàng (3)" }),
			).toBeInViewport();
		} else {
			await expect(
				orderArea(page).getByRole("link", { name: /^Đặt hàng \(3\)/ }),
			).toBeInViewport();
		}
		await page.screenshot({
			path: `docs/release/screenshots/cart-select-${width}.png`,
			fullPage: true,
		});
		await page
			.getByRole("button", { name: "Bỏ Sơ mi cổ đức dài tay", exact: true })
			.click();
		const ask = page.getByRole("dialog", {
			name: "Xóa sản phẩm này khỏi giỏ?",
		});
		await expect(ask).toBeVisible();
		await ask.evaluate((el) =>
			Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
		);
		await expect(
			ask.getByRole("button", { name: "Xóa", exact: true }),
		).toBeInViewport();
		await page.screenshot({
			path: `docs/release/screenshots/cart-confirm-${width}.png`,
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
