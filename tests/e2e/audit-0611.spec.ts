import { expect, test } from "@playwright/test";
import { productPath, variantId } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// 06/11 slop audit, fixes with no visual change: guests get no 401 from the wishlist on any page, and the product
// list never skips a heading level (h1 → h3) at phone or laptop width.
const WIDTHS = [390, 1512];

for (const width of WIDTHS) {
	test(`guest pages make no 4xx/5xx engagement call at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		const bad: string[] = [];
		page.on("response", (r) => {
			if (r.url().includes("/api/engagement/") && r.status() >= 400)
				bad.push(`${r.status()} ${r.url()}`);
		});
		for (const path of [
			"/",
			"/san-pham",
			productPath("chan-vay-chu-a-xoe"),
			"/yeu-thich",
		]) {
			await page.goto(path);
			await page.waitForLoadState("networkidle");
		}
		expect(bad).toEqual([]);
	});

	for (const path of ["/san-pham", "/san-pham?q=v%C3%A1y"]) {
		test(`list ${path} headings do not skip a level at ${width}px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(path);
			await expect(page.locator(".product-card").first()).toBeVisible();
			const levels = await page.evaluate(() =>
				[
					...document.querySelectorAll(
						"main h1, main h2, main h3, main h4, main h5, main h6",
					),
				]
					.filter((h) => h.checkVisibility())
					.map((h) => Number(h.tagName[1])),
			);
			expect(levels[0]).toBe(1);
			const jumps = levels.filter((l, i) => i > 0 && l > levels[i - 1] + 1);
			expect(jumps, `levels in order: ${levels.join(" ")}`).toEqual([]);
		});
	}
}

// 06/11 audit fixes the owner approved from the before/after mockup ("sửa lỗi rà soát"). The 4+ colour "+N" rule is
// unit-tested (tests/swatch.test.ts): the test catalogue has no model with four colours.
async function checkoutWith(
	page: import("@playwright/test").Page,
	quantity: number,
) {
	await page.goto("/");
	await page.evaluate(
		({ id, q }) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: id, quantity: q }],
				}),
			),
		{ id: variantId("test-skirt-navy-xl"), q: quantity },
	);
	await page.goto("/dat-hang");
	return page.locator(".line-pair").filter({ hasText: "Phí giao hàng" });
}

for (const width of WIDTHS) {
	test(`checkout fee line reads "Miễn phí" before a service once the order qualifies at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		// 499.000 ₫ is under the 500.000 ₫ test threshold; two are over it.
		const under = await checkoutWith(page, 1);
		await expect(under).toContainText("Chọn dịch vụ");
		const over = await checkoutWith(page, 2);
		await expect(over.locator(".fee-free")).toHaveText("Miễn phí");
		await expect(over).not.toContainText("Chọn dịch vụ");
		await expect(over.locator(".fee-free")).toHaveCSS(
			"color",
			"rgb(62, 98, 82)",
		);
	});

	test(`feedback page: dark send button and Zalo hours at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/gop-y");
		const send = page.getByRole("button", { name: "Gửi góp ý" });
		await expect(send).toBeVisible();
		await expect(send).toHaveCSS("background-color", "rgb(43, 38, 36)");
		const side = page.locator(".fbk-side p").first();
		await expect(side).toContainText(
			"nhắn Zalo ELIMAZ (8:30–17:30 hằng ngày).",
		);
		await expect(side).not.toContainText("trả lời ngay");
	});

	test(`info-page note has the taupe side bar, not red, at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/thong-tin/chon-kich-co");
		const note = page.locator(".warnbox.info-note").first();
		await expect(note).toBeVisible();
		await expect(note).toHaveCSS("border-left-color", "rgb(88, 80, 77)");
	});

	test(`product cards with up to three colours show every colour and no "+N" at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/san-pham");
		await expect(page.locator(".product-card").first()).toBeVisible();
		const rows = await page
			.locator(".sw-float")
			.evaluateAll((groups) =>
				groups.map((g) => [
					Number.parseInt(g.getAttribute("aria-label") ?? "0", 10),
					g.querySelectorAll("button.swb").length,
					g.querySelectorAll(".sw-more").length,
				]),
			);
		expect(rows.length).toBeGreaterThan(0);
		for (const [n, shown, more] of rows)
			expect([shown, more]).toEqual(n > 3 ? [2, 1] : [n, 0]);
	});
}

test("phone search hint is lower case after Tìm", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const hint = page.locator("button.search-m span");
	await expect(hint).toHaveText(/^Tìm /);
	const text = (await hint.textContent()) ?? "";
	const first = text.charAt(4);
	expect(first, text).toBe(first.toLocaleLowerCase("vi"));
});
