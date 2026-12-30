import { expect, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { openSearch } from "./search";
import { categoryId, onCrm, variantId, variantIds } from "./fixture-ids";
import { crmStaff, restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Release 05/11 (owner review 04–05/11): the new pieces each get their main path and their edge cases here.

test("feedback: the form needs a topic and real text, sends once, and staff read it in the admin", async ({
	page,
}) => {
	await page.goto("/");
	// Reached from the footer's help links. On phones the footer groups are folded, as on the live site: open
	// "Trợ giúp & hỗ trợ" first.
	const help = page
		.getByRole("contentinfo")
		.locator("details", { hasText: "Trợ giúp & hỗ trợ" });
	if (
		(await help.count()) &&
		!(await help.evaluate((d) => (d as HTMLDetailsElement).open))
	)
		await help.locator("summary").click();
	await page
		.getByRole("contentinfo")
		.getByRole("link", { name: "Góp ý cho ELIMAZ" })
		.click();
	await expect(page).toHaveURL(/\/gop-y$/);
	await expect(
		page.getByRole("heading", { name: "Bạn muốn ELIMAZ làm tốt hơn điều gì?" }),
	).toBeVisible();
	// Topic and mood are toggle buttons; the mood is optional and can be cleared again.
	await page.getByRole("button", { name: "Giao hàng", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Giao hàng", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("button", { name: "Chưa tốt", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Chưa tốt", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	// Too short: the browser stops it, nothing is sent.
	let sent = 0;
	page.on("request", (r) => {
		if (r.url().includes("/api/engagement/feedback")) sent++;
	});
	const body = page.getByLabel("Nội dung góp ý");
	await body.fill("ngắn");
	await page
		.getByRole("checkbox", { name: /Tôi đồng ý để ELIMAZ dùng thông tin này/ })
		.check();
	await page.getByRole("button", { name: "Gửi góp ý" }).click();
	expect(sent).toBe(0);
	// Only spaces is not a comment either (checked by the form itself, so Safari stops it too).
	await body.fill("              ");
	await page.getByRole("button", { name: "Gửi góp ý" }).click();
	expect(sent).toBe(0);
	await body.fill(
		"[Test] Đơn giao chậm hơn dự kiến 2 ngày, mong shop báo trước.",
	);
	await page.getByLabel(/SĐT hoặc email/).fill("0900000000");
	await page.getByRole("button", { name: "Gửi góp ý" }).click();
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã góp ý" }),
	).toBeVisible();
	expect(sent).toBe(1);

	// Staff side: listed as new, then marked answered with a note.
	if (onCrm) {
		// On the CRM source the feedback goes to the CRM (src/server/crm/feedback.ts, through the website's own queue)
		// and staff read and answer it in the console (website admin: 410 moved_to_crm).
		type Feedback = {
			id: string;
			body: string;
			version: number;
			topic: string;
			mood?: number;
			contact?: string;
			state: string;
			note?: string;
		};
		let mine: Feedback | undefined;
		await expect
			.poll(
				async () => {
					const list = await crmStaff<{ items: Feedback[] }>(
						"GET",
						"/api/v1/feedback?state=new",
					);
					mine = list.items.find((f) =>
						f.body.startsWith("[Test] Đơn giao chậm"),
					);
					return !!mine;
				},
				{ timeout: 60_000 },
			)
			.toBe(true);
		expect(mine).toMatchObject({
			topic: "delivery",
			mood: 2,
			contact: "0900000000",
		});
		expect(
			await crmStaff<Feedback>("PATCH", `/api/v1/feedback/${mine!.id}`, {
				version: mine!.version,
				state: "answered",
				note: "Đã gọi lại khách",
			}),
		).toMatchObject({ state: "answered", note: "Đã gọi lại khách" });
		// An unknown id is refused.
		await expect(
			crmStaff("PATCH", `/api/v1/feedback/${crypto.randomUUID()}`, {
				version: 1,
				state: "seen",
			}),
		).rejects.toThrow(/→ 404/);
		return;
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
	const list = (
		await (await page.request.get("/api/admin/feedback?state=new")).json()
	).data;
	const mine = list.items.find((f: { body: string }) =>
		f.body.startsWith("[Test] Đơn giao chậm"),
	);
	expect(mine).toMatchObject({
		topic: "delivery",
		mood: 2,
		contact: "0900000000",
	});
	const updated = await post("/api/admin/feedback/update", {
		id: mine.id,
		state: "answered",
		note: "Đã gọi lại khách",
	});
	expect(updated.status()).toBe(200);
	expect((await updated.json()).data).toMatchObject({
		state: "answered",
		note: "Đã gọi lại khách",
	});
	// Wrong input and an unknown id are refused; nobody outside the admin can read the list.
	expect(
		(await page.request.get("/api/admin/feedback?state=deleted")).status(),
	).toBe(400);
	expect(
		(
			await post("/api/admin/feedback/update", {
				id: crypto.randomUUID(),
				state: "seen",
			})
		).status(),
	).toBe(404);
	await page.context().clearCookies();
	expect((await page.request.get("/api/admin/feedback")).status()).toBe(401);
});

test("feedback API refuses other sites, missing consent and too much in an hour", async ({
	page,
}) => {
	// Its own client address (a documentation range, never a shopper), so the hourly limit counted here does not
	// touch the form test or the next browser's run.
	// A random IPv6 /64 in the documentation range: never shared with another browser's run on the same server
	// (one of 250 IPv4 addresses could collide; the limit is counted per /64).
	const hex = () => Math.floor(Math.random() * 0xffff).toString(16);
	const client = `2001:db8:${hex()}:${hex()}::1`;
	const send = (data: unknown, origin = appOrigin()) =>
		page.request.post("/api/engagement/feedback", {
			data,
			headers: { Origin: origin, "x-forwarded-for": client },
		});
	const ok = {
		topic: "website",
		body: "[Test] Nút đổi size trong giỏ hơi khó thấy trên điện thoại.",
		consent: true,
	};
	expect((await send(ok, "https://evil.example")).status()).toBe(403);
	expect((await send({ ...ok, consent: false })).status()).toBe(400);
	expect((await send({ ...ok, topic: "spam" })).status()).toBe(400);
	// A bot that fills the hidden field is told "ok" but nothing is kept.
	expect((await send({ ...ok, website: "http://spam.example" })).status()).toBe(
		201,
	);
	const codes: number[] = [];
	for (let i = 0; i < 6; i++) codes.push((await send(ok)).status());
	// Five an hour per client, then refused.
	expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
});

test("header search: one box on laptops — type in the header, see results, Esc closes", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1512, height: 767 });
	await page.goto("/");
	const box = page.locator(".hdr .srch-btn");
	const at = await box.boundingBox();
	await box.click();
	const field = page.getByRole("searchbox", { name: "Tìm sản phẩm" });
	await expect(field).toBeFocused();
	// The field sits exactly on the header box (no second box inside the panel).
	const f = await page.locator(".search-layer .srch-bar").boundingBox();
	expect(Math.round(f!.x)).toBe(Math.round(at!.x));
	expect(Math.round(f!.y)).toBe(Math.round(at!.y));
	await field.fill("chân váy");
	await expect(page.locator(".search-layer")).toContainText(
		"Chân váy chữ A xòe",
	);
	await page.keyboard.press("Escape");
	await expect(page.locator(".search-layer")).toHaveCount(0);
	// Enter opens the result page.
	await box.click();
	await page.getByRole("searchbox", { name: "Tìm sản phẩm" }).fill("sơ mi");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/tim-kiem\?q=s%C6%A1%20mi/);
});

test("laptop filter column: type picker opens on tap, searches, applies and keeps the list in view", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1512, height: 900 });
	await page.goto("/san-pham");
	const side = page.getByRole("complementary", { name: "Bộ lọc sản phẩm" });
	const picker = side.getByRole("button", { name: /Tất cả loại sản phẩm/ });
	await expect(picker).toHaveAttribute("aria-expanded", "false");
	await picker.click();
	await side.getByRole("searchbox", { name: "Tìm loại sản phẩm" }).fill("chân");
	// The radio itself is drawn by its label: shoppers tap the name.
	await side
		.getByRole("radiogroup", { name: "Loại sản phẩm" })
		.getByText("Chân váy nữ", { exact: true })
		.click();
	await expect(page).toHaveURL(
		new RegExp(`categoryId=${categoryId("test-skirts")}`),
	);
	await expect(
		side.getByRole("button", { name: /Chân váy nữ/ }),
	).toHaveAttribute("aria-expanded", "false");
	// Scrolled deep, a size tick keeps the shopper at the list instead of jumping to the page top.
	await page.goto("/san-pham");
	await page.evaluate(() => scrollTo(0, 1200));
	await side.getByRole("checkbox", { name: /^S\b/ }).check();
	await expect(page).toHaveURL(/variantSize=S/);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});

test("product cards offer only colours that are in stock and have a photo", async ({
	page,
}) => {
	await page.goto("/san-pham");
	const cards = page.locator(".product-card:has(.sw-float)");
	const n = await cards.count();
	for (let i = 0; i < n; i++) {
		const picks = cards.nth(i).locator(".swb");
		// A picker is shown only when there is a choice.
		expect(await picks.count()).toBeGreaterThan(1);
		// Every pick shows a photo crop, never a placeholder.
		await expect(cards.nth(i).locator(".cthumb.is-dot")).toHaveCount(0);
	}
});

// Owner 05/11 (answers 2 and 3): feedback is offered where shoppers have something to say — after ordering and when a
// search finds nothing — and checkout lines repeat the cart's "Chỉ còn N" only when 3 or fewer are left.
for (const width of [390, 1366])
	test(`checkout shows "Chỉ còn N" only for low stock, and the result page links to feedback at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/");
		await page.evaluate(
			(v: Record<string, string>) =>
				localStorage.setItem(
					"elimaz-cart-v1",
					JSON.stringify({
						version: 1,
						lines: [
							{ variantId: v["test-skirt-navy-xl"], quantity: 1 },
							{ variantId: v["test-skirt-black-m"], quantity: 1 },
						],
					}),
				),
			variantIds("test-skirt-navy-xl", "test-skirt-black-m"),
		);
		await page.goto("/dat-hang");
		const lines = page.locator(".checkout-summary article.oi");
		await expect(lines).toHaveCount(2);
		// Size XL Xanh than has 3 left: tagged. Size M Đen has 5: no number shown.
		const low = lines.filter({ hasText: "Xanh than · Size XL" });
		await expect(low.locator(".oi-low")).toHaveText("Chỉ còn 3");
		await expect(
			lines.filter({ hasText: "Đen · Size M" }).locator(".oi-low"),
		).toHaveCount(0);
		await expect(page.locator(".checkout-summary")).not.toContainText(
			"Chỉ còn 5",
		);
		// The tag stays inside its line.
		const tag = (await low.locator(".oi-low").boundingBox())!;
		const row = (await low.boundingBox())!;
		expect(tag.x + tag.width).toBeLessThanOrEqual(row.x + row.width);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);

		await page
			.getByLabel("Họ và tên", { exact: true })
			.fill("[Test] Khách góp ý");
		await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000000");
		await page
			.getByLabel("Số nhà, tên đường", { exact: true })
			.fill("Địa chỉ thử nghiệm");
		await page
			.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
			.click();
		await page
			.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
			.click();
		await page
			.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
			.click();
		await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		await expect(page).toHaveURL(/ket-qua-dat-hang/);
		const shown = page.locator(".okhead p b").first();
		// On the CRM the page first shows the website's reference, then the DH code staff search by in the CRM.
		if (onCrm) await expect(shown).toHaveText(/^DH\d+$/);
		const ref = await shown.innerText();
		await expect(page.getByText("Đặt hàng có dễ không?")).toBeVisible();
		await page.locator(".res-fbk a").click();
		await expect(page).toHaveURL(/\/gop-y\?chu-de=website&don=/);
		// The form opens on "Trang web" with this order's code filled in.
		await expect(
			page.getByRole("button", { name: "Trang web", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(page.getByLabel(/Mã đơn hàng/)).toHaveValue(ref);
	});

test("a search with no result offers feedback on the product topic; odd links fall back safely", async ({
	page,
}) => {
	await page.goto("/tim-kiem?q=zzzkhongcomau");
	await expect(
		page.getByRole("heading", { name: "Chưa tìm thấy sản phẩm" }),
	).toBeVisible();
	await page.getByRole("link", { name: "Góp ý để ELIMAZ nhập về" }).click();
	await expect(page).toHaveURL(/\/gop-y\?chu-de=product$/);
	await expect(
		page.getByRole("button", { name: "Sản phẩm", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	// The plain catalogue's empty filter result keeps its own help, without the search line.
	await page.goto("/san-pham?variantSize=S&color=" + encodeURIComponent("Tím"));
	await expect(page.locator(".filter-empty")).toBeVisible();
	await expect(page.locator(".state-fbk")).toHaveCount(0);
	// An unknown topic or a code with odd characters is ignored, not shown.
	await page.goto("/gop-y?chu-de=spam&don=%3Cscript%3E");
	await expect(
		page.getByRole("button", { name: "Sản phẩm", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(page.getByLabel(/Mã đơn hàng/)).toHaveValue("");
});

// Owner 05/11 ("lỗi này"): while scrolling a list on a phone or tablet, the Size / Màu sắc / Bộ lọc bar sits right
// under the header with its own background — no gap where products show through.
for (const width of [320, 390, 430, 700, 820])
	test(`scrolled list keeps the filter bar right under the header at ${width}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		for (const url of ["/san-pham", "/tim-kiem?q=v%C3%A1y"]) {
			await page.goto(url);
			await expect(page.locator("main .product-card").first()).toBeVisible();
			const room = await page.evaluate(
				() => document.documentElement.scrollHeight - innerHeight,
			);
			await page.evaluate((y) => scrollTo(0, y), Math.min(600, room - 50));
			await expect
				.poll(() =>
					page.evaluate(() => {
						const header = document
							.querySelector(".site-header")!
							.getBoundingClientRect();
						const bar = document.querySelector(".fbar2")!;
						const r = bar.getBoundingClientRect();
						return {
							gap: Math.round(r.top - header.bottom),
							opaque:
								getComputedStyle(bar).backgroundColor !== "rgba(0, 0, 0, 0)",
						};
					}),
				)
				.toEqual({ gap: 0, opaque: true });
		}
	});

// Owner 05/11 ("ô search tìm không ra sản phẩm có hiển thị góp ý đâu?"): the header search panel itself offers it too.
test("the search panel with nothing found offers feedback on the product topic", async ({
	page,
}) => {
	await page.goto("/");
	await openSearch(page);
	await page
		.getByRole("searchbox", { name: "Tìm sản phẩm" })
		.fill("zzzkhongcomau");
	const link = page
		.locator(".search-layer")
		.getByRole("link", { name: "Góp ý để ELIMAZ nhập về" });
	await expect(link).toBeVisible();
	await link.click();
	await expect(page).toHaveURL(/\/gop-y\?chu-de=product$/);
	await expect(
		page.getByRole("button", { name: "Sản phẩm", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
});

// Found by the 05/11 Android run: an empty search pushed phones sideways (the feedback line sat beside the button,
// the search header grew with a long word). Every phone width stays inside the screen.
for (const width of [320, 360, 390, 412])
	test(`empty and long searches stay inside a ${width}px phone`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		for (const q of ["zzzkhongcomau", "a".repeat(60)]) {
			await page.goto("/tim-kiem?q=" + q);
			await expect(
				page.getByRole("heading", { name: "Chưa tìm thấy sản phẩm" }),
			).toBeVisible();
			const link = page.getByRole("link", { name: "Góp ý để ELIMAZ nhập về" });
			await expect(link).toBeInViewport();
			const box = (await link.boundingBox())!;
			expect(box.x + box.width).toBeLessThanOrEqual(width);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
		}
	});
