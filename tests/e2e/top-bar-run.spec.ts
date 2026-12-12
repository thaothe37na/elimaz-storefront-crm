import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { crmLooksAdmin } from "./crm-staff";
import { onCrm } from "./fixture-ids";

// Owner 05/11: the promises run in a loop across the top on the taupe band (white text), stop on hover, stand still
// for "reduce motion", and screen readers read them once. "Tra cứu đơn hàng" stays put on laptops.
for (const width of [1512, 1024, 390]) {
	test(`running top bar at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/");
		const bar = page.getByRole("region", { name: "Thông tin mua sắm" });
		// Read once, as a list, by screen readers; the moving copies are hidden from them.
		await expect(bar.getByRole("listitem")).toHaveText([
			/^Miễn phí giao từ [\d.]+\s₫$/,
			"Đổi size 7 ngày",
			"Kiểm hàng khi nhận",
		]);
		await expect(bar.locator(".ann-track")).toHaveAttribute(
			"aria-hidden",
			"true",
		);
		const look = await bar.evaluate((el) => {
			const cs = getComputedStyle(el);
			const track = el.querySelector(".ann-track") as HTMLElement;
			return {
				bg: cs.backgroundColor,
				color: cs.color,
				anim: getComputedStyle(track).animationName,
				copies: track.querySelectorAll(".ann-copy").length,
				height: Math.round(el.getBoundingClientRect().height),
			};
		});
		expect(look).toEqual({
			bg: "rgb(88, 80, 77)",
			color: "rgb(255, 255, 255)",
			anim: "ann-run",
			copies: 2,
			height: 34,
		});
		// It moves.
		const x = () =>
			bar
				.locator(".ann-track")
				.evaluate((t) => new DOMMatrix(getComputedStyle(t).transform).m41);
		const x0 = await x();
		await page.waitForTimeout(600);
		expect(await x()).not.toBe(x0);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		const lookup = page.locator(".topwrap .top-link");
		if (width >= 1000) {
			await expect(lookup).toBeVisible();
			await expect(lookup).toHaveCSS("color", "rgb(255, 255, 255)");
			const box = await lookup.boundingBox();
			expect(Math.round(box!.x + box!.width)).toBe(width);
		} else await expect(lookup).toBeHidden();
	});
}

test("running top bar stands still for reduce motion", async ({ page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto("/");
	await expect(page.locator(".ann-run .ann-track")).toHaveCSS(
		"animation-name",
		"none",
	);
});

// Owner 05/11 phone screenshot: "Thêm cả bộ vào giỏ" overflowed its half-width button. With a saved two-piece look,
// the buttons never overflow at any width, the set's button says "Thêm cả bộ" when the row is narrow (its accessible
// name stays whole), and the Zalo link gets its own line on phones.
test("looks buttons and trust line fit from 320px to 1512px", async ({
	page,
}) => {
	type P = {
		id: string;
		categoryId: string;
		inStock: boolean;
		colors: { name: string; photos: { url: string }[] }[];
	};
	const post = (url: string, data: unknown) =>
		page.request.post(url, { data, headers: { Origin: appOrigin() } });
	// On the CRM source looks are the CRM's (website admin: 410 moved_to_crm): staff save them in the console, and the
	// website shows them once its copy is refreshed (crmLooksAdmin waits for that).
	const crm = onCrm ? await crmLooksAdmin() : null;
	if (!crm)
		expect(
			(
				await post("/api/admin/login", {
					email: "e2e-admin@elimaz.test",
					password: "e2e-admin-password-1",
				})
			).status(),
		).toBe(200);
	const data = crm
		? (crm.data as { revision: number; products: P[] })
		: ((await (await page.request.get("/api/admin/looks")).json()).data as {
				revision: number;
				products: P[];
			});
	const save = async (revision: number, looks: unknown[]) => {
		if (crm) return crm.save(revision, looks);
		const res = await post("/api/admin/looks/save", { revision, looks });
		return {
			status: res.status(),
			revision: res.ok()
				? ((await res.json()).data.revision as number)
				: revision,
		};
	};
	const usable = data.products.filter(
		(p) => p.inStock && p.colors.some((c) => c.photos.length),
	);
	const top = usable[0];
	const bottom =
		usable.find((p) => p.categoryId !== top.categoryId) ?? usable[1];
	const color = (p: P) =>
		p.colors.find((c) => c.photos.length) as P["colors"][number];
	const saved = await save(data.revision, [
		{
			id: "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
			enabled: true,
			name: "Đi làm",
			// No title: the panel names the set from its pieces, which is long (owner 05/11: two lines at most).
			title: "",
			items: [
				{ productId: top.id, color: color(top).name, x: 50, y: 32 },
				{ productId: bottom.id, color: color(bottom).name, x: 48, y: 66 },
			],
			photo: color(bottom).photos[0].url,
			categoryIds: [],
			modelHeight: 162,
			modelSize: "S",
		},
	]);
	expect(saved.status).toBe(200);
	const { revision } = saved;
	try {
		if (onCrm) {
			// The home page shows the looks from the website's copy, which follows the CRM in about 1–2.5 minutes:
			// reload until the look is there before the width checks.
			test.setTimeout(test.info().timeout + 150_000);
			await expect
				.poll(
					async () => {
						await page.goto("/");
						return (await page.locator(".looks-cta").count()) > 0;
					},
					{ timeout: 150_000, intervals: [3_000] },
				)
				.toBe(true);
		}
		for (const width of [320, 360, 390, 430, 820, 1024, 1512]) {
			await page.setViewportSize({ width, height: 900 });
			await page.goto("/");
			const cta = page.locator(".looks-cta").first();
			await cta.scrollIntoViewIfNeeded();
			const add = cta.getByRole("button", { name: "Thêm cả bộ vào giỏ" });
			await expect(add).toBeVisible();
			const sizes = await cta.evaluate((row) =>
				[...row.children].map((b) => [
					(b as HTMLElement).scrollWidth,
					(b as HTMLElement).clientWidth,
				]),
			);
			const fit = sizes.every(([s, c]) => s <= c + 1);
			expect(fit, `buttons fit at ${width}px: ${JSON.stringify(sizes)}`).toBe(
				true,
			);
			const rowWidth = (await cta.boundingBox())!.width;
			// What the shopper sees (the hidden " vào giỏ" is left out of innerText).
			expect((await add.innerText()).trim()).toBe(
				rowWidth > 400 ? "Thêm cả bộ vào giỏ" : "Thêm cả bộ",
			);
			const title = page.locator(".la-panel .la-title").first();
			const lines = await title.evaluate(
				(h) =>
					h.getBoundingClientRect().height /
					Number.parseFloat(getComputedStyle(h).lineHeight),
			);
			expect(
				Math.round(lines),
				`title lines at ${width}px`,
			).toBeLessThanOrEqual(2);
			// The whole name is still there (hover, screen readers); only the drawing stops at two lines.
			const name = (await title.getAttribute("title")) ?? "";
			expect(name.length).toBeGreaterThan(40);
			expect(await title.textContent()).toBe(name);
			const trust = page.locator(".looks-cta ~ .trustline").first();
			const zalo = trust.getByRole("link", { name: "Hỏi size qua Zalo" });
			await expect(zalo).toBeVisible();
			if (width < 760) {
				await expect(trust.locator(".trust-sep-zalo")).toBeHidden();
				const z = (await zalo.boundingBox())!;
				const t = (await trust.boundingBox())!;
				expect(Math.abs(z.x + z.width / 2 - (t.x + t.width / 2))).toBeLessThan(
					2,
				);
			}
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
		}
	} finally {
		// Other specs expect the home without looks: empty the list again.
		await save(revision, []);
	}
});
