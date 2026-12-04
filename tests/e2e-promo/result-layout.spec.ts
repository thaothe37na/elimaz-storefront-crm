import { expect, type Page, test } from "@playwright/test";
import { crmStaff, restoreFixtureStockOnCrm } from "../e2e/crm-staff";
import { onCrm, variantId } from "../e2e/fixture-ids";

restoreFixtureStockOnCrm();

// Owner 07/11/2026: on the result page "Gửi mã qua" broke into one word per line (iPhone) and "Đặt hàng có dễ
// không? Góp ý cho ELIMAZ" sat flush with the screen edge, while every functional test passed. This spec checks how
// the page looks: blocks share one left edge, headings stay on one line, nothing runs off the screen. The birthday
// card shows only with the gift on, which this suite can switch on as staff.
const origin = () =>
	new URL(String(test.info().project.use.baseURL ?? "http://127.0.0.1:4177"))
		.origin;

async function placeOrder(
	page: Page,
	lines = [{ variantId: variantId("test-shirt-pink-m"), quantity: 1 }],
) {
	const gift = {
		enabled: true,
		amount: 50000,
		daysBefore: 30,
		validDays: 40,
		minLeadDays: 0,
		minOrder: 0,
	};
	if (onCrm) {
		// On the CRM the birthday gift settings are the CRM's (website admin: 410 moved_to_crm); staff set them there.
		const { version } = await crmStaff<{ version: number }>(
			"GET",
			"/api/v1/birthday-settings",
		);
		await crmStaff("PUT", "/api/v1/birthday-settings", { ...gift, version });
	} else {
		const login = await page.request.post("/api/admin/login", {
			headers: { Origin: origin() },
			data: {
				email: "e2e-admin@elimaz.test",
				password: "e2e-admin-password-1",
			},
		});
		expect(login.ok()).toBe(true);
		const settings = await page.request.post("/api/admin/birthdays/settings", {
			headers: { Origin: origin() },
			data: gift,
		});
		expect(settings.ok()).toBe(true);
	}
	await page.goto("/");
	await page.evaluate(
		(lines) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({ version: 1, lines }),
			),
		lines,
	);
	await page.goto("/dat-hang");
	await page
		.getByLabel("Họ và tên", { exact: true })
		.fill("Nguyễn Thị Hoàng Phương Thảo");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000008");
	await page
		.getByLabel("Email (không bắt buộc)")
		.fill("hoangphuongthao.nguyen@example.com");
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
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toBeVisible();
	await expect(page.locator(".birthday-gift legend")).toHaveText("Gửi mã qua");
}

/** Left edges of the main column's visible blocks, and any heading, legend or label text that wraps. */
async function measure(page: Page) {
	return page.evaluate(() => {
		const col = document.querySelector(".res > div") as HTMLElement;
		// The visible edge: a block with a fill or a frame shows its box; a plain block shows where its text starts.
		const edges = [...col.children]
			.filter((el) => (el as HTMLElement).offsetHeight > 0)
			.map((el) => {
				const cs = getComputedStyle(el);
				const framed =
					cs.backgroundColor !== "rgba(0, 0, 0, 0)" ||
					parseFloat(cs.borderLeftWidth) > 0;
				const box = el.getBoundingClientRect();
				return {
					el: el.className || el.tagName,
					left: Math.round(
						box.left + (framed ? 0 : parseFloat(cs.paddingLeft)),
					),
				};
			});
		const wrapped = [
			...col.querySelectorAll(
				"h1, h2, legend, .fld2 > span:first-child, .btn, .res-fbk",
			),
		]
			.filter((el) => {
				const box = el as HTMLElement;
				if (!box.offsetHeight) return false;
				// Lines of text, counted from where the text boxes start (padding and line height do not matter).
				const range = document.createRange();
				range.selectNodeContents(box);
				const lines = new Set(
					[...range.getClientRects()]
						.filter((r) => r.width > 0)
						.map((r) => Math.round(r.top)),
				).size;
				const words = (box.textContent ?? "").trim().split(/\s+/).length;
				// Labels and buttons stay on one line; a heading or the feedback line may wrap, never one word a line.
				return box.matches("h1, h2, .res-fbk")
					? words > 1 && lines >= words
					: lines > 1;
			})
			.map((el) => (el.textContent ?? "").trim());
		return {
			edges,
			wrapped,
			overflow: document.documentElement.scrollWidth - window.innerWidth,
		};
	});
}

test("result page with the birthday card: one left edge, labels on one line, at 360, 390 and 1512", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 900 });
	await placeOrder(page);
	for (const width of [360, 390, 1512]) {
		await page.setViewportSize({ width, height: 900 });
		// Both states of the card: as it opens, and after "Nhận quà sinh nhật" without a date (the error line).
		for (const state of ["open", "error"]) {
			if (state === "error")
				await page
					.locator(".birthday-gift")
					.getByRole("button", { name: "Nhận quà sinh nhật" })
					.click();
			const m = await measure(page);
			const label = `${width}px ${state}`;
			expect(
				m.overflow,
				`${label}: page wider than the screen`,
			).toBeLessThanOrEqual(0);
			expect(m.wrapped, `${label}: text broken over lines`).toEqual([]);
			const lefts = [...new Set(m.edges.map((e) => e.left))];
			expect(
				lefts,
				`${label}: blocks out of line ${JSON.stringify(m.edges)}`,
			).toHaveLength(1);
			// Phones keep the 16px margin of the lab; nothing touches the screen edge.
			if (width < 760) expect(lefts[0]).toBe(16);
		}
		await page.reload();
		await expect(page.locator(".birthday-gift legend")).toBeVisible();
		// The sticky header, skip link and Zalo chat float over the column in an element shot; take them out.
		await page.addStyleTag({
			content:
				"header, .skip-link, iframe, [class*='zalo'] { display: none !important; }",
		});
		await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
		// The result column only: a full-page shot repeats the sticky header and the skip link over the footer.
		await expect(page.locator(".order-result")).toHaveScreenshot(
			`result-birthday-${width}.png`,
			{
				animations: "disabled",
				// The order code is new each run.
				mask: [page.locator(".okhead b"), page.locator(".res-sum h2")],
				maxDiffPixelRatio: 0.01,
			},
		);
	}
});

// Owner 08/11/2026 (screenshot): "Sơ mi dài tay nhún vai · Trắng · Size M × / 1" wrapped anyhow and the price broke
// as "349.000 / ₫". The lines now follow the checkout's rows (chốt): photo with the quantity, name on at most two
// lines, colour · size, the price on one line. Checked with a very long live-style name and two items.
const LONG_NAME =
	"Set bộ vest nữ công sở xanh navy tay ngắn cổ vest chiết eo phối quần suông ống rộng";
test("result page items: photo and quantity, long name on two lines at most, price on one line, 320 to 1512", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 900 });
	await placeOrder(page, [
		{ variantId: variantId("test-shirt-pink-m"), quantity: 1 },
		{ variantId: variantId("test-skirt-navy-xl"), quantity: 2 },
	]);
	// The catalogue answers with the first product's name made as long as the longest live names.
	await page.route(/\/commerce\/v1\/cart-products/, async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		const items = (body.data?.items ?? body.items ?? []) as {
			name: string;
			variants: { id: string }[];
		}[];
		for (const item of items)
			if (item.variants.some((v) => v.id === variantId("test-shirt-pink-m")))
				item.name = LONG_NAME;
		await route.fulfill({ response, json: body });
	});
	await page.reload();
	// The Zalo chat floats over the box in an element shot; take it out.
	await page.addStyleTag({
		content: "iframe, .contact-actions, [class*='zalo'] { display: none !important; }",
	});
	await page.getByText("Sản phẩm và chi tiết tiền", { exact: true }).click();
	const rows = page.locator(".result-detail .res-items .oi");
	await expect(rows).toHaveCount(2);
	await expect(rows.first().locator("b")).toHaveText(LONG_NAME);
	await expect(rows.nth(1).locator(".th i")).toHaveText("2");
	for (const width of [320, 360, 390, 430, 768, 1512]) {
		await page.setViewportSize({ width, height: 900 });
		const m = await page.evaluate(() => {
			const lines = (el: Element) => {
				const range = document.createRange();
				range.selectNodeContents(el);
				return new Set(
					[...range.getClientRects()]
						.filter((r) => r.width > 0)
						.map((r) => Math.round(r.top)),
				).size;
			};
			const box = document
				.querySelector(".result-detail")!
				.getBoundingClientRect();
			return {
				rows: [
					...document.querySelectorAll(".result-detail .res-items .oi"),
				].map((row) => {
					const r = row.getBoundingClientRect();
					const name = row.querySelector("b")!;
					return {
						priceLines: lines(row.querySelector(".money")!),
						nameHeight: name.getBoundingClientRect().height,
						lineHeight: parseFloat(getComputedStyle(name).lineHeight),
						inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5,
					};
				}),
				overflow: document.documentElement.scrollWidth - window.innerWidth,
			};
		});
		expect(
			m.overflow,
			`${width}px: page wider than the screen`,
		).toBeLessThanOrEqual(0);
		for (const [i, row] of m.rows.entries()) {
			expect(row.priceLines, `${width}px row ${i}: price broken`).toBe(1);
			expect(
				row.nameHeight,
				`${width}px row ${i}: name over two lines`,
			).toBeLessThanOrEqual(row.lineHeight * 2 + 1);
			expect(row.inside, `${width}px row ${i}: outside the box`).toBe(true);
		}
		// Photos fully loaded before the shot (a half-loaded photo failed one run).
		await expect
			.poll(() =>
				page.evaluate(() =>
					[...document.querySelectorAll(".res-items img")].every(
						(img) =>
							(img as HTMLImageElement).complete &&
							(img as HTMLImageElement).naturalWidth > 0,
					),
				),
			)
			.toBe(true);
		if ([360, 390, 1512].includes(width))
			await expect(
				page.locator("details", { hasText: "Sản phẩm và chi tiết tiền" }),
			).toHaveScreenshot(`result-items-${width}.png`, {
				animations: "disabled",
				maxDiffPixelRatio: 0.01,
			});
	}
});
