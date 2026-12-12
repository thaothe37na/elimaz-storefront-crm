import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { crmLooksAdmin } from "./crm-staff";
import { onCrm } from "./fixture-ids";

type AdminProduct = {
	id: string;
	name: string;
	categoryId: string;
	inStock: boolean;
	colors: { name: string; photos: { url: string; src: string }[] }[];
};
async function admin(page: Page) {
	if (onCrm) {
		// On the CRM source looks are the CRM's (website admin: 410 moved_to_crm): staff save them in the console, and
		// the website shows them once its copy is refreshed (crmLooksAdmin waits for that).
		const crm = await crmLooksAdmin();
		return {
			data: crm.data as { revision: number; products: AdminProduct[] },
			save: async (revision: number, looks: unknown[]) => {
				const r = await crm.save(revision, looks);
				return {
					status: () => r.status,
					json: async () => ({ data: { revision: r.revision } }),
				};
			},
		};
	}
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

/**
 * On the CRM source the home page shows the looks from the website's copy, which follows the CRM with a delay (cache +
 * change feed, about 1–2.5 minutes): reload until the section is shown (or gone) before asserting on it.
 */
async function homeShowsLooks(page: Page, shown: boolean) {
	if (!onCrm) return;
	test.setTimeout(test.info().timeout + 150_000);
	await expect
		.poll(
			async () => {
				await page.goto("/");
				return await page
					.getByRole("region", { name: "Hôm nay mặc gì?" })
					.isVisible();
			},
			{ timeout: 150_000, intervals: [3_000] },
		)
		.toBe(shown);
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

	await homeShowsLooks(page, true);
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
		// Owner 06/11 (mockup "bộ phối + mua thêm", option B): on phones the photo is a 132px picture beside the title and
		// price, so its price dots are dropped; laptops keep them.
		if (width < 760)
			await expect(
				section.getByRole("button", { name: `Xem ${top.name}` }),
			).toBeHidden();
		else
			await expect(
				section.getByRole("button", { name: `Xem ${top.name}` }),
			).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		// Owner 05/11: the row under the look is "Bán chạy cho dịp này" — the occasion's best sellers of the last 30
		// days, shown only with at least 4 (ranking in tests/home-looks.test.ts). The e2e catalogue has no sales
		// figures, so no row is invented from other products.
		await expect(section.locator(".looks-picks")).toHaveCount(0);
		// The rail below only shows with a full row of its own; when it shows, the mouse wheel over it scrolls the page
		// and the first colour dot is not cut at its left edge.
		const rail = section.locator(".rail");
		if (await rail.count()) {
			await expect(rail.locator(".pc")).not.toHaveCount(0);
			expect(await rail.locator(".pc").count()).toBeGreaterThanOrEqual(4);
			await rail.scrollIntoViewIfNeeded();
			expect(
				await rail.evaluate((el) => el.scrollHeight - el.clientHeight),
			).toBeLessThanOrEqual(0);
			const dot = await rail.evaluate((el) => {
				const r = el.getBoundingClientRect();
				const i = el.querySelector(".swb i")?.getBoundingClientRect();
				return i ? i.left - 4 - r.left : 0;
			});
			expect(dot).toBeGreaterThanOrEqual(0);
			const railBox = (await rail.boundingBox())!;
			const before = await page.evaluate(() => scrollY);
			await page.mouse.move(
				railBox.x + railBox.width / 2,
				railBox.y + railBox.height / 2,
			);
			await page.mouse.wheel(0, 200);
			await expect
				.poll(() => page.evaluate(() => scrollY))
				.toBeGreaterThan(before);
		}
		if (width >= 760) {
			// Neither side is left empty: the photo is as tall as the panel beside it.
			const photo = (await section.locator(".looks-photo").boundingBox())!;
			const body = (await section.locator(".la-panel").boundingBox())!;
			expect(
				Math.abs(photo.y + photo.height - (body.y + body.height)),
			).toBeLessThanOrEqual(2);
		}
		if (width < 760) {
			// Option B: the whole look — photo, title, price, pieces with sizes and both buttons — fits the first screen
			// once the look reaches the top (it took over a screen with the full-width 4:5 photo).
			const photo = (await section.locator(".looks-photo").boundingBox())!;
			expect(Math.round(photo.width)).toBe(132);
			await section
				.locator(".la-main")
				.evaluate((e) =>
					scrollTo(0, e.getBoundingClientRect().top + scrollY - 56),
				);
			await expect(section.locator(".looks-cta .button")).toBeInViewport({
				ratio: 1,
			});
			const title = (await section.locator(".la-title").boundingBox())!;
			expect(title.x).toBeGreaterThan(photo.x + photo.width);
		}
		await page.evaluate(() => scrollTo(0, 0));
		if (width >= 1000) {
			// Owner 05/11 style 2: a lower block (the panel sets the height), the photo stays a real picture beside the
			// pieces — at least 360px tall — and the buttons are in view.
			const box = await section.locator(".looks-photo").boundingBox();
			expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(360);
			await section.locator(".looks-cta .button").scrollIntoViewIfNeeded();
			await expect(section.locator(".looks-cta .button")).toBeInViewport();
		}

		// Owner 04/11, option A ("phương án A ok, nhỏ gọn, vừa một màn"): sizes are picked right in the panel and the
		// whole look goes to the cart from there — no popup. No size yet → each piece is nudged.
		const pick = (name: string) =>
			section
				.getByRole("group", { name: `Size ${name}` })
				.locator("button:not(.is-out)")
				.first()
				.click();
		await section.getByRole("button", { name: "Thêm cả bộ vào giỏ" }).click();
		await expect(page.getByRole("dialog")).toHaveCount(0);
		// Owner 05/11 ("cảnh báo chưa nổi bật, tưởng lỗi"): each piece without a size says so in red, its sizes are
		// outlined, a red line above the buttons repeats it, and the keyboard lands on the first size to pick.
		const missing = section.locator(".looks-need-size");
		await expect(missing).toHaveCount(2);
		await expect(missing.first()).toHaveText("Bạn chưa chọn size cho món này");
		await expect(section.locator(".looks-sizes.need")).toHaveCount(2);
		await expect(section.locator(".looks-need")).toHaveText(
			"Chọn size cho 2 món ở trên trước khi thêm vào giỏ",
		);
		// The keyboard lands on the first size that can be bought, never on a sold-out one.
		await expect(
			section
				.getByRole("group", { name: `Size ${top.name}` })
				.locator("button:not(.is-out)")
				.first(),
		).toBeFocused();
		await pick(top.name);
		await expect(missing).toHaveCount(1);
		await expect(section.locator(".looks-need")).toContainText("1 món");
		await pick(bottom.name);
		await expect(section.locator(".looks-need")).toHaveCount(0);
		await section.getByRole("button", { name: "Thêm cả bộ vào giỏ" }).click();
		await expect(
			page
				.getByRole("status")
				.getByText(/Đã thêm/)
				.first(),
		).toBeVisible();
		await page.keyboard.press("Escape");

		// A price tag on the photo opens that piece's detail; "Cả bộ" goes to the whole look, "Đóng" closes. Laptops
		// only since 06/11 (option B: phones show a small photo without price tags).
		if (width >= 760) {
			await section
				.getByRole("button", { name: `2. Xem ${bottom.name}` })
				.click();
			const dialog = page.getByRole("dialog");
			await expect(
				dialog.getByRole("link", { name: /Xem trang sản phẩm đầy đủ/ }),
			).toHaveAttribute("href", /\/san-pham\//);
			await dialog.getByRole("button", { name: /Cả bộ \(2 món\)/ }).click();
			await expect(
				dialog.getByRole("heading", { name: "Mua cả bộ" }),
			).toBeVisible();
			await dialog.getByRole("button", { name: "Đóng" }).click();
			await expect(dialog).toHaveCount(0);
		}

		// Another occasion: one piece, so "Thêm vào giỏ" instead of "Thêm cả bộ vào giỏ".
		await section.getByRole("tab", { name: "Họp quan trọng" }).click();
		await expect(
			section.getByRole("button", { name: "Thêm vào giỏ", exact: true }),
		).toBeVisible();

		// "Mua ngay" (owner 03/11): the chosen pieces go straight to checkout as the only ticked lines.
		await pick(top.name);
		await section
			.getByRole("button", { name: "Mua ngay", exact: true })
			.click();
		await expect(page).toHaveURL(/\/dat-hang/);
		await expect(
			page.locator(".checkout-products, .co-items").first(),
		).toContainText(top.name);
	}

	// An empty list brings the category circles back.
	expect((await save(revision, [])).status()).toBe(200);
	await homeShowsLooks(page, false);
	await page.goto("/");
	await expect(
		page.getByRole("navigation", { name: "Danh mục" }),
	).toBeVisible();
	await expect(
		page.getByRole("region", { name: "Hôm nay mặc gì?" }),
	).toHaveCount(0);
});
