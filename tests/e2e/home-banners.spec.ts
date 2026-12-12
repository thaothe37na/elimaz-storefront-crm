import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { crmBannersAdmin, crmUploadImage } from "./crm-staff";
import { categoryId, onCrm } from "./fixture-ids";

/**
 * On the CRM source the home page shows the banners from the website's copy, which follows the CRM with a delay (cache +
 * refresh, about 1–2.5 minutes): reload the home page until the probe says it shows what the CRM has now.
 */
async function homeUntil(page: Page, probe: () => Promise<boolean>) {
	if (!onCrm) return;
	test.setTimeout(test.info().timeout + 150_000);
	await expect
		.poll(
			async () => {
				await page.goto("/");
				return await probe();
			},
			{ timeout: 150_000, intervals: [3_000] },
		)
		.toBe(true);
}
const heroOf = (page: Page) =>
	page.getByRole("region", { name: "Nổi bật tại ELIMAZ" });
const builtInShown = (page: Page) => () =>
	heroOf(page).getByRole("button", { name: "Xem banner 2" }).isVisible();

// Owner 28/10: banners chosen in the admin replace the built-in category banners; an empty list brings them back.
test("home banner follows the admin list, and falls back to the built-in banners", async ({
	page,
}) => {
	const post = (url: string, data: unknown) =>
		page.request.post(url, {
			data,
			headers: { Origin: appOrigin() },
		});
	// On the CRM source banners are the CRM's (website admin: 410 moved_to_crm): staff save them in the console, and
	// the website shows them once its copy is refreshed (crmBannersAdmin waits for that).
	const crm = onCrm ? await crmBannersAdmin() : null;
	if (!crm)
		expect(
			(
				await post("/api/admin/login", {
					email: "e2e-admin@elimaz.test",
					password: "e2e-admin-password-1",
				})
			).status(),
		).toBe(200);
	const current = crm
		? crm.data
		: (await (await page.request.get("/api/admin/banners")).json()).data;
	const save = async (revision: number, banners: unknown[]) => {
		if (crm) return crm.save(revision, banners);
		const r = await post("/api/admin/banners/save", { revision, banners });
		return {
			status: r.status(),
			revision: r.ok() ? (await r.json()).data.revision : revision,
		};
	};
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
	expect(saved.status).toBe(200);
	const revision = saved.revision;
	// A stale revision is refused, not silently overwritten.
	expect((await save(current.revision, [])).status).toBe(409);
	await homeUntil(page, () =>
		heroOf(page)
			.getByRole("heading", { name: "Công sở, thanh lịch mỗi ngày" })
			.isVisible(),
	);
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
	expect((await save(revision, [])).status).toBe(200);
	await homeUntil(page, builtInShown(page));
	await page.goto("/");
	await expect(
		page
			.getByRole("region", { name: "Nổi bật tại ELIMAZ" })
			.getByRole("button", { name: "Xem banner 2" }),
	).toBeVisible();
});

// Owner 28/10: "banner phải chạy carousel… chạy nhanh hơn" — it moves on by itself even under a resting mouse, and
// holds while a keyboard user is inside it.
test("home banner moves on by itself, and holds for keyboard users", async ({
	page,
	browserName,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await homeUntil(page, builtInShown(page));
	await page.goto("/");
	const hero = page.getByRole("region", { name: "Nổi bật tại ELIMAZ" });
	const box = await hero.boundingBox();
	await page.mouse.move((box?.x ?? 0) + 200, (box?.y ?? 0) + 100);
	await expect(
		hero.getByRole("button", { name: "Xem banner 2" }),
	).toHaveAttribute("aria-current", "true", { timeout: 6000 });
	// A keyboard user tabs between the slide dots: focus inside the banner holds it. Safari's Tab skips buttons by
	// default, so this half runs in Chromium only.
	if (browserName === "webkit") return;
	await hero.getByRole("button", { name: "Xem banner 1" }).focus();
	await page.keyboard.press("Tab");
	await expect(
		hero.getByRole("button", { name: "Xem banner 2" }),
	).toBeFocused();
	const held = await hero
		.locator(".home-hero-dots [aria-current='true']")
		.getAttribute("aria-label");
	await page.waitForTimeout(4500);
	await expect(
		hero.locator(".home-hero-dots [aria-current='true']"),
	).toHaveAttribute("aria-label", held ?? "");
});

// Owner 29/10: a designer's finished banner is uploaded in the admin and shown as is, in the same frame as the others.
test("an uploaded designer banner shows whole on phones and laptops and links to its target", async ({
	page,
}) => {
	const sharp = (await import("sharp")).default;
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
	// On the CRM source banners and their pictures are the CRM's (website admin: 410 moved_to_crm): staff upload the
	// pictures and save the list in the console; the browser loads the pictures from the CRM's file host.
	const crm = onCrm ? await crmBannersAdmin() : null;
	const png = async (width: number, height: number) =>
		sharp({ create: { width, height, channels: 3, background: "#111111" } })
			.png()
			.toBuffer();
	const upload = async (width: number, height: number) => {
		if (crm) {
			const f = await crmUploadImage(await png(width, height), "web_banner");
			expect(f.status).toBe("ready");
			return { id: f.fileId, width };
		}
		const r = await page.request.post("/api/admin/banners/upload", {
			data: await png(width, height),
			headers: { Origin: appOrigin(), "content-type": "image/png" },
		});
		expect(r.status()).toBe(200);
		return (await r.json()).data as { id: string; width: number };
	};
	// Not a picture: refused (website admin 400; the CRM's imager rejects the file).
	if (crm)
		expect(
			(await crmUploadImage(Buffer.from("<svg/>"), "web_banner")).status,
		).toBe("rejected");
	else
		expect(
			(
				await page.request.post("/api/admin/banners/upload", {
					data: Buffer.from("<svg/>"),
					headers: { Origin: appOrigin(), "content-type": "image/png" },
				})
			).status(),
		).toBe(400);
	const laptop = await upload(2368, 600),
		phone = await upload(1080, 640);
	if (!crm) {
		// The website's own banner files (fixture source; on the CRM the CRM's file host serves them).
		const file = await page.request.get(`/anh-banner/${laptop.id}.webp`);
		expect(file.headers()["content-type"]).toBe("image/webp");
		expect(file.headers()["cache-control"]).toContain("immutable");
	}
	const current = crm
		? crm.data
		: (await (await page.request.get("/api/admin/banners")).json()).data;
	const banners = [
		{
			id: "7b2e3d4c-5f60-4b7c-9d8e-0f1a2b3c4d5e",
			enabled: true,
			kind: "image",
			kicker: "",
			title: "",
			cta: "",
			alt: "Flash sale 11.11, giảm đến 50%",
			image: { desktop: laptop.id, mobile: phone.id },
			link: { kind: "category", id: "test-skirts" },
		},
		{
			id: "6a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
			enabled: true,
			kind: "new",
			kicker: "Bộ mới",
			title: "Công sở, thanh lịch mỗi ngày",
			cta: "Xem bộ mới",
		},
	];
	const saved = crm
		? await crm.save(current.revision, banners)
		: await (async () => {
				const r = await post("/api/admin/banners/save", {
					revision: current.revision,
					banners,
				});
				return { status: r.status() };
			})();
	// Where each picture is served from: the file id on the website's own route, the CRM's public path on the CRM.
	const src = crm
		? {
				laptop: await crm.imagePath(laptop.id),
				phone: await crm.imagePath(phone.id),
			}
		: { laptop: laptop.id, phone: phone.id };
	expect(saved.status).toBe(200);
	for (const [width, height, frame] of [
		[390, 844, 236],
		[1512, 767, 300],
	] as const) {
		await page.setViewportSize({ width, height });
		await page.goto("/");
		const hero = page.getByRole("region", { name: "Nổi bật tại ELIMAZ" });
		const picture = hero.getByRole("img", {
			name: "Flash sale 11.11, giảm đến 50%",
		});
		await expect(picture).toBeVisible();
		await expect
			.poll(() =>
				picture.evaluate((el) => (el as HTMLImageElement).naturalWidth),
			)
			.toBeGreaterThan(0);
		// Phones load the phone picture, laptops the laptop one.
		expect(
			await picture.evaluate((el) => (el as HTMLImageElement).currentSrc),
		).toContain(width < 1000 ? src.phone : src.laptop);
		await expect(hero.locator(".home-hero-picture")).toHaveAttribute(
			"href",
			`/san-pham?categoryId=${categoryId("test-skirts")}`,
		);
		// Same frame as the other slides: the carousel does not change height.
		expect(
			Math.round((await hero.locator(".is-picture").boundingBox())!.height),
		).toBe(frame);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		await page.screenshot({
			path: `docs/release/screenshots/image-banner-${width}.png`,
		});
	}
	if (crm) {
		const latest = await crmBannersAdmin();
		expect((await latest.save(latest.data.revision, [])).status).toBe(200);
		return;
	}
	const latest = (await (await page.request.get("/api/admin/banners")).json())
		.data;
	expect(
		(
			await post("/api/admin/banners/save", {
				revision: latest.revision,
				banners: [],
			})
		).status(),
	).toBe(200);
});
