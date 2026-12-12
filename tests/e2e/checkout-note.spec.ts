import { expect, type Page, test } from "@playwright/test";
import { variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Owner 07/11: typing Vietnamese in "Thêm ghi chú cho đơn hàng" closed the box. Telex/VNI briefly empty the box
// while adding a tone mark, and the box used to close whenever it was empty. It now opens and closes only on a tap.
async function openCheckout(page: Page) {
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
	const box = page.locator("details.checkout-note:not(.checkout-coupon)");
	await expect(box).toBeVisible();
	return box;
}

for (const width of [390, 1512])
	test(`order note stays open while it is emptied and retyped at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		const box = await openCheckout(page);
		await expect(box).not.toHaveAttribute("open");
		await box.locator("summary").click();
		await expect(box).toHaveAttribute("open");
		const note = page.locator("#orderNote");
		await note.pressSequentially("a");
		// What the Vietnamese keyboard does: remove the letter, then put back the letter with its mark.
		await note.press("Backspace");
		await expect(note).toHaveValue("");
		await expect(box).toHaveAttribute("open");
		await page.keyboard.insertText("ă");
		await note.pressSequentially(" gọi trước khi giao");
		await expect(note).toHaveValue("ă gọi trước khi giao");
		await expect(box).toHaveAttribute("open");
		// Clearing the whole note keeps it open too; only a tap on the heading closes it.
		await note.fill("");
		await expect(box).toHaveAttribute("open");
		await box.locator("summary").click();
		await expect(box).not.toHaveAttribute("open");
	});

test("order note typed with an input method (composition) stays open", async ({
	page,
	browserName,
}) => {
	test.skip(
		browserName !== "chromium",
		"CDP composition events are Chromium only",
	);
	const box = await openCheckout(page);
	await box.locator("summary").click();
	await page.locator("#orderNote").focus();
	const cdp = await page.context().newCDPSession(page);
	for (const step of ["a", "aa", "â"]) {
		await cdp.send("Input.imeSetComposition", {
			text: step,
			selectionStart: step.length,
			selectionEnd: step.length,
		});
	}
	await cdp.send("Input.insertText", { text: "â" });
	await expect(page.locator("#orderNote")).toHaveValue("â");
	await expect(box).toHaveAttribute("open");
});

test("a saved note opens the box when the shopper comes back from the cart", async ({
	page,
}) => {
	const box = await openCheckout(page);
	await box.locator("summary").click();
	await page.locator("#orderNote").fill("Giao giờ hành chính");
	await page.waitForTimeout(400);
	await page.reload();
	await expect(page.locator("#orderNote")).toHaveValue("Giao giờ hành chính");
	await expect(box).toHaveAttribute("open");
});
