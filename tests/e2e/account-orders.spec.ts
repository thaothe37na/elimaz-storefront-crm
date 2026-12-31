// The account's order list and overview (owner 30/12/2026, mockup "Trang Tài khoản, bản gọn"): each order's own status,
// the whole card opens it, an order without a page does not, and nothing overflows from 320 to 1920px.
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import Database from "better-sqlite3";
import { appOrigin } from "./app-origin";
import { variantId } from "./fixture-ids";

const file = (name: string) => resolve(process.env.E2E_DATA_DIR!, name);
const LONG = "Nguyễn Hoàng Phương Thảo Nguyên";
type Session = {
	id: string;
	cookies: Awaited<ReturnType<ReturnType<Page["context"]>["cookies"]>>;
};
let session: Session | undefined;
/** One account for the whole file. */
async function signIn(page: Page) {
	if (session) {
		await page.context().addCookies(session.cookies);
		return session.id;
	}
	const email = `don-hang-${randomUUID()}@example.invalid`,
		password = "OrdersTestOnly!2026";
	// Sign-ups are limited per address (5 a minute): this file uses one of its own, not a turn of the other files.
	const headers = {
		origin: appOrigin(),
		"x-forwarded-for": `198.51.100.${1 + Math.floor(Math.random() * 250)}`,
	};
	const signup = await page.request.post("/api/auth/sign-up/email", {
		headers,
		data: {
			name: LONG,
			email,
			password,
			contactPhone: "0900000000",
			acceptedTerms: true,
			callbackURL: `${appOrigin()}/tai-khoan/xac-minh?state=verified`,
		},
	});
	expect(signup.status()).toBe(200);
	const db = new Database(file("customers.sqlite"), { readonly: true });
	let url: string;
	let id: string;
	try {
		url = (
			db
				.prepare("SELECT url FROM email_outbox WHERE email=? AND kind='verify'")
				.get(email) as { url: string }
		).url;
		id = (
			db.prepare('SELECT id FROM "user" WHERE email=?').get(email) as {
				id: string;
			}
		).id;
	} finally {
		db.close();
	}
	await page.goto(url);
	const login = await page.request.post("/api/auth/sign-in/email", {
		headers,
		data: { email, password },
	});
	expect(login.status()).toBe(200);
	// The first visit also creates the order store that seed() writes to.
	await page.goto("/tai-khoan/don-hang");
	session = { id, cookies: await page.context().cookies() };
	return id;
}
type Seed = {
	status: string;
	code?: string;
	pending?: boolean;
	quantities?: number[];
	total?: number;
};
/** Orders written straight into the store, newest first: every status without waiting for a carrier. */
function seed(customerId: string, orders: Seed[]) {
	const db = new Database(file("commerce.sqlite"), { timeout: 10_000 });
	const variants = ["test-skirt-navy-xl", "test-shirt-pink-m"].map(variantId);
	try {
		db.prepare(
			"DELETE FROM orders WHERE json_extract(payload,'$.customerId')=?",
		).run(customerId);
		return orders.map((o, i) => {
			const ref = `ELIMAZ-${randomUUID()}`;
			const lines = (o.quantities ?? [1]).map((quantity, k) => ({
				variantId: variants[k % 2],
				quantity,
				unitPrice: 329_000,
				lineTotal: 329_000 * quantity,
			}));
			db.prepare("INSERT INTO orders(id,owner,payload) VALUES(?,?,?)").run(
				ref,
				"seed",
				JSON.stringify({
					owner: "seed",
					customerId,
					order: {
						publicRef: ref,
						...(o.code ? { code: o.code } : {}),
						status: o.status,
						paymentMethod: "cod",
	paymentStatus: "unpaid",
						shipmentStatus: "NOT_SENT",
						lines,
						shippingFee: { state: "QUOTED", amount: 0 },
						merchandiseTotal: o.total ?? 658_000,
						payableTotal: o.total ?? 658_000,
						createdAt: new Date(
							Date.parse("2026-12-28T20:00:00Z") - i * 86_400_000,
						).toISOString(),
						source: "fixture",
						...(o.pending ? { pendingSource: true } : {}),
					},
				}),
			);
			return ref;
		});
	} finally {
		db.close();
	}
}
const ALL: [Seed, string][] = [
	[{ status: "AwaitingConfirmation", pending: true }, "Đang tiếp nhận"],
	[{ status: "AwaitingConfirmation", code: "DH66761630" }, "Chờ xác nhận"],
	[
		{ status: "Preparing", code: "DH66761631", quantities: [1, 6] },
		"Đang chuẩn bị",
	],
	[{ status: "AwaitingPickup", code: "DH66761632" }, "Chờ thu gom"],
	[{ status: "InTransit", code: "DH66761633" }, "Đang giao"],
	[{ status: "Delivered", code: "DH66761634", total: 112_458_000 }, "Đã giao"],
	[{ status: "DeliveryIssue", code: "DH66761635" }, "Cần hỗ trợ"],
	[{ status: "ReturnInProgress", code: "DH66761636" }, "Đang hoàn"],
	[{ status: "ReturnReview", code: "DH66761637" }, "Đã hoàn"],
	[{ status: "Cancelled", code: "DH66761638" }, "Đã hủy"],
	[{ status: "ProcessingReview", code: "DH66761639" }, "Đang đối chiếu"],
	[{ status: "Deleted", code: "DH66761640" }, "Không còn hiệu lực"],
];

test("each order shows its own status, date and money; the whole card opens it, except one still being sent", async ({
	page,
}) => {
	const refs = seed(
		await signIn(page),
		ALL.map(([o]) => o),
	);
	await page.goto("/tai-khoan/don-hang");
	const cards = page.locator(".od");
	await expect(cards).toHaveCount(ALL.length);
	for (const [i, [o, label]] of ALL.entries()) {
		await expect(cards.nth(i).locator(".badge2")).toHaveText(label);
		await expect(cards.nth(i).locator(".od-link")).toHaveText(
			o.code ?? "Đơn vừa đặt",
		);
	}
	await expect(cards.nth(5).locator(".badge2")).toHaveClass(/ok/);
	await expect(cards.nth(9).locator(".badge2")).toHaveClass(/bad/);
	// 20:00 UTC is already the next day in Vietnam.
	await expect(cards.nth(0)).toContainText("29/12/2026 · 1 món");
	await expect(cards.nth(2)).toContainText("7 món");
	await expect(cards.nth(2).locator(".od-n")).toHaveText("+6");
	await expect(cards.nth(5)).toContainText("112.458.000");
	// No page yet: nothing to press.
	await expect(cards.nth(0).getByRole("link")).toHaveCount(0);
	// Deleted by the shop: no item, no money, as on its page.
	await expect(cards.nth(11)).not.toContainText("₫");
	await expect(cards.nth(11).locator("img")).toHaveCount(0);
	// Pressing the photo opens the order.
	await cards.nth(2).locator(".od-th").click({ force: true });
	await expect(page).toHaveURL(new RegExp(`/don-hang/${refs[2]}$`));
	// The same word on the order page.
	await expect(page.locator(".order-status-badge")).toHaveText("Đang chuẩn bị");
});

test("the overview opens with the newest order and links to the rest", async ({
	page,
}) => {
	seed(await signIn(page), [
		{ status: "InTransit", code: "DH66761651" },
		{ status: "Delivered", code: "DH66761650" },
	]);
	await page.goto("/tai-khoan");
	await expect(page.locator(".od")).toHaveCount(1);
	await expect(page.locator(".od")).toContainText("DH66761651");
	await expect(page.locator(".od .badge2")).toHaveText("Đang giao");
	await page.getByRole("link", { name: "Xem tất cả (2)" }).click();
	await expect(page).toHaveURL(/\/tai-khoan\/don-hang$/);
	await expect(page.locator(".od")).toHaveCount(2);
});

test("no order yet: the overview has no order block, the list offers the shop and the lookup", async ({
	page,
}) => {
	seed(await signIn(page), []);
	await page.goto("/tai-khoan");
	await expect(page.locator(".ov-tiles a").first()).toBeVisible();
	await expect(page.getByText("Đơn gần nhất")).toHaveCount(0);
	await page.goto("/tai-khoan/don-hang");
	await expect(
		page.getByRole("heading", { name: "Chưa có đơn hàng trong tài khoản" }),
	).toBeVisible();
	await expect(
		page.locator("main").getByRole("link", { name: "Tra cứu đơn đã mua" }),
	).toBeVisible();
});

test("a long name and every status fit from 320 to 1920px; two orders a row from 1200px", async ({
	page,
}) => {
	test.setTimeout(120_000);
	seed(
		await signIn(page),
		ALL.map(([o]) => o),
	);
	for (const path of ["", "/don-hang", "/ho-so"]) {
		await page.goto(`/tai-khoan${path}`);
		await expect(page.locator(".acc-head h1")).toBeVisible();
		for (const width of [320, 360, 390, 430, 768, 1000, 1200, 1440, 1920]) {
			await page.setViewportSize({ width, height: 900 });
			const found = await page.evaluate(() => {
				const bad: string[] = [];
				if (document.documentElement.scrollWidth > innerWidth)
					bad.push("page wider than the screen");
				for (const card of document.querySelectorAll(".od")) {
					const box = card.getBoundingClientRect();
					for (const el of card.querySelectorAll(
						".od-link, .badge2, .od-end small, .money, .od-name",
					)) {
						const r = el.getBoundingClientRect();
						if (r.right > box.right || r.bottom > box.bottom)
							bad.push(`${el.className} leaves its card`);
					}
					for (const row of card.querySelectorAll(".od-top, .od-end")) {
						const [a, b] = [...row.children].map((x) =>
							x.getBoundingClientRect(),
						);
						if (b && a.right > b.left && b.right > a.left && a.bottom > b.top)
							bad.push(`${row.className} overlaps`);
					}
				}
				return bad;
			});
			expect(found, `${path || "/"} at ${width}px`).toEqual([]);
			await expect(
				page.getByRole("button", { name: "Đăng xuất", exact: true }),
			).toHaveCount(1);
			if (path === "/don-hang") {
				const tops = await page
					.locator(".od")
					.evaluateAll((all) =>
						all.slice(0, 2).map((x) => x.getBoundingClientRect().top),
					);
				expect(tops[0] === tops[1], `two a row at ${width}px`).toBe(
					width >= 1200,
				);
			}
		}
	}
});
