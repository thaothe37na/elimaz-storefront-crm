import { expect, type Page, test } from "@playwright/test";
import { categoryId, productPath, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Unhappy paths found in the 2026-10-24 coverage audit: what the shopper sees when something outside the page fails.
async function cart(page: Page) {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	await page.goto("/dat-hang");
}
async function recipient(page: Page) {
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử lỗi");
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
}
const refuse = (code: string, status: number) => ({
	status,
	json: { error: { code } },
});
const order = (page: Page) =>
	page.getByRole("button", { name: "Đặt hàng", exact: true });

test("a paused shop says orders are paused, not that the result is unknown", async ({
	page,
}) => {
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await page.route("**/commerce/v1/checkouts", (route) =>
		route.fulfill(refuse("CHECKOUT_PAUSED", 503)),
	);
	await order(page).click();
	await expect(page.getByText(/đang tạm dừng nhận đơn/)).toBeVisible();
	await expect(page.getByText(/Chưa xác định được kết quả/)).toHaveCount(0);
});

test("an order the stock system refused starts again with a new request key", async ({
	page,
}) => {
	await cart(page);
	await recipient(page);
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	const bodies: { idempotencyKey: string }[] = [];
	await page.route("**/commerce/v1/checkouts", async (route) => {
		bodies.push(route.request().postDataJSON());
		if (bodies.length === 1)
			await route.fulfill(refuse("ORDER_NOT_CREATED", 503));
		else await route.fallback();
	});
	await order(page).click();
	await expect(page.getByText(/đơn chưa được tạo/)).toBeVisible();
	// A new quote is fetched; once the carrier is chosen again the order goes through under a new key.
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await order(page).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	expect(bodies).toHaveLength(2);
	expect(bodies[1].idempotencyKey).not.toBe(bodies[0].idempotencyKey);
});

test("shipping and address failures explain themselves, retry, and keep ordering blocked", async ({
	page,
}) => {
	let addressesDown = true;
	await page.route("**/commerce/v1/addresses*", (route) =>
		addressesDown
			? route.fulfill(refuse("CRM_UNAVAILABLE", 503))
			: route.fallback(),
	);
	await cart(page);
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await expect(page.getByText("Chưa tải được địa chỉ")).toBeVisible();
	addressesDown = false;
	await page.getByRole("button", { name: "Thử lại", exact: true }).click();
	await expect(
		page.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true }),
	).toBeVisible();
	await page.keyboard.press("Escape");

	let shipping: "down" | "empty" = "down";
	await page.route("**/commerce/v1/shipping-options", (route) =>
		shipping === "down"
			? route.fulfill(refuse("CRM_UNAVAILABLE", 503))
			: route.fulfill({
					json: {
						data: {
							options: [],
							expiresAt: new Date(Date.now() + 600000).toISOString(),
						},
					},
				}),
	);
	let sent = 0;
	page.on("request", (r) => {
		if (r.url().includes("/commerce/v1/checkouts")) sent++;
	});
	await recipient(page);
	await expect(
		page.getByText(/Chưa tải được dịch vụ và phí giao/),
	).toBeVisible();
	// The button stays clickable on purpose (it points at what is missing) but sends nothing.
	await order(page).click();
	shipping = "empty";
	await page
		.getByRole("alert")
		.filter({ hasText: "Chưa tải được dịch vụ" })
		.getByRole("button", { name: "Thử lại", exact: true })
		.click();
	await expect(page.getByText(/Chưa có dịch vụ giao phù hợp/)).toBeVisible();
	await order(page).click();
	expect(sent).toBe(0);
});

for (const code of ["INSUFFICIENT_AVAILABLE", "VARIANT_UNAVAILABLE"])
	for (const width of [375, 1512])
		test(`${code} while choosing delivery: says so and leads to the cart, no retry that cannot work, at ${width}px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 812 });
			await page.route("**/commerce/v1/shipping-options", (route) =>
				route.fulfill(refuse(code, 409)),
			);
			await cart(page);
			await recipient(page);
			const box = page.locator("#shipping-section").getByRole("alert");
			await expect(box).toContainText("Một sản phẩm không còn đủ số lượng.");
			await expect(box).toContainText("đổi size hoặc giảm số lượng");
			await expect(
				page.getByText(/Chưa tải được dịch vụ và phí giao/),
			).toHaveCount(0);
			await expect(page.getByRole("button", { name: "Thử lại" })).toHaveCount(0);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
			await box.getByRole("link", { name: "Về giỏ hàng" }).click();
			await expect(page).toHaveURL(/\/gio-hang$/);
			// What was typed is still there on the way back.
			await page.goto("/dat-hang");
			await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveValue(
				"Khách thử lỗi",
			);
		});

test("reloading checkout keeps what was typed", async ({ page }) => {
	await cart(page);
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách tải lại");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000001");
	await page.waitForTimeout(400);
	await page.reload();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toHaveValue(
		"Khách tải lại",
	);
	await expect(page.getByLabel("Số điện thoại", { exact: true })).toHaveValue(
		"0900000001",
	);
});

test("a broken saved cart does not block adding to the cart", async ({
	page,
}) => {
	await page.goto("/");
	await page.evaluate(() => localStorage.setItem("elimaz-cart-v1", "{bad"));
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	await page.getByRole("button", { name: "Chọn size XL" }).click();
	await page.getByRole("button", { name: "Thêm vào giỏ hàng" }).first().click();
	await expect(
		page.getByRole("button", { name: "Thêm vào giỏ hàng" }).first(),
	).toContainText("Đã thêm vào giỏ");
	expect(
		await page.evaluate(() => localStorage.getItem("elimaz-cart-v1")),
	).toContain(variantId("test-skirt-navy-xl"));
});

test("a product photo that fails to load shows the placeholder", async ({
	page,
}) => {
	await page.route("**/_next/image*", (route) => route.abort("failed"));
	await page.route("**/*.{jpg,jpeg,png,webp,avif}", (route) =>
		route.abort("failed"),
	);
	await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
	const card = page.locator(".product-card").first();
	await expect(card.locator(".no-image")).toBeVisible();
	await expect(card.locator(".product-picture img")).toHaveCount(0);
});

test("broken photos outside the product list fall back to the ELIMAZ placeholder", async ({
	page,
}) => {
	await page.route("**/_next/image*", (route) => route.abort("failed"));
	await page.route("**/*.{jpg,jpeg,png,webp,avif}", (route) =>
		route.abort("failed"),
	);
	const allPhotosShown = () =>
		expect
			.poll(() =>
				page.evaluate(() =>
					[...document.images]
						// On screen only: Safari leaves off-screen lazy photos unloaded (and not yet failed).
						.filter((i) => {
							const r = i.getBoundingClientRect();
							return (
								r.width > 0 &&
								r.bottom > 0 &&
								r.top < innerHeight &&
								r.right > 0 &&
								r.left < innerWidth
							);
						})
						// Brand icons (Zalo, the ELIMAZ monogram) are site assets, not product photos.
						.filter(
							(i) =>
								!/^\/(media\/contact|brand)\//.test(
									i.getAttribute("src") ?? "",
								),
						)
						.filter((i) => !i.complete || i.naturalWidth === 0)
						.map((i) => i.getAttribute("src")),
				),
			)
			.toEqual([]);
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	await allPhotosShown();
	await page.goto(`/san-pham?categoryId=${categoryId("test-skirts")}`);
	await page
		.locator(".product-card")
		.first()
		.getByRole("button", { name: /^Thêm nhanh/ })
		.click();
	await page.locator(".dialog-quick").waitFor();
	await allPhotosShown();
	await page.keyboard.press("Escape");
	await page.goto("/");
	await allPhotosShown();
});

test("a form sent before the page is ready keeps what was typed instead of reloading", async ({
	page,
}) => {
	// The page's scripts never arrive (very slow network): React never takes over the form.
	await page.route("**/_next/static/chunks/**", (route) => route.abort());
	await page.goto("/tra-cuu");
	await page.getByLabel("Mã đơn hàng", { exact: true }).fill("ELIMAZ-abc");
	await page.getByLabel("Số điện thoại đặt hàng").fill("0900000000");
	let reloaded = false;
	page.on("framenavigated", () => {
		reloaded = true;
	});
	await page.getByRole("button", { name: "Xem đơn hàng", exact: true }).click();
	await page.waitForTimeout(800);
	expect(reloaded).toBe(false);
	await expect(page.getByLabel("Mã đơn hàng", { exact: true })).toHaveValue(
		"ELIMAZ-abc",
	);
});
