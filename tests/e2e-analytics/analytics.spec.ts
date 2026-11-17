import { expect, type Page, test } from "@playwright/test";

// Measuring tools (GA4 + Clarity + Meta Pixel) with fake ids. Third-party scripts are stubbed: no request leaves the test.
async function stubTools(page: Page) {
	const requests: string[] = [];
	await page.route(
		/googletagmanager\.com|clarity\.ms|google-analytics\.com|facebook\.(net|com)/,
		(route) => {
			requests.push(route.request().url());
			return route.fulfill({ contentType: "text/javascript", body: "" });
		},
	);
	return requests;
}
const bar = (page: Page) =>
	page.getByRole("region", { name: "ELIMAZ sử dụng cookie" });
// The stubbed fbevents.js never takes over, so every Meta Pixel call stays in the loader's queue.
const pixel = (page: Page) =>
	page.evaluate(() =>
		((window.fbq?.queue ?? []) as unknown[][]).map((a) => Array.from(a)),
	);
const pixelEvents = async (page: Page) =>
	(await pixel(page)).filter((a) => a[0] === "track").map((a) => a[1]);
const events = (page: Page) =>
	page.evaluate(() =>
		(window.dataLayer ?? [])
			.map((a) => Array.from(a as ArrayLike<unknown>))
			.filter((a) => a[0] === "event"),
	);

test("nothing loads before consent, and refusing keeps it that way", async ({
	page,
}) => {
	const requests = await stubTools(page);
	await page.goto("/");
	await expect(bar(page)).toBeVisible();
	expect(requests).toEqual([]);
	await bar(page).getByRole("button", { name: "Chỉ cookie cần thiết" }).click();
	await expect(bar(page)).toBeHidden();
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await page.waitForTimeout(500);
	expect(requests).toEqual([]);
	await expect(bar(page)).toBeHidden();
	// The footer lets the shopper choose again.
	await page.getByRole("button", { name: "Cài đặt cookie" }).click();
	await expect(bar(page)).toBeVisible();
});

test("after consent: view, add to cart, checkout and purchase are measured without personal data", async ({
	page,
}) => {
	const requests = await stubTools(page);
	await page.goto("/");
	await bar(page).getByRole("button", { name: "Chấp nhận tất cả" }).click();
	await expect(bar(page)).toBeHidden();
	await expect
		.poll(() => requests.some((u) => u.includes("gtag/js?id=G-TEST12345")))
		.toBe(true);
	expect(requests.some((u) => u.includes("clarity.ms/tag/testclarity1"))).toBe(
		true,
	);
	expect(
		requests.some((u) => u.includes("connect.facebook.net/en_US/fbevents.js")),
	).toBe(true);
	expect(await pixel(page)).toEqual(
		expect.arrayContaining([
			["init", "1234567890123456"],
			["track", "PageView"],
		]),
	);
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await page.getByRole("button", { name: "Chọn size XL" }).click();
	await page.getByRole("button", { name: "Thêm vào giỏ hàng" }).first().click();
	await expect
		.poll(async () => (await events(page)).map((e) => e[1]))
		.toEqual(expect.arrayContaining(["view_item", "add_to_cart"]));
	const added = (await events(page)).find((e) => e[1] === "add_to_cart")!;
	expect(added[2]).toMatchObject({
		currency: "VND",
		items: [
			expect.objectContaining({ item_id: "test-skirt-navy-xl", quantity: 1 }),
		],
	});
	await expect
		.poll(() => pixelEvents(page))
		.toEqual(expect.arrayContaining(["ViewContent", "AddToCart"]));
	const metaAdd = (await pixel(page)).find((a) => a[1] === "AddToCart")!;
	expect(metaAdd[2]).toMatchObject({
		currency: "VND",
		content_type: "product",
		content_ids: ["test-skirt-navy-xl"],
		num_items: 1,
		value: expect.any(Number),
	});
	await page.goto("/dat-hang");
	await expect
		.poll(async () => (await events(page)).map((e) => e[1]))
		.toContain("begin_checkout");
	await expect.poll(() => pixelEvents(page)).toContain("InitiateCheckout");
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách Đo Lường");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0912345678");
	await page
		.getByLabel("Số nhà, tên đường", { exact: true })
		.fill("12 Phố Riêng Tư");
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
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	await expect
		.poll(async () => (await events(page)).map((e) => e[1]))
		.toContain("purchase");
	// The steps on the way (owner 08/11): the confirmed delivery service, the press of "Đặt hàng" with everything
	// filled in, and no "left checkout" for a shopper who ordered.
	const names = (await events(page)).map((e) => e[1]);
	expect(names).toEqual(
		expect.arrayContaining(["add_shipping_info", "checkout_submit"]),
	);
	expect(names).not.toContain("checkout_leave");
	expect(names).not.toContain("checkout_stop");
	const shippingInfo = (await events(page)).find(
		(e) => e[1] === "add_shipping_info",
	)!;
	expect(shippingInfo[2]).toMatchObject({
		shipping_tier: expect.stringContaining("Hãng giao hàng A"),
		items: [expect.objectContaining({ item_id: "test-skirt-navy-xl" })],
	});
	expect(
		(await events(page)).find((e) => e[1] === "checkout_submit")![2],
	).toMatchObject({ step: "ready" });
	const purchase = (await events(page)).find((e) => e[1] === "purchase")!;
	// GA review 17/11: the item carries the product's name and colour / size, not the variant id ("nhanh-1728").
	expect(purchase[2]).toMatchObject({
		transaction_id: expect.any(String),
		items: [
			expect.objectContaining({
				item_id: "test-skirt-navy-xl",
				item_name: expect.not.stringMatching(/^test-skirt/),
				item_variant: expect.stringContaining("XL"),
			}),
		],
	});
	await expect.poll(() => pixelEvents(page)).toContain("Purchase");
	const metaPurchase = (await pixel(page)).find((a) => a[1] === "Purchase")!;
	expect(metaPurchase[2]).toMatchObject({
		currency: "VND",
		value: expect.any(Number),
	});
	// The order code is the event id, so Meta drops a repeat of the same purchase.
	expect(metaPurchase[3]).toEqual({
		eventID: (purchase[2] as { transaction_id: string }).transaction_id,
	});
	// Reloading the result page never reports the order twice.
	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	await page.waitForTimeout(800);
	expect((await events(page)).filter((e) => e[1] === "purchase")).toHaveLength(
		0,
	);
	expect(await pixelEvents(page)).not.toContain("Purchase");
	// No name, phone or address ever reaches the data layer or a tool URL.
	const everything =
		JSON.stringify(await page.evaluate(() => window.dataLayer)) +
		JSON.stringify(await pixel(page)) +
		requests.join(" ");
	for (const secret of ["0912345678", "Khách Đo Lường", "Phố Riêng Tư"])
		expect(everything).not.toContain(secret);
});

test("Meta Pixel counts a page view for each page, also when moving within the site", async ({
	page,
}) => {
	await stubTools(page);
	await page.goto("/");
	await bar(page).getByRole("button", { name: "Chấp nhận tất cả" }).click();
	await expect
		.poll(
			async () =>
				(await pixelEvents(page)).filter((e) => e === "PageView").length,
		)
		.toBe(1);
	// A link inside the site changes the page without a full reload.
	await page.locator('main a[href^="/san-pham/"]:visible').first().click();
	await expect(page).toHaveURL(/\/san-pham\//);
	await expect
		.poll(
			async () =>
				(await pixelEvents(page)).filter((e) => e === "PageView").length,
		)
		.toBe(2);
});

for (const [width, height] of [
	[320, 640],
	[390, 844],
	[768, 1024],
	[1440, 900],
] as const)
	test(`cookie bar fits and hides nothing important at ${width}`, async ({
		page,
	}) => {
		await stubTools(page);
		await page.setViewportSize({ width, height });
		for (const path of ["/", "/gio-hang"]) {
			if (path === "/gio-hang")
				await page.evaluate(() =>
					localStorage.setItem(
						"elimaz-cart-v1",
						JSON.stringify({
							version: 1,
							lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
						}),
					),
				);
			await page.goto(path);
			await expect(bar(page)).toBeVisible();
			const box = (await bar(page).boundingBox())!;
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
			expect(box.y + box.height).toBeLessThanOrEqual(height);
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBeLessThanOrEqual(width + 1);
			// Nothing inside the card (text, buttons) runs past its edges.
			expect(
				await bar(page).evaluate((card) => {
					const edge = card.getBoundingClientRect();
					return [...card.querySelectorAll("*")]
						.map((el) => el.getBoundingClientRect())
						.filter(
							(r) =>
								r.width && (r.left < edge.left - 1 || r.right > edge.right + 1),
						).length;
				}),
			).toBe(0);
			// It sits above the phone tab bar / cart total bar, never on top of them (once the page has measured
			// its bottom bar).
			for (const selector of [".tab-bar", ".cart-total-bar"]) {
				const other = page.locator(selector);
				if ((await other.count()) && (await other.first().isVisible()))
					await expect
						.poll(
							async () => {
								const b = (await bar(page).boundingBox())!;
								const o = (await other.first().boundingBox())!;
								return b.y + b.height - o.y;
							},
							{ message: `${path} ${selector}` },
						)
						.toBeLessThanOrEqual(1);
			}
			await expect(
				bar(page).getByRole("button", { name: "Chấp nhận tất cả" }),
			).toBeInViewport();
			await page.screenshot({
				path: `docs/release/screenshots/cookie-bar-${width}${path === "/" ? "" : "-cart"}.png`,
			});
		}
	});

// Owner 08/11/2026 (GA review: 72 began checkout, 27 bought): where checkout stops, without anything the shopper typed.
test("checkout measures why an order stops and how far the form got when the shopper leaves", async ({
	page,
}) => {
	await stubTools(page);
	await page.goto("/");
	await bar(page).getByRole("button", { name: "Chấp nhận tất cả" }).click();
	await page.evaluate(() =>
		localStorage.setItem(
			"elimaz-cart-v1",
			JSON.stringify({
				version: 1,
				lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
			}),
		),
	);
	// The delivery services fail once: that stop is measured, then "Thử lại" works.
	let failShipping = true;
	await page.route("**/commerce/v1/shipping-options", (route) => {
		if (!failShipping) return route.continue();
		failShipping = false;
		return route.fulfill({
			status: 503,
			contentType: "application/json",
			body: JSON.stringify({ error: { code: "CRM_UNAVAILABLE" } }),
		});
	});
	await page.goto("/dat-hang");
	await expect
		.poll(async () => (await events(page)).map((e) => e[1]))
		.toContain("begin_checkout");
	const stops = async () =>
		(await events(page))
			.filter((e) => e[1] === "checkout_stop")
			.map((e) => e[2] as Record<string, unknown>);

	// "Đặt hàng" on an empty form: which fields stopped it.
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	await expect.poll(stops).toHaveLength(1);
	expect((await stops())[0]).toMatchObject({
		reason: "invalid_fields",
		fields: "name,mobile,city,address",
	});
	expect(
		(await events(page)).find((e) => e[1] === "checkout_submit")![2],
	).toMatchObject({ step: "contact" });

	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách Bỏ Dở");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0987654321");
	await page
		.getByLabel("Số nhà, tên đường", { exact: true })
		.fill("34 Ngõ Bí Mật");
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	await expect
		.poll(async () => (await stops()).map((s) => s.reason))
		.toContain("shipping_load_failed");
	await page.getByRole("button", { name: /Thử lại/ }).click();
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect
		.poll(async () => (await events(page)).map((e) => e[1]))
		.toContain("add_shipping_info");

	// The shopper switches app with everything filled in: one checkout_leave, at "ready", with the last stop.
	const hide = () =>
		page.evaluate(() => {
			Object.defineProperty(document, "visibilityState", {
				configurable: true,
				get: () => "hidden",
			});
			document.dispatchEvent(new Event("visibilitychange"));
		});
	await hide();
	await hide();
	const leaves = (await events(page)).filter((e) => e[1] === "checkout_leave");
	expect(leaves).toHaveLength(1);
	expect(leaves[0][2]).toMatchObject({
		step: "ready",
		last_stop: "shipping_load_failed",
	});

	// Codes and field names only: nothing typed reaches the data layer.
	const layer = JSON.stringify(await page.evaluate(() => window.dataLayer));
	for (const secret of ["0987654321", "Khách Bỏ Dở", "Ngõ Bí Mật"])
		expect(layer).not.toContain(secret);
});

test("a shopper who leaves checkout half-way is counted at the step they reached", async ({
	page,
}) => {
	await stubTools(page);
	await page.goto("/");
	await bar(page).getByRole("button", { name: "Chấp nhận tất cả" }).click();
	await page.evaluate(() =>
		localStorage.setItem(
			"elimaz-cart-v1",
			JSON.stringify({
				version: 1,
				lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
			}),
		),
	);
	await page.goto("/dat-hang");
	await expect
		.poll(async () => (await events(page)).map((e) => e[1]))
		.toContain("begin_checkout");
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách Xem Thử");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0911222333");
	// Back to the home page inside the shop: checkout closes without the page being hidden.
	await page.locator("header a[href='/']").first().click();
	await page.waitForURL((url) => url.pathname === "/");
	const leaves = (await events(page)).filter((e) => e[1] === "checkout_leave");
	expect(leaves).toHaveLength(1);
	expect(leaves[0][2]).toMatchObject({ step: "address" });
	expect(leaves[0][2]).not.toHaveProperty("last_stop");
});
