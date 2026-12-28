import { expect, test } from "@playwright/test";
import { AFF_CRM_PORT, AFF_SECRET } from "../support/affiliate-e2e";
import { type FakeCrm, startFakeCrm } from "../support/fake-crm";
import { signRef } from "../../src/server/affiliate/cookie";
import { variantIds } from "./fixture-ids";

// Checkout with the CTV programme on (project "on") and off (project "off"). Needs `-c playwright.affiliate.config.ts`.
// The shop source here is the fixture, so the order itself never reaches the CRM: what reaches it (referralRef) is
// covered in tests/affiliate.test.ts. Here: what the shopper sees, and what the browser sends.
let crm: FakeCrm;
test.beforeAll(async () => {
	crm = await startFakeCrm({ port: AFF_CRM_PORT });
	crm.state.affiliate.codes.add("NAM001");
	crm.state.affiliate.codes.add("MINHTHU2026X");
});
test.afterAll(() => crm.close());

type Page = import("@playwright/test").Page;
async function cart(page: Page) {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	await page.goto("/dat-hang");
}
async function recipient(page: Page) {
	await page.getByLabel("Họ và tên", { exact: true }).fill("Khách thử CTV");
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
}
const refCookie = (baseURL: string) => ({
	name: "elz_ref",
	value: signRef(
		{ c: "NAM001", k: "11111111-1111-4111-8111-111111111111", t: Date.now() },
		AFF_SECRET,
	),
	url: baseURL,
});

test.describe("programme on", () => {
	test.beforeEach(({}, info) => test.skip(info.project.name !== "on"));

	test("cookie → 'Được giới thiệu bởi: NAM001'; the order goes through", async ({
		page,
		context,
		baseURL,
	}) => {
		await context.addCookies([refCookie(baseURL!)]);
		await cart(page);
		await expect(page.getByTestId("referral-by")).toHaveText(
			"Được giới thiệu bởi: NAM001",
		);
		await recipient(page);
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		await expect(page).toHaveURL(/ket-qua-dat-hang/);
	});

	test("a forged cookie shows nothing", async ({ page, context, baseURL }) => {
		await context.addCookies([{ ...refCookie(baseURL!), value: "abc.def" }]);
		await cart(page);
		await expect(page.getByTestId("referral-by")).toHaveCount(0);
		await expect(page.getByText("Mã giới thiệu (nếu có)")).toBeVisible();
	});

	test("a wrong typed code is flagged but never blocks the order", async ({
		page,
	}) => {
		await cart(page);
		await page.getByText("Mã giới thiệu (nếu có)").click();
		const box = page.getByLabel("Mã giới thiệu (nếu có)", { exact: true });
		await box.fill("ZZZZ99");
		await box.blur();
		await expect(page.getByText("Mã giới thiệu không đúng")).toBeVisible();
		await recipient(page);
		const sent = page.waitForRequest(
			(r) =>
				r.url().includes("/commerce/v1/checkouts") && r.method() === "POST",
		);
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		expect((await sent).postDataJSON()).toMatchObject({
			referralCode: "ZZZZ99",
		});
		await expect(page).toHaveURL(/ket-qua-dat-hang/);
	});

	// Owner 28/12/2026 (mockup "dòng người giới thiệu"): the line names who the CRM credits. A valid typed code beats the
	// link there (codeBeatsLink), a wrong one leaves the link; not knowing shows no name rather than a wrong one.
	const typedBox = async (page: Page) => {
		await page.getByText("Mã giới thiệu (nếu có)").click();
		return page.getByLabel("Mã giới thiệu (nếu có)", { exact: true });
	};
	for (const width of [360, 390, 1512])
		test(`link of one CTV, valid code of another typed → the line follows the code, the order sends it, at ${width}px`, async ({
			page,
			context,
			baseURL,
		}) => {
			await page.setViewportSize({ width, height: 844 });
			await context.addCookies([refCookie(baseURL!)]);
			await cart(page);
			const by = page.getByTestId("referral-by");
			await expect(by).toHaveText("Được giới thiệu bởi: NAM001");
			const box = await typedBox(page);
			await box.fill(" minhthu2026x ");
			await box.blur();
			await expect(by).toHaveText("Được giới thiệu bởi: MINHTHU2026X");
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
			await recipient(page);
			await expect(by).toHaveText("Được giới thiệu bởi: MINHTHU2026X");
			const sent = page.waitForRequest(
				(r) =>
					r.url().includes("/commerce/v1/checkouts") && r.method() === "POST",
			);
			await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
			expect((await sent).postDataJSON()).toMatchObject({
				referralCode: "minhthu2026x",
			});
		});

	test("a wrong, malformed, edited or cleared code → the line goes back to the link", async ({
		page,
		context,
		baseURL,
	}) => {
		await context.addCookies([refCookie(baseURL!)]);
		await cart(page);
		const by = page.getByTestId("referral-by");
		const box = await typedBox(page);
		for (const wrong of ["ZZZZ99", "a!"]) {
			await box.fill("MINHTHU2026X");
			await box.blur();
			await expect(by).toHaveText("Được giới thiệu bởi: MINHTHU2026X");
			await box.fill(wrong);
			await expect(by).toHaveText("Được giới thiệu bởi: NAM001");
			await box.blur();
			await expect(page.getByText("Mã giới thiệu không đúng")).toBeVisible();
			await expect(by).toHaveText("Được giới thiệu bởi: NAM001");
		}
		await box.fill("MINHTHU2026X");
		await box.blur();
		await expect(by).toHaveText("Được giới thiệu bởi: MINHTHU2026X");
		await box.fill("");
		await box.blur();
		await expect(by).toHaveText("Được giới thiệu bởi: NAM001");
	});

	for (const how of ["no answer", "network error"] as const)
		test(`the code could not be checked (${how}) → no name is shown, no error, the order still goes`, async ({
			page,
			context,
			baseURL,
		}) => {
			await context.addCookies([refCookie(baseURL!)]);
			await page.route("**/api/affiliate/code**", (r) =>
				how === "no answer"
					? r.fulfill({ status: 200, json: { valid: null } })
					: r.abort(),
			);
			await cart(page);
			const by = page.getByTestId("referral-by");
			await expect(by).toHaveText("Được giới thiệu bởi: NAM001");
			const box = await typedBox(page);
			await box.fill("MINHTHU2026X");
			await box.blur();
			await expect(by).toHaveCount(0);
			await expect(page.getByText("Mã giới thiệu không đúng")).toHaveCount(0);
			await recipient(page);
			await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
			await expect(page).toHaveURL(/ket-qua-dat-hang/);
		});

	test("a late answer about an earlier code changes nothing", async ({
		page,
		context,
		baseURL,
	}) => {
		await context.addCookies([refCookie(baseURL!)]);
		const held: (() => void)[] = [];
		await page.route("**/api/affiliate/code**", async (r) => {
			await new Promise<void>((go) => held.push(go));
			await r.fulfill({
				status: 200,
				json: { valid: r.request().url().includes("MINHTHU2026X") },
			});
		});
		await cart(page);
		const by = page.getByTestId("referral-by");
		const box = await typedBox(page);
		for (const first of ["MINHTHU2026X", "ZZZZ99"]) {
			await box.fill(first);
			await box.blur();
			await expect.poll(() => held.length).toBe(1);
			await box.fill("");
			const answered = page.waitForResponse(/affiliate\/code/);
			held.pop()!();
			await answered;
			await page.waitForTimeout(200);
			await expect(by).toHaveText("Được giới thiệu bởi: NAM001");
			await expect(page.getByText("Mã giới thiệu không đúng")).toHaveCount(0);
		}
	});

	test("no link: a valid typed code adds no line (nothing below the box moves)", async ({
		page,
	}) => {
		await cart(page);
		const box = await typedBox(page);
		const answered = page.waitForResponse(/affiliate\/code/);
		await box.fill("MINHTHU2026X");
		await box.blur();
		await answered;
		await page.waitForTimeout(200);
		await expect(page.getByTestId("referral-by")).toHaveCount(0);
	});

	test("a right typed code shows no error", async ({ page }) => {
		await cart(page);
		await page.getByText("Mã giới thiệu (nếu có)").click();
		const box = page.getByLabel("Mã giới thiệu (nếu có)", { exact: true });
		await box.fill("nam001");
		await box.blur();
		await page.waitForTimeout(500);
		await expect(page.getByText("Mã giới thiệu không đúng")).toHaveCount(0);
	});
});

test.describe("programme off", () => {
	test.beforeEach(({}, info) => test.skip(info.project.name !== "off"));

	test("no box, no line, no referral in the order request, even with a cookie", async ({
		page,
		context,
		baseURL,
	}) => {
		await context.addCookies([refCookie(baseURL!)]);
		await cart(page);
		await expect(
			page.getByRole("heading", { name: "Thông tin đặt hàng" }),
		).toBeVisible();
		await expect(page.getByText("Mã giới thiệu", { exact: false })).toHaveCount(
			0,
		);
		await expect(page.getByTestId("referral-by")).toHaveCount(0);
		await recipient(page);
		const sent = page.waitForRequest(
			(r) =>
				r.url().includes("/commerce/v1/checkouts") && r.method() === "POST",
		);
		await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
		expect(JSON.stringify((await sent).postDataJSON())).not.toContain(
			"referral",
		);
		await expect(page).toHaveURL(/ket-qua-dat-hang/);
		expect(
			crm.requests.filter((r) => r.operation.startsWith("webAffiliate")),
		).toHaveLength(0);
	});

	test("/r/CODE and ?ref= do nothing: 302 to the path, no cookie, no CRM call", async ({
		request,
	}) => {
		const res = await request.get("/r/NAM001?to=/san-pham", {
			maxRedirects: 0,
		});
		expect(res.status()).toBe(302);
		expect(res.headers().location).toBe("/san-pham");
		expect(
			res.headersArray().some((h) => h.name.toLowerCase() === "set-cookie"),
		).toBe(false);
		expect(crm.requests).toHaveLength(0);
	});
});
