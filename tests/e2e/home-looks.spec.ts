import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "./app-origin";

type AdminProduct = {
	id: string;
	name: string;
	categoryId: string;
	inStock: boolean;
	colors: { name: string; photos: { url: string; src: string }[] }[];
};
async function admin(page: Page) {
	const post = (url: string, data: unknown) =>
		page.request.post(url, { data, headers: { Origin: appOrigin() } });
	expect(
		(
			await post("/api/admin/login", {
				email: "e2e-admin@elimaz.test",
				password: "e2e-admin-password-1",
			})
		).status(),
	).toBe(200);
	const data = (await (await page.request.get("/api/admin/looks")).json())
		.data as { revision: number; products: AdminProduct[] };
	return {
		data,
		save: (revision: number, looks: unknown[]) =>
			post("/api/admin/looks/save", { revision, looks }),
	};
}

// Owner 29/10 (mockup A): "Hôm nay mặc gì?" replaces the category circles once staff save looks in the admin; each
// look buys as a whole (a size per piece, pieces can be left out) or piece by piece, in one popup.
test("home looks: from the admin list to the cart, at phone and laptop widths", async ({
	page,
}) => {
	const { data, save } = await admin(page);
	const usable = data.products.filter(
		(p) => p.inStock && p.colors.some((c) => c.photos.length),
	);
	const top = usable[0];
	const bottom =
		usable.find((p) => p.categoryId !== top.categoryId) ?? usable[1];
	const color = (p: AdminProduct) =>
		p.colors.find((c) => c.photos.length) as AdminProduct["colors"][number];
	const look = {
		id: "0b6f3a1c-2d4e-4f5a-8b6c-7d8e9f0a1b2c",
		enabled: true,
		name: "Đi làm ngày thường",
		title: "",
		items: [
			{ productId: top.id, color: color(top).name, x: 50, y: 32 },
			{ productId: bottom.id, color: color(bottom).name, x: 48, y: 66 },
		],
		photo: color(bottom).photos[0].url,
		categoryIds: [],
		modelHeight: 162,
		modelSize: "S",
	};
	const saved = await save(data.revision, [
		look,
		{
			...look,
			id: "1c7a4b2d-3e5f-4a6b-9c7d-8e9f0a1b2c3d",
			name: "Họp quan trọng",
			items: [look.items[0]],
			photo: color(top).photos[0].url,
		},
	]);
	expect(saved.status()).toBe(200);
	const revision = (await saved.json()).data.revision;
	// A stale revision is refused, not silently overwritten.
	expect((await save(data.revision, [])).status()).toBe(409);

	for (const [width, height] of [
		[390, 844],
		[1512, 767],
	]) {
		await page.setViewportSize({ width, height });
		await page.goto("/");
		const section = page.getByRole("region", { name: "Hôm nay mặc gì?" });
		await expect(section).toBeVisible();
		// Lab "Thanh lịch tối giản · bản đầy đủ" (owner 03/11): the looks come first, the category tiles follow.
		await expect(
			page.getByRole("navigation", { name: "Danh mục" }),
		).toBeVisible();
		await expect(
			section.getByRole("tab", { name: "Đi làm ngày thường" }),
		).toHaveAttribute("aria-selected", "true");
		await expect(section.getByText("Mẫu 1m62 · size S")).toBeVisible();
		await expect(
			section.getByRole("button", { name: `Xem ${top.name}` }),
		).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		if (width >= 1000) {
			// The whole look fits one laptop screen under the sticky header.
			await section.scrollIntoViewIfNeeded();
			await page.evaluate(() => {
				const s = document.querySelector(".home-looks") as HTMLElement;
				scrollTo(0, s.getBoundingClientRect().top + scrollY - 148);
			});
			const box = await section.locator(".looks-photo").boundingBox();
			expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
			await expect(section.locator(".looks-cta .button")).toBeInViewport();
		}

		// Buy the whole look: no size yet → nudged; leave one piece out → one line added.
		await section.getByRole("button", { name: "Thêm cả bộ vào giỏ" }).click();
		const dialog = page.getByRole("dialog");
		await expect(
			dialog.getByRole("heading", { name: "Mua cả bộ" }),
		).toBeVisible();
		await dialog.getByRole("button", { name: "Thêm 2 món vào giỏ" }).click();
		await expect(dialog.getByText("Chọn size trước nhé").first()).toBeVisible();
		await dialog.getByRole("checkbox", { name: `Mua ${bottom.name}` }).click();
		await dialog
			.locator(".looks-row")
			.first()
			.locator(".looks-sizes button:not(.is-out)")
			.first()
			.click();
		await dialog.getByRole("button", { name: "Thêm 1 món vào giỏ" }).click();
		await expect(dialog).toHaveCount(0);
		await expect(
			page
				.getByRole("status")
				.getByText(/Đã thêm/)
				.first(),
		).toBeVisible();

		// One piece's detail opens in the same sheet; "Cả bộ" goes back to the whole look.
		await section.getByRole("button", { name: "Thêm cả bộ vào giỏ" }).click();
		await dialog
			.getByRole("button", { name: `Xem chi tiết ${bottom.name}` })
			.click();
		await expect(
			dialog.getByRole("link", { name: /Xem trang sản phẩm đầy đủ/ }),
		).toHaveAttribute("href", /\/san-pham\//);
		await dialog.getByRole("button", { name: /Cả bộ \(2 món\)/ }).click();
		await expect(
			dialog.getByRole("heading", { name: "Mua cả bộ" }),
		).toBeVisible();
		await dialog.getByRole("button", { name: "Đóng" }).click();

		// Another occasion: one piece, so "Thêm vào giỏ" instead of "Thêm cả bộ vào giỏ".
		await section.getByRole("tab", { name: "Họp quan trọng" }).click();
		await expect(
			section.getByRole("button", { name: "Thêm vào giỏ", exact: true }),
		).toBeVisible();

		// "Mua ngay" (owner 03/11): the chosen pieces go straight to checkout as the only ticked lines.
		await section
			.getByRole("button", { name: "Mua ngay", exact: true })
			.click();
		await expect(
			dialog.getByRole("heading", { name: "Chọn size" }),
		).toBeVisible();
		await dialog
			.locator(".looks-row")
			.first()
			.locator(".looks-sizes button:not(.is-out)")
			.first()
			.click();
		await dialog.getByRole("button", { name: "Mua ngay 1 món" }).click();
		await expect(page).toHaveURL(/\/dat-hang/);
		await expect(
			page.locator(".checkout-products, .co-items").first(),
		).toContainText(top.name);
	}

	// An empty list brings the category circles back.
	expect((await save(revision, [])).status()).toBe(200);
	await page.goto("/");
	await expect(
		page.getByRole("navigation", { name: "Danh mục" }),
	).toBeVisible();
	await expect(
		page.getByRole("region", { name: "Hôm nay mặc gì?" }),
	).toHaveCount(0);
});
