import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";

// Owner 28/10: banners chosen in the admin replace the built-in category banners; an empty list brings them back.
test("home banner follows the admin list, and falls back to the built-in banners", async ({
	page,
}) => {
	const post = (url: string, data: unknown) =>
		page.request.post(url, {
			data,
			headers: { Origin: appOrigin() },
		});
	expect(
		(
			await post("/api/admin/login", {
				email: "e2e-admin@elimaz.test",
				password: "e2e-admin-password-1",
			})
		).status(),
	).toBe(200);
	const current = (await (await page.request.get("/api/admin/banners")).json())
		.data;
	const save = (revision: number, banners: unknown[]) =>
		post("/api/admin/banners/save", { revision, banners });
	const saved = await save(current.revision, [
		{
			id: "6a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
			enabled: true,
			kind: "new",
			kicker: "Bộ mới",
			title: "Công sở, thanh lịch mỗi ngày",
			cta: "Xem bộ mới",
		},
	]);
	expect(saved.status()).toBe(200);
	const revision = (await saved.json()).data.revision;
	// A stale revision is refused, not silently overwritten.
	expect((await save(current.revision, [])).status()).toBe(409);
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		const hero = page.getByRole("region", { name: "Nổi bật tại ELIMAZ" });
		await expect(
			hero.getByRole("heading", { name: "Công sở, thanh lịch mỗi ngày" }),
		).toBeVisible();
		await expect(
			hero.getByRole("link", { name: /Xem bộ mới/ }),
		).toHaveAttribute("href", "/san-pham");
		await expect(
			hero.getByRole("button", { name: "Xem banner 2" }),
		).toHaveCount(0);
		if (width >= 1000)
			await expect(hero.locator(".home-hero-item").first()).toHaveAttribute(
				"aria-label",
				/₫/,
			);
	}
	expect((await save(revision, [])).status()).toBe(200);
	await page.goto("/");
	await expect(
		page
			.getByRole("region", { name: "Nổi bật tại ELIMAZ" })
			.getByRole("button", { name: "Xem banner 2" }),
	).toBeVisible();
});

// Owner 28/10: "banner phải chạy carousel" — it moves on by itself and holds while the shopper points at it.
test("home banner moves on by itself and holds while pointed at", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.mouse.move(5, 890);
	await page.goto("/");
	const hero = page.getByRole("region", { name: "Nổi bật tại ELIMAZ" });
	await expect(
		hero.getByRole("button", { name: "Xem banner 2" }),
	).toHaveAttribute("aria-current", "true", { timeout: 9000 });
	const box = await hero.boundingBox();
	await page.mouse.move((box?.x ?? 0) + 200, (box?.y ?? 0) + 100);
	const held = await hero
		.locator(".home-hero-dots [aria-current='true']")
		.getAttribute("aria-label");
	await page.waitForTimeout(6500);
	await expect(
		hero.locator(".home-hero-dots [aria-current='true']"),
	).toHaveAttribute("aria-label", held ?? "");
});
