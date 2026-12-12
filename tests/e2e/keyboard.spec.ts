import { expect, type Page, test } from "@playwright/test";
import { openSearch } from "./search";
import { variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Owner 2026-10-25: on iPhone the ward list slid under the on-screen keyboard while searching. Desktop browsers
// have no soft keyboard, so the test stands in for iOS: a visual viewport that shrinks by the keyboard height while
// the layout viewport stays the same (what Safari does).
const KEYBOARD = 336;
async function fakeKeyboard(page: Page) {
	await page.addInitScript(() => {
		const target = new EventTarget() as EventTarget & Record<string, unknown>;
		let height = innerHeight;
		Object.defineProperties(target, {
			height: { get: () => height },
			width: { get: () => innerWidth },
			offsetTop: { get: () => 0 },
			offsetLeft: { get: () => 0 },
			scale: { get: () => 1 },
		});
		Object.defineProperty(window, "visualViewport", { get: () => target });
		(window as unknown as { showKeyboard: (px: number) => void }).showKeyboard =
			(px: number) => {
				height = innerHeight - px;
				target.dispatchEvent(new Event("resize"));
			};
	});
}
const showKeyboard = (page: Page, px: number) =>
	page.evaluate((px) => {
		(window as unknown as { showKeyboard: (px: number) => void }).showKeyboard(
			px,
		);
	}, px);
const visibleBottom = (page: Page) =>
	page.evaluate((kb) => innerHeight - kb, KEYBOARD);

for (const [width, height] of [
	[375, 667],
	[393, 852],
	[430, 932],
] as const)
	test(`address search list stays above the keyboard at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await fakeKeyboard(page);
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
		await page
			.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
			.click();
		await page
			.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
			.click();
		const sheet = page.locator(".dialog-content");
		await expect(sheet).toBeVisible();
		const search = sheet
			.getByRole("searchbox")
			.or(sheet.locator("input"))
			.first();
		await search.focus();
		await showKeyboard(page, KEYBOARD);
		await search.fill("Phường");
		const limit = await visibleBottom(page);
		await expect
			.poll(
				async () =>
					(await sheet.boundingBox())!.y + (await sheet.boundingBox())!.height,
			)
			.toBeLessThanOrEqual(limit + 1);
		const option = sheet.getByRole("option").first();
		const box = (await option.boundingBox())!;
		expect(box.y + box.height).toBeLessThanOrEqual(limit + 1);
		// Choosing works without closing the keyboard first.
		await option.click();
		await expect(sheet).toBeHidden();
	});

test("the search panel shrinks to the area above the keyboard", async ({
	page,
}) => {
	await page.setViewportSize({ width: 393, height: 852 });
	await fakeKeyboard(page);
	await page.goto("/");
	const field = (await openSearch(page)).getByRole("searchbox", {
		name: "Tìm sản phẩm",
		exact: true,
	});
	await field.click();
	await showKeyboard(page, KEYBOARD);
	const panel = page.locator(".search-layer");
	if (await panel.count()) {
		await expect
			.poll(async () => {
				const b = (await panel.boundingBox())!;
				return b.y + b.height;
			})
			.toBeLessThanOrEqual((await visibleBottom(page)) + 1);
	}
});
