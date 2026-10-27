import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("mobile product dock returns missing-size focus and cannot add an unavailable size", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	const dock = page.getByRole("complementary", {
		name: "Mua sản phẩm đang xem",
	});
	await expect(dock).toBeVisible();
	const galleryBox = await page.locator(".product-gallery-track").boundingBox();
	expect(galleryBox!.x).toBe(0);
	expect(galleryBox!.width).toBe(390);
	await expect(page.locator(".gallery-dots button")).toHaveCount(2);
	await expect(page.locator(".gallery-controls > .icon-button")).toHaveCount(0);

	await page.screenshot({
		path: "docs/release/screenshots/product-dock-390.png",
	});
	await dock.getByRole("button", { name: "Thêm vào giỏ", exact: true }).click();
	await expect(
		page.locator(".size-choices button:not(:disabled)").first(),
	).toBeFocused();
	await page.getByRole("button", { name: "Chọn size L", exact: true }).click();
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
	await expect(
		dock.getByRole("button", { name: "Tạm hết size", exact: true }),
	).toBeDisabled();
	await page.getByRole("button", { name: "Chọn size XL", exact: true }).click();
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
	await dock.getByRole("button", { name: "Thêm vào giỏ", exact: true }).click();
	await expect(
		page.getByRole("status", { name: "Đã thêm vào giỏ hàng" }),
	).toBeVisible();
	await expect(
		page
			.getByRole("status", { name: "Đã thêm vào giỏ hàng" })
			.getByText(/Xanh than · Size XL/),
	).toBeVisible();
});
for (const width of [390, 1440])
	test(`size guidance and policy presentation at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/san-pham/chan-vay-chu-a-xoe");
		const care = page.locator(".product-care-disclosure > summary");
		await expect(care).toBeVisible();
		expect(
			await care.evaluate((el) => getComputedStyle(el, "::after").content),
		).toBe('"+"');
		await care.click();
		expect(
			await care.evaluate((el) => getComputedStyle(el, "::after").content),
		).toBe('"−"');
		await care.click();
		await expect(page.locator(".product-panel .product-meta")).toContainText(
			"ECV26.002",
		);
		await page
			.getByRole("button", { name: "Hướng dẫn chọn size", exact: true })
			.click();
		const dialog = page.getByRole("dialog", { name: "Hướng dẫn size" });
		// No model-specific table yet: the shop's skirt chart (waist above the navel) is shown, not empty dashes.
		await expect(dialog.getByRole("table")).toContainText("đo trên rốn 5 cm");
		await dialog.getByRole("button", { name: "Cách đo", exact: true }).click();
		await expect(
			dialog.getByRole("heading", { name: "Vòng eo", exact: true }),
		).toBeVisible();
		await expect(dialog.getByText(/không phải số đo cơ thể/)).toBeVisible();
		await dialog.screenshot({
			path: `docs/release/screenshots/size-guide-${width}.png`,
		});
		const axe = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
			.analyze();
		expect(
			axe.violations.filter(
				(v) => v.impact === "critical" || v.impact === "serious",
			),
		).toEqual([]);
		await page.keyboard.press("Escape");
		await expect(
			page.getByRole("button", { name: "Hướng dẫn chọn size", exact: true }),
		).toBeFocused();
		// "Giao hàng" is now the approved "Dự kiến nhận hàng" block; it still opens the shipping information.
		await page.locator(".delivery-estimate-open").click();
		const policy = page.getByRole("dialog", { name: "Thông tin giao hàng" });
		if (width === 390) {
			const rect = await policy.boundingBox();
			expect(rect!.y).toBeGreaterThan(200);
			expect(rect!.width).toBe(390);
		}
		await expect(
			policy.getByRole("link", { name: /Xem chính sách đầy đủ/ }),
		).toHaveAttribute("target", "_blank");
		await page.keyboard.press("Escape");
		await page.screenshot({
			path: `docs/release/screenshots/product-detail-${width}.png`,
			fullPage: true,
		});
	});
test("gallery thumbnails update color and direct zoom restores focus", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await page.getByRole("button", { name: "Chọn size XL", exact: true }).click();
	await page
		.getByRole("button", { name: "Xem ảnh màu Đen", exact: true })
		.click();
	await expect(
		page.getByRole("button", { name: "Chọn màu Đen", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(
		page.getByRole("button", { name: "Chọn size XL", exact: true }),
	).toHaveAttribute("aria-pressed", "false");
	const zoom = page.getByRole("button", {
		name: "Phóng to ảnh màu Đen",
		exact: true,
	});
	await zoom.click();
	await expect(page.getByRole("dialog", { name: "Xem ảnh" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(zoom).toBeFocused();
	await page.getByRole("region", { name: "Ảnh theo màu sản phẩm" }).focus();
	await page.keyboard.press("ArrowLeft");
	await expect(
		page.getByRole("button", { name: "Chọn màu Xanh than", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
});
test("hovering a thumbnail previews the photo without changing colour or size (owner 27/10)", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	test.skip(
		!(await page.evaluate(
			() => matchMedia("(hover: hover) and (pointer: fine)").matches,
		)),
		"touch screens have no hover; a tap chooses the photo",
	);
	await page.getByRole("button", { name: "Chọn size XL", exact: true }).click();
	const track = page.getByRole("region", { name: "Ảnh theo màu sản phẩm" });
	const shown = () =>
		track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth));
	const navy = page.getByRole("button", {
		name: "Chọn màu Xanh than",
		exact: true,
	});
	const black = page.getByRole("button", {
		name: "Xem ảnh màu Đen",
		exact: true,
	});
	await expect.poll(shown).toBe(0);
	await black.hover();
	await expect.poll(shown).toBe(1);
	await expect(navy).toHaveAttribute("aria-pressed", "true");
	await expect(
		page.getByRole("button", { name: "Chọn size XL", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("heading", { level: 1 }).hover();
	await expect.poll(shown).toBe(0);
	await expect(navy).toHaveAttribute("aria-pressed", "true");
	await black.click();
	await expect.poll(shown).toBe(1);
	await expect(
		page.getByRole("button", { name: "Chọn màu Đen", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
});
