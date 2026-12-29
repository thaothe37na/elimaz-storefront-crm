import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { productPath, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

async function accepted(page: Page) {
	const origin = appOrigin();
	const data = {
		lines: [{ variantId: variantId("test-skirt-navy-xl"), quantity: 1 }],
		recipient: {
			name: "Khách thử khóa giỏ",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const post = async (path: string, body: unknown) =>
		(
			await page.request.post("/commerce/v1/" + path, {
				headers: { origin },
				data: body,
			})
		).json();
	const shipping = await post("shipping-options", data),
		quote = await post("quotes", {
			...data,
			shippingOptionRef: shipping.data.options[0].ref,
		}),
		result = await post("checkouts", {
			quoteId: quote.data.id,
			quoteVersion: 1,
			idempotencyKey: crypto.randomUUID(),
		});

	return result;
}
async function hold(page: Page) {
	await page.evaluate(() => {
		const state = window as unknown as {
			cartHeld?: boolean;
			releaseCart?: () => void;
		};
		void navigator.locks.request(
			"elimaz-cart-v1",
			() =>
				new Promise<void>((resolve) => {
					state.cartHeld = true;
					state.releaseCart = resolve;
				}),
		);
	});
	await page.waitForFunction(
		() => (window as unknown as { cartHeld?: boolean }).cartHeld,
	);
}
async function release(page: Page) {
	await page.evaluate(() =>
		(window as unknown as { releaseCart: () => void }).releaseCart(),
	);
}
test("all cart writers wait for the same origin lock and queued additions preserve both SKUs", async ({
	page,
	context,
}) => {
	await page.goto(productPath("so-mi-co-duc-dai-tay"));
	await page.getByRole("button", { name: "Chọn size M", exact: true }).click();
	const other = await context.newPage();
	await other.goto(productPath("quan-suong-khoa-suon"));
	await other.getByRole("button", { name: "Chọn size M", exact: true }).click();
	await hold(page);
	try {
		await Promise.all([
			page
				.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
				.click(),
			other
				.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
				.click(),
		]);
		expect(
			await page.evaluate(
				() =>
					JSON.parse(localStorage.getItem("elimaz-cart-v1") ?? '{"lines":[]}')
						.lines,
			),
		).toEqual([]);
		await expect(
			page.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true }),
		).toBeDisabled();
	} finally {
		await release(page);
	}
	await expect(
		page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	await expect(
		other.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	const lines = await page.evaluate(
		() => JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines,
	);
	expect(lines.map((l: { variantId: string }) => l.variantId).sort()).toEqual(
		[variantId("test-pants-brown-m"), variantId("test-shirt-pink-m")].sort(),
	);
	await other.close();
});
test("a tab that still reads the cart from before another tab's write keeps both SKUs (Safari copies it late)", async ({
	page,
	context,
}) => {
	const other = await context.newPage();
	// The late copy, on every browser: this tab reads "no cart" until its own write.
	await other.addInitScript(() => {
		const { getItem, setItem } = Storage.prototype;
		let late = true;
		Storage.prototype.getItem = function (key) {
			return late && key === "elimaz-cart-v1" ? null : getItem.call(this, key);
		};
		Storage.prototype.setItem = function (key, value) {
			if (key === "elimaz-cart-v1") late = false;
			return setItem.call(this, key, value);
		};
	});
	await page.goto(productPath("so-mi-co-duc-dai-tay"));
	await other.goto(productPath("quan-suong-khoa-suon"));
	for (const tab of [page, other]) {
		await tab.getByRole("button", { name: "Chọn size M", exact: true }).click();
	}
	for (const tab of [page, other]) {
		await tab
			.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
			.click();
		await expect(
			tab.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
		).toBeVisible();
	}
	for (const tab of [page, other])
		await expect
			.poll(() =>
				tab.evaluate(() =>
					JSON.parse(localStorage.getItem("elimaz-cart-v1")!)
						.lines.map((l: { variantId: string }) => l.variantId)
						.sort(),
				),
			)
			.toEqual(
				[
					variantId("test-pants-brown-m"),
					variantId("test-shirt-pink-m"),
				].sort(),
			);
	await other.close();
});
test("IndexedDB that never answers does not hold up the cart, and the bag count and the added panel come together", async ({
	page,
}) => {
	await page.addInitScript(() => {
		IDBFactory.prototype.open = () => ({}) as IDBOpenDBRequest;
	});
	await page.goto(productPath("so-mi-co-duc-dai-tay"));
	await page.getByRole("button", { name: "Chọn size M", exact: true }).click();
	await page
		.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
		.click();
	// Checked in the page, frame by frame: a count shown before the panel lets Escape come too early to close it.
	const together = await page.evaluate(
		() =>
			new Promise<boolean>((resolve) => {
				const look = () => {
					if (!document.querySelector(".cart-count"))
						return requestAnimationFrame(look);
					setTimeout(
						() => resolve(!!document.querySelector(".added-toast")),
						100,
					);
				};
				look();
			}),
	);
	expect(together).toBe(true);
	await page.keyboard.press("Escape");
	await expect(page.locator(".added-toast")).toHaveCount(0);
});
test("unsupported locking preserves the old cart and reports the failure instead of an unsafe write", async ({
	page,
}) => {
	await page.addInitScript(() =>
		Object.defineProperty(navigator, "locks", {
			value: undefined,
			configurable: true,
		}),
	);
	await page.goto(productPath("so-mi-co-duc-dai-tay"));
	await page.getByRole("button", { name: "Chọn size M", exact: true }).click();
	await page
		.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
		.click();
	await expect(page.locator(".product-panel [role=alert]")).toContainText(
		"Trình duyệt",
	);
	expect(
		await page.evaluate(() => localStorage.getItem("elimaz-cart-v1")),
	).toBeNull();
});
test("two result tabs apply one purchase once and keep items added after submission", async ({
	page,
	context,
}) => {
	await page.goto("/");
	const result = await accepted(page);
	expect(result.data.status).toBe("ACCEPTED");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 3 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	// Hold the lock from a third tab, so the two result pages cannot bypass it.
	const keeper = await context.newPage();
	await keeper.goto("/");
	await hold(keeper);
	const other = await context.newPage();
	const url = "/ket-qua-dat-hang?intent=" + result.data.intentRef;
	try {
		await Promise.all([page.goto(url), other.goto(url)]);
		await expect(
			page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
		).toBeVisible();
		await expect(
			other.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
		).toBeVisible();
		expect(
			await page.evaluate(
				() =>
					JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines[0].quantity,
			),
		).toBe(3);
	} finally {
		await release(keeper);
	}
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines[0]
						?.quantity,
			),
		)
		.toBe(2);
	await expect
		.poll(() =>
			page.evaluate(
				() => JSON.parse(localStorage.getItem("elimaz-cart-v1")!).appliedOrders,
			),
		)
		.toEqual([result.data.orderRef]);
	await other.reload();
	await expect(
		other.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	expect(
		await page.evaluate(
			() =>
				JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines[0].quantity,
		),
	).toBe(2);
	await keeper.close();
	await other.close();
});
test("storage failure after acceptance preserves cart and receipt, then retry applies once", async ({
	page,
}) => {
	await page.goto("/");
	const result = await accepted(page);
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 3 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	await page.addInitScript(() => {
		const original = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (
				this === localStorage &&
				key === "elimaz-cart-v1" &&
				sessionStorage.getItem("test-allow-cart-write") !== "1"
			)
				throw new DOMException("Test quota failure", "QuotaExceededError");
			return original.call(this, key, value);
		};
	});
	await page.goto("/ket-qua-dat-hang?intent=" + result.data.intentRef);
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	await expect(page.locator(".order-result [role=alert]")).toContainText(
		"Chưa cập nhật được giỏ",
	);
	const state = await page.evaluate(() =>
		JSON.parse(localStorage.getItem("elimaz-cart-v1")!),
	);
	expect(state.lines[0].quantity).toBe(3);
	expect(state.appliedOrders).toBeUndefined();
	await page.evaluate(() =>
		sessionStorage.setItem("test-allow-cart-write", "1"),
	);
	await page.getByRole("button", { name: "Kiểm tra lại", exact: true }).click();
	await expect
		.poll(() =>
			page.evaluate(
				() => JSON.parse(localStorage.getItem("elimaz-cart-v1")!).appliedOrders,
			),
		)
		.toEqual([result.data.orderRef]);
	expect(
		await page.evaluate(
			() =>
				JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines[0].quantity,
		),
	).toBe(2);
});
test("a blocked lock times out without a late cart write, and the next attempt succeeds", async ({
	page,
	context,
}) => {
	await page.goto(productPath("so-mi-co-duc-dai-tay"));
	await page.getByRole("button", { name: "Chọn size M", exact: true }).click();
	const keeper = await context.newPage();
	await keeper.goto("/");
	await hold(keeper);
	try {
		await page
			.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
			.click();
		await expect(page.locator(".product-panel [role=alert]")).toContainText(
			"thử lại sau ít giây",
			{ timeout: 8000 },
		);
	} finally {
		await release(keeper);
	}
	expect(
		await page.evaluate(() => localStorage.getItem("elimaz-cart-v1")),
	).toBeNull();
	await page
		.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true })
		.click();
	await expect(
		page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	expect(
		await page.evaluate(
			() =>
				JSON.parse(localStorage.getItem("elimaz-cart-v1")!).lines[0].quantity,
		),
	).toBe(1);
	await keeper.close();
});
