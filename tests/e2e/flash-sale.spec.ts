import { expect, type Page, type Route, test } from "@playwright/test";
import { crmVariantId } from "../../scripts/fixture-uuid";
import { productPath } from "./fixture-ids";

// Task 217 (M5-34): the flash sale on the storefront, every state of the approved mockup (Task 216 direction A,
// docs/design/lab/mockups/flash-sale-216) at 390, 1512 and 360. WRITTEN AHEAD, NOT RUN (owner 24/11: no Playwright
// while tasks run; first run when M5 closes, Task 218/221).
//
// The CRM's flash answers are drawn by the test: the browser's /commerce/v1/flash/* calls are answered here (state,
// buy, hold, shipping, complete), so each state shows on demand; products, photos, addresses and the rest come from
// the website as seeded for the CRM suite. Runs only in the CRM suite with the flash flag:
//   E2E_FLASH=1 CRM_SERVICE_KEY=ek_… npx playwright test -c playwright.crm.config.ts tests/e2e/flash-sale.spec.ts
// (playwright.crm.config.ts turns FLASH_SALE_ENABLED on for the website when E2E_FLASH=1).
test.skip(
	process.env.E2E_COMMERCE_SOURCE !== "crm" || process.env.E2E_FLASH !== "1",
	"only against a CRM with E2E_FLASH=1 (playwright.crm.config.ts)",
);

const LONG =
	"Set Bộ Nữ Công Sở Áo Tay Ngắn Cổ Sơ Mi Phối Trắng Kết Hợp Chân Váy Xếp Ly Dài Màu Ghi Cao Cấp";
const SKIRT = productPath("chan-vay-chu-a-xoe");
const VARIANTS = [
	"test-skirt-navy-xl",
	"test-shirt-pink-m",
	"test-pants-brown-m",
	"test-skirt-black-m",
	"test-shirt-orange-l",
	"test-skirt-navy-l",
].map(crmVariantId);
const uuid = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SALE_ID = uuid(900);
const REF = "WF-0123456789ABCDEF0123";

type Item = {
	id: string;
	variantId: string;
	productId: string;
	salePrice: number;
	regularPrice: number;
	quantity: number;
	remaining: number;
	soldOut: boolean;
	perCustomerLimit: number;
	holdMinutes: number;
};
const item = (i: number, over: Partial<Item> = {}): Item => ({
	id: uuid(i + 1),
	variantId: VARIANTS[i],
	productId: `crm-model-${uuid(100 + i)}`,
	salePrice: 299000,
	regularPrice: 499000,
	quantity: 30,
	remaining: 12,
	soldOut: false,
	perCustomerLimit: 1,
	holdMinutes: 10,
	...over,
});
type Phase = "running" | "upcoming" | "endingSoon";
function state(
	phase: Phase,
	count: number,
	over: (i: number) => Partial<Item> = () => ({}),
) {
	const now = Date.now();
	const startsAt =
		phase === "upcoming" ? now + 105 * 60_000 : now - 60 * 60_000;
	const endsAt =
		phase === "endingSoon" ? now + 4_000 : startsAt + 5 * 3_600_000;
	return {
		paused: false,
		serverTime: new Date(now).toISOString(),
		sales: [
			{
				id: SALE_ID,
				name: "Flash sale 11.11",
				startsAt: new Date(startsAt).toISOString(),
				endsAt: new Date(endsAt).toISOString(),
				status: phase === "upcoming" ? "scheduled" : "open",
				items: Array.from({ length: count }, (_, i) => item(i, over(i))),
			},
		],
	};
}
const paused = () => ({ paused: true, serverTime: new Date().toISOString() });
const json = (route: Route, data: unknown, status = 200) =>
	route.fulfill({
		status,
		contentType: "application/json",
		body: JSON.stringify(
			status === 200
				? { data, meta: { requestId: "e2e" } }
				: { error: data, meta: { requestId: "e2e" } },
		),
	});

/** Answers flash/state with `s` (a function: may change between polls). */
async function flashState(page: Page, s: () => unknown) {
	await page.route("**/commerce/v1/flash/state", (route) => json(route, s()));
}
/** Long product names on every card (worst case of the mockup). */
async function longNames(page: Page) {
	await page.route("**/commerce/v1/cart-products**", async (route) => {
		const res = await route.fetch();
		const body = await res.json();
		for (const p of body.data?.items ?? []) p.name = LONG;
		await route.fulfill({ response: res, json: body });
	});
}
async function noSideScroll(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth + 1,
		),
	).toBe(true);
}
const WIDTHS = [
	{ width: 390, height: 844 },
	{ width: 1512, height: 900 },
	{ width: 360, height: 740 },
];

for (const size of WIDTHS) {
	test.describe(`at ${size.width}px`, () => {
		test.use({ viewport: size });

		test("home: running block with clock, slots bar, Xem tất cả; long names stay on one line", async ({
			page,
		}) => {
			await longNames(page);
			await flashState(page, () =>
				state("running", 6, (i) =>
					i === 1
						? { remaining: 2 }
						: i === 2
							? { remaining: 0, soldOut: true }
							: {},
				),
			);
			await page.goto("/");
			const block = page.locator(".flash-home");
			await expect(block).toBeVisible();
			await expect(
				block.getByText("Flash sale", { exact: true }),
			).toBeVisible();
			await expect(block.getByRole("timer")).toContainText("Kết thúc sau");
			await expect(
				block.getByRole("link", { name: /Xem tất cả \(6\)/ }),
			).toHaveAttribute("href", "/flash-sale");
			await expect(
				block.getByText("Mỗi khách 1 suất mỗi món · Mua ngay, không qua giỏ"),
			).toBeVisible();
			await expect(block.getByText("Sắp hết · còn 2").first()).toBeVisible();
			await expect(block.locator(".fs-out-tag").first()).toHaveText("Hết suất");
			// No quick add and no colour dots on flash cards (QĐ6).
			await expect(block.locator(".quick-add, .sw-float")).toHaveCount(0);
			// Long names: one line, cut with …, never wider than the card.
			for (const name of await block.locator(".fs-card .nm a").all()) {
				if (!(await name.isVisible())) continue;
				const fits = await name.evaluate(
					(el) => el.scrollWidth <= el.parentElement!.clientWidth + 1,
				);
				expect(
					fits ||
						(await name.evaluate((el) => getComputedStyle(el).textOverflow)) ===
							"ellipsis",
				).toBe(true);
			}
			if (size.width >= 1000) {
				await expect(block.locator(".fs-feat")).toBeVisible();
				await expect(block.locator(".fs-feat")).toContainText("Giảm sâu nhất");
				await expect(block.locator(".fs-feat .btn")).toHaveText("Mua ngay");
			} else {
				await expect(block.locator(".fs-feat")).toBeHidden();
				// Phones: the cards scroll sideways inside the block, not the page.
				expect(
					await block
						.locator(".fs-row")
						.evaluate((el) => el.scrollWidth > el.clientWidth),
				).toBe(true);
			}
			await noSideScroll(page);
		});

		test("home: one piece; upcoming; paused; off", async ({ page }) => {
			let s: unknown = state("running", 1);
			await flashState(page, () => s);
			await page.goto("/");
			const block = page.locator(".flash-home");
			await expect(
				block.locator(".fs-card:visible, .fs-feat:visible").first(),
			).toBeVisible();
			await expect(
				block.getByRole("link", { name: /^Xem tất cả\s*$/ }),
			).toBeVisible();
			await noSideScroll(page);

			s = state("upcoming", 4);
			await page.reload();
			await expect(block.getByRole("timer")).toContainText("Bắt đầu sau");
			await expect(
				block.getByText(/Mở bán lúc \d\d:\d\d/).first(),
			).toBeVisible();
			await expect(
				block.getByText("30 suất").filter({ visible: true }).first(),
			).toBeVisible();

			s = paused();
			await page.reload();
			await expect(block.getByText("Tạm ngưng", { exact: true })).toBeVisible();
			await expect(block.getByRole("status")).toContainText(
				"Các sản phẩm khác vẫn đặt hàng bình thường",
			);
			await expect(block.locator(".fs-card")).toHaveCount(0);
			await noSideScroll(page);
		});

		test("home: a sale that ends while the shopper looks reads «Đã kết thúc» with regular prices", async ({
			page,
		}) => {
			let s: unknown = state("endingSoon", 4);
			await flashState(page, () => s);
			await page.goto("/");
			const block = page.locator(".flash-home");
			await expect(block.getByRole("timer")).toBeVisible();
			s = { paused: false, serverTime: new Date().toISOString(), sales: [] };
			await expect(block.getByText("Đã kết thúc", { exact: true })).toBeVisible(
				{ timeout: 15_000 },
			);
			await expect(
				block.getByText("Đợt đã kết thúc. Giá dưới đây là giá thường."),
			).toBeVisible();
			await expect(block.locator(".tagd")).toHaveCount(0);
			// Reload: the block is gone.
			await page.reload();
			await expect(page.locator(".flash-home")).toHaveCount(0);
		});

		test("flash sale page: every piece, the next sale below, no filters", async ({
			page,
		}) => {
			await longNames(page);
			const running = state("running", 6);
			const next = state("upcoming", 2).sales[0];
			await flashState(page, () => ({
				...running,
				sales: [
					...running.sales,
					{
						...next,
						id: uuid(901),
						items: next.items.map((it, i) => ({ ...it, id: uuid(50 + i) })),
						startsAt: new Date(Date.now() + 86_400_000).toISOString(),
						endsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
					},
				],
			}));
			await page.goto("/flash-sale");
			await expect(page.getByRole("heading", { level: 1 })).toContainText(
				"Flash sale",
			);
			await expect(page.locator(".fs-page-h").getByRole("timer")).toContainText(
				"Kết thúc sau",
			);
			await expect(
				page.locator(".fs-grid").first().locator(".fs-card"),
			).toHaveCount(6);
			await expect(
				page.getByRole("heading", { name: /^Sắp diễn ra · \d\d:\d\d ngày/ }),
			).toBeVisible();
			await expect(page.locator(".fs-next .fs-card")).toHaveCount(2);
			await expect(page.locator(".filters, .filter-sidebar")).toHaveCount(0);
			await noSideScroll(page);
		});

		test("product page: flash panel, one button, no cart, no quantity; upcoming; sold out; paused", async ({
			page,
		}) => {
			let s: unknown = state("running", 1);
			await flashState(page, () => s);
			await page.goto(SKIRT);
			const panel = page.locator(".flash-panel");
			await expect(panel).toBeVisible();
			await expect(panel).toContainText("299.000");
			await expect(panel).toContainText(
				"Đã bán 18/30 · còn 12 suất · mỗi khách tối đa 1",
			);
			await expect(
				page
					.locator(".pinfo")
					.getByRole("button", { name: "Mua ngay giá flash" }),
			).toBeVisible();
			await expect(page.locator(".pinfo .add-line")).toBeHidden();
			await expect(page.locator(".pinfo .quantity-control")).toHaveCount(0);
			await expect(
				page.getByText("không qua giỏ hàng và không dùng kèm mã giảm giá"),
			).toBeVisible();
			await noSideScroll(page);

			s = state("upcoming", 1);
			await page.reload();
			await expect(page.locator(".pinfo .flash-buy")).toBeDisabled();
			await expect(page.locator(".pinfo .flash-buy")).toHaveText(
				/^Mở bán lúc \d\d:\d\d$/,
			);
			await expect(
				page.getByText(/Trước giờ mở, giá thường là 499\.000/),
			).toBeVisible();

			s = state("running", 1, () => ({ remaining: 0, soldOut: true }));
			await page.reload();
			await expect(panel).toContainText("Flash sale · Hết suất");
			await expect(panel).toContainText(
				"Có thể mở lại nếu người giữ suất không hoàn tất trong 10 phút",
			);
			// Regular price and both regular buttons (behaviour 6).
			await expect(page.locator(".pinfo .add-line")).toBeVisible();
			await expect(page.locator(".pinfo .buy-now")).toHaveText("Mua ngay");

			// Paused after a good answer: the note on this piece, the regular path works.
			s = state("running", 1);
			await page.reload();
			await expect(panel).toBeVisible();
			s = paused();
			await expect(
				page.getByText(
					"Flash sale đang tạm ngưng. Bạn vẫn mua được sản phẩm này với giá thường.",
				),
			).toBeVisible({ timeout: 15_000 });
			await expect(page.locator(".pinfo .add-line")).toBeVisible();
			await noSideScroll(page);
		});

		test("phone box: wrong number, busy with automatic retries, then the hold page", async ({
			page,
		}) => {
			await flashState(page, () => state("running", 1));
			const sent: unknown[] = [];
			await page.route("**/commerce/v1/flash/buy", (route) => {
				sent.push(route.request().postDataJSON());
				return json(
					route,
					sent.length < 3
						? { result: "busy", retryAfterMs: 1500 }
						: {
								result: "bought",
								ref: REF,
								expiresAt: new Date(Date.now() + 600_000).toISOString(),
							},
				);
			});
			await holdRoutes(page);
			await page.goto(SKIRT);
			await page.locator(".pinfo .flash-buy").click();
			// No size yet: the size row asks first, no box.
			await expect(page.getByRole("dialog")).toHaveCount(0);
			await page
				.locator(".size-choices")
				.getByRole("button", { name: "XL" })
				.click();
			await page.locator(".pinfo .flash-buy").click();
			const box = page.getByRole("dialog", { name: "Giữ suất flash sale" });
			await expect(box).toBeVisible();
			if (size.width >= 760) await expect(box).toHaveClass(/k-dialog/);
			else await expect(box).toHaveClass(/k-sheet/);
			await box.getByLabel("Số điện thoại").fill("091234");
			await box.getByRole("button", { name: "Giữ suất" }).click();
			await expect(box.getByRole("alert")).toHaveText(
				"Số điện thoại cần đủ 10 số, bắt đầu bằng 0.",
			);
			expect(sent).toHaveLength(0); // a wrong number never leaves the browser [FS18]
			await box.getByLabel("Số điện thoại").fill("0912 345 678");
			await box.getByRole("button", { name: "Giữ suất" }).click();
			await expect(box.getByRole("status")).toContainText(
				/Đang đông, đang thử lại… \d giây/,
			);
			await expect(box.getByRole("status")).toContainText("Lần thử 2/5");
			await expect(
				box.getByRole("button", { name: /Đang thử lại/ }),
			).toBeDisabled();
			await page.waitForURL(`**/dat-hang/flash/${REF}`);
			expect(sent).toHaveLength(3);
			expect(new Set(sent.map((b) => JSON.stringify(b))).size).toBe(1); // same click every time [FS04]
			expect(sent[0]).toMatchObject({ saleId: SALE_ID, phone: "0912345678" });
		});

		test("phone box answers: just sold out (Mua giá thường), limit reached, too fast", async ({
			page,
		}) => {
			await flashState(page, () => state("running", 1));
			let answer: unknown = { result: "sold_out" };
			await page.route("**/commerce/v1/flash/buy", (route) =>
				json(route, answer),
			);
			await page.goto(SKIRT + "?mau=Xanh%20than");
			await page
				.locator(".size-choices")
				.getByRole("button", { name: "XL" })
				.click();
			const open = async () => {
				await page.locator(".pinfo .flash-buy").click();
				const box = page.getByRole("dialog", { name: "Giữ suất flash sale" });
				await box.getByLabel("Số điện thoại").fill("0912345678");
				await box.getByRole("button", { name: "Giữ suất" }).click();
				return box;
			};
			let box = await open();
			await expect(box.getByRole("alert")).toContainText("Vừa hết suất");
			await expect(
				box.getByRole("button", { name: "Mua giá thường" }),
			).toBeVisible();
			await box.locator(".sh-f").getByRole("button", { name: "Đóng" }).click();

			answer = { result: "too_fast", retryAfterMs: 3000 };
			box = await open();
			await expect(box.getByRole("alert")).toContainText("Thao tác quá nhanh");
			await expect(box.getByRole("button", { name: "Giữ suất" })).toBeEnabled();
			await page.keyboard.press("Escape");

			answer = { result: "over_limit" };
			box = await open();
			await expect(box.getByRole("alert")).toContainText(
				"Bạn đã mua đủ số lượng cho phép",
			);
			await box.locator(".sh-f").getByRole("button", { name: "Đóng" }).click();
			// The product page now offers the regular price and buttons (behaviour 9).
			await expect(page.locator(".flash-panel")).toContainText(
				"Bạn đã mua đủ số lượng cho phép",
			);
			await expect(page.locator(".pinfo .add-line")).toBeVisible();
			await noSideScroll(page);
		});

		test("hold page: strip with hh:mm and a running clock, phone fixed, back to the product, completes (COD)", async ({
			page,
		}) => {
			const completes: unknown[] = [];
			await holdRoutes(page, { completes });
			await page.goto(SKIRT);
			await page.goto(`/dat-hang/flash/${REF}`);
			await expect(
				page.getByRole("heading", { name: "Hoàn tất đơn flash sale" }),
			).toBeVisible();
			const strip = page.locator(".fs-hold");
			await expect(strip).toContainText(/Suất của bạn được giữ đến \d\d:\d\d/);
			const first = await strip.locator(".hfs-cells").innerText();
			await expect
				.poll(() => strip.locator(".hfs-cells").innerText())
				.not.toBe(first);
			await expect(page.locator(".focus-back")).toContainText(
				size.width >= 760 ? "Quay lại sản phẩm" : "Sản phẩm",
			);
			await expect(page.locator(".focus-back")).toHaveAttribute("href", SKIRT);
			await expect(
				page.getByLabel("Số điện thoại", { exact: true }),
			).toHaveValue("0912345678");
			await expect(
				page.getByLabel("Số điện thoại", { exact: true }),
			).toHaveAttribute("readonly", "");
			await expect(
				page.getByText("Đã dùng để giữ suất, không đổi được."),
			).toBeVisible();
			await expect(page.locator(".checkout-coupon")).toHaveCount(0);
			await page
				.getByLabel("Họ và tên", { exact: true })
				.fill("Nguyễn Thị Minh Anh Phương Thảo Ngọc Hân");
			await page
				.getByLabel("Số nhà, tên đường", { exact: true })
				.fill("12 Nguyễn Trãi");
			await page
				.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
				.click();
			await page
				.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
				.click();
			await page
				.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
				.click();
			await expect(
				page.getByRole("radio", { name: /Hãng giao hàng A/ }),
			).toBeChecked();
			await expect(
				page.locator(".checkout-summary").getByTestId("flash-total"),
			).toContainText("329.000");
			await noSideScroll(page);
			await page
				.getByRole("button", { name: "Hoàn tất đặt hàng" })
				.first()
				.click();
			await expect(
				page.getByRole("heading", { name: "Đặt hàng thành công" }),
			).toBeVisible();
			await expect(page.getByText("DH-FLASH-1")).toBeVisible();
			expect(completes[0]).toMatchObject({
				ref: REF,
				recipient: { mobile: "0912345678", address: "12 Nguyễn Trãi" },
				shippingOptionRef: uuid(700),
			});
		});

		test("hold page: «Hoàn tất» got no answer and the time runs out → the server is asked and the order shows, never «Hết thời gian giữ suất»", async ({
			page,
		}) => {
			test.setTimeout(60_000);
			await holdRoutes(page, { expiresInMs: 25_000 });
			await page.route("**/commerce/v1/flash/complete", (route) =>
				json(route, { code: "CRM_UNAVAILABLE" }, 503),
			);
			await page.goto(`/dat-hang/flash/${REF}`);
			await page
				.getByLabel("Họ và tên", { exact: true })
				.fill("Nguyễn Thị Lan");
			await page
				.getByLabel("Số nhà, tên đường", { exact: true })
				.fill("12 Nguyễn Trãi");
			await page
				.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
				.click();
			await page
				.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
				.click();
			await page
				.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
				.click();
			await expect(
				page.getByRole("radio", { name: /Hãng giao hàng A/ }),
			).toBeChecked();
			// From now on the server knows the order the CRM closed.
			// The website waits 4 s for a slow CRM: the page must let an answer come before it asks again.
			await page.route(`**/commerce/v1/flash/holds/${REF}`, async (route) => {
				await new Promise((done) => setTimeout(done, 4_500));
				await json(route, {
					ref: REF,
					saleName: "Flash sale 11.11",
					variantId: VARIANTS[0],
					productId: `crm-model-${uuid(100)}`,
					salePrice: 299000,
					regularPrice: 499000,
					phone: "0912345678",
					expiresAt: new Date(Date.now() - 1000).toISOString(),
					status: "completed",
					code: "DH-FLASH-2",
					grandTotal: 329000,
				}).catch(() => {});
			});
			await page
				.getByRole("button", { name: "Hoàn tất đặt hàng" })
				.first()
				.click();
			await expect(page.getByText("Chưa gửi được đơn.")).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Đặt hàng thành công" }),
			).toBeVisible({ timeout: 30_000 });
			await expect(page.getByText("DH-FLASH-2")).toBeVisible();
		});

		test("hold page: the order was sent and is not settled yet → «Chưa xác nhận được đơn», never «Suất vẫn được giữ»", async ({
			page,
		}) => {
			await holdRoutes(page);
			let settled = false;
			// The server answers so only after "Hoàn tất" was sent and the hold's time ran out.
			await page.route(`**/commerce/v1/flash/holds/${REF}`, (route) =>
				settled
					? route.fallback()
					: json(route, { code: "CRM_UNAVAILABLE" }, 503),
			);
			await page.goto(`/dat-hang/flash/${REF}`);
			const box = page.locator("main").getByRole("alert");
			await expect(box).toContainText("Chưa xác nhận được đơn của bạn.");
			await expect(box).toContainText(
				"Đơn đã gửi, ELIMAZ đang chờ kết quả. Không cần đặt lại.",
			);
			await expect(box).not.toContainText("Suất vẫn được giữ");
			await noSideScroll(page);
			settled = true;
			await page.getByRole("button", { name: "Kiểm tra lại" }).click();
			await expect(page.locator(".fs-hold")).toBeVisible();
		});

		test("hold page: any other failed load keeps «Chưa tải được suất»", async ({
			page,
		}) => {
			await page.route(`**/commerce/v1/flash/holds/${REF}`, (route) =>
				route.abort(),
			);
			await page.goto(`/dat-hang/flash/${REF}`);
			await expect(page.getByText("Chưa tải được suất của bạn.")).toBeVisible();
			await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
		});

		test("hold page: time up reads «Hết thời gian giữ suất» with the way back", async ({
			page,
		}) => {
			await holdRoutes(page, { expiresInMs: 3_000 });
			await page.goto(`/dat-hang/flash/${REF}`);
			await expect(page.locator(".fs-hold")).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Hết thời gian giữ suất" }),
			).toBeVisible({ timeout: 10_000 });
			await expect(
				page.getByRole("link", { name: "Quay lại flash sale" }),
			).toHaveAttribute("href", "/flash-sale");
			await noSideScroll(page);
		});
	});
}

test("FLASH_SALE_ENABLED on but the state says off (404): nothing on home or product page", async ({
	page,
}) => {
	await page.route("**/commerce/v1/flash/state", (route) =>
		json(route, { code: "NOT_FOUND" }, 404),
	);
	await page.goto("/");
	await expect(page.locator(".flash-home")).toHaveCount(0);
	await page.goto(SKIRT);
	await expect(page.locator(".flash-panel")).toHaveCount(0);
	await expect(page.locator(".pinfo .add-line")).toBeVisible();
});

/** The hold of REF, its shipping options and the completion, as the website's server answers them. */
async function holdRoutes(
	page: Page,
	o: { expiresInMs?: number; completes?: unknown[] } = {},
) {
	const expiresAt = new Date(
		Date.now() + (o.expiresInMs ?? 600_000),
	).toISOString();
	await page.route(`**/commerce/v1/flash/holds/${REF}`, (route) =>
		json(route, {
			ref: REF,
			saleName: "Flash sale 11.11",
			variantId: VARIANTS[0],
			productId: `crm-model-${uuid(100)}`,
			salePrice: 299000,
			regularPrice: 499000,
			phone: "0912345678",
			expiresAt,
			status: "holding",
		}),
	);
	await page.route("**/commerce/v1/flash/shipping", (route) =>
		json(route, {
			options: [
				{
					ref: uuid(700),
					carrierName: "Hãng giao hàng A",
					serviceName: "Giao chuẩn",
					customerFee: 30000,
					expiresAt,
				},
				{
					ref: uuid(701),
					carrierName: "Hãng giao hàng B",
					serviceName: "Giao nhanh",
					customerFee: 32000,
					expiresAt,
				},
			],
			expiresAt,
		}),
	);
	await page.route("**/commerce/v1/flash/complete", (route) => {
		o.completes?.push(route.request().postDataJSON());
		return json(route, {
			result: "completed",
			code: "DH-FLASH-1",
			grandTotal: 329000,
		});
	});
}
