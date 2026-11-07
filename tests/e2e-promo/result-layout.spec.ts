import { expect, type Page, test } from "@playwright/test";

// Owner 07/11/2026: on the result page "Gửi mã qua" broke into one word per line (iPhone) and "Đặt hàng có dễ
// không? Góp ý cho ELIMAZ" sat flush with the screen edge, while every functional test passed. This spec checks how
// the page looks: blocks share one left edge, headings stay on one line, nothing runs off the screen. The birthday
// card shows only with the gift on, which this suite can switch on as staff.
const origin = () =>
	new URL(String(test.info().project.use.baseURL ?? "http://127.0.0.1:4177"))
		.origin;

async function placeOrder(page: Page) {
	const login = await page.request.post("/api/admin/login", {
		headers: { Origin: origin() },
		data: { email: "e2e-admin@elimaz.test", password: "e2e-admin-password-1" },
	});
	expect(login.ok()).toBe(true);
	const settings = await page.request.post("/api/admin/birthdays/settings", {
		headers: { Origin: origin() },
		data: {
			enabled: true,
			amount: 50000,
			daysBefore: 30,
			validDays: 40,
			minLeadDays: 0,
			minOrder: 0,
		},
	});
	expect(settings.ok()).toBe(true);
	await page.goto("/");
	await page.evaluate(() =>
		localStorage.setItem(
			"elimaz-cart-v1",
			JSON.stringify({
				version: 1,
				lines: [{ variantId: "test-shirt-pink-m", quantity: 1 }],
			}),
		),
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
