import { expect, type Page, test } from "@playwright/test";

// ANALYTICS_CONSENT=off (owner 31/10, while testing): the tools run for everyone without the cookie bar.
// Third-party scripts are stubbed: no request leaves the test.
async function stubTools(page: Page) {
	const requests: string[] = [];
	await page.route(
		/googletagmanager\.com|clarity\.ms|google-analytics\.com|facebook\.(net|com)/,
		(route) => {
			requests.push(route.request().url());
			return route.fulfill({ contentType: "text/javascript", body: "" });
		},
	);
	return requests;
}
const pixelEvents = (page: Page) =>
	page.evaluate(() =>
		((window.fbq?.queue ?? []) as unknown[][])
			.filter((a) => a[0] === "track")
			.map((a) => a[1]),
	);

test("the tools load at once, with no cookie bar and no cookie settings link", async ({
	page,
}) => {
	const requests = await stubTools(page);
	await page.goto("/");
	await expect
		.poll(() => requests.some((u) => u.includes("gtag/js?id=G-TEST12345")))
		.toBe(true);
	expect(requests.some((u) => u.includes("clarity.ms/tag/testclarity1"))).toBe(
		true,
	);
	expect(
		requests.some((u) => u.includes("connect.facebook.net/en_US/fbevents.js")),
	).toBe(true);
	await expect(
		page.getByRole("region", { name: "ELIMAZ sử dụng cookie" }),
	).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Cài đặt cookie" }),
	).toHaveCount(0);
	await expect.poll(() => pixelEvents(page)).toContain("PageView");
});

test("a shopper who refused earlier is measured too while the bar is off", async ({
	page,
}) => {
	const requests = await stubTools(page);
	await page.goto("/");
	await page.evaluate(() =>
		localStorage.setItem("elimaz-consent-v1", "denied"),
	);
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await expect.poll(() => pixelEvents(page)).toContain("ViewContent");
	expect(requests.some((u) => u.includes("fbevents.js"))).toBe(true);
});

test("the privacy page no longer says the site asks first", async ({
	page,
}) => {
	await stubTools(page);
	await page.goto("/thong-tin/bao-mat");
	// The page renders its sections twice (phone and desktop layouts); read the text, not one copy.
	const text = await page.locator("main").textContent();
	expect(text).toContain("Website cũng dùng Google Analytics");
	expect(text).not.toContain("Chỉ khi bạn bấm");
});
