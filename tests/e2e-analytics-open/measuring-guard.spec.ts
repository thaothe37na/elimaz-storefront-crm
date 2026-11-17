import { expect, type Page, test } from "@playwright/test";

// GA review 17/11: automated browsers (≈800 "visitors" a week from Singapore data centres) and the shop's own devices
// are not measured. Third-party scripts are stubbed: no request leaves the test.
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
const gaLoaded = (requests: string[]) =>
	requests.some((u) => u.includes("gtag/js?id=G-TEST12345"));

test("an automated browser is not measured", async ({ page }) => {
	await page.addInitScript(() =>
		Object.defineProperty(Navigator.prototype, "webdriver", {
			get: () => true,
		}),
	);
	const requests = await stubTools(page);
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await page.waitForTimeout(1500);
	expect(requests).toEqual([]);
	expect(await page.evaluate(() => typeof window.gtag)).toBe("undefined");
});

test("?noi-bo=1 marks the device as the shop's own until ?noi-bo=0", async ({
	page,
}) => {
	const requests = await stubTools(page);
	await page.goto("/?noi-bo=1");
	await page.waitForTimeout(1000);
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await page.waitForTimeout(1500);
	expect(requests).toEqual([]);

	await page.goto("/?noi-bo=0");
	await expect.poll(() => gaLoaded(requests)).toBe(true);
	expect(requests.some((u) => u.includes("clarity.ms/tag/"))).toBe(true);
});

test("a real shopper is measured", async ({ page }) => {
	const requests = await stubTools(page);
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await expect.poll(() => gaLoaded(requests)).toBe(true);
});

test("a page that jumps reports its layout shift and the element that moved", async ({
	page,
}) => {
	await stubTools(page);
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await expect
		.poll(() => page.evaluate(() => typeof window.gtag))
		.toBe("function");
	// A late block pushes the page down (no tap, no key: it counts as a shift), then the shopper leaves.
	await page.evaluate(async () => {
		const late = document.createElement("div");
		late.className = "late-banner test";
		late.style.height = "400px";
		document.querySelector("main")?.prepend(late);
		await new Promise((r) => setTimeout(r, 300));
		Object.defineProperty(document, "visibilityState", {
			get: () => "hidden",
		});
		document.dispatchEvent(new Event("visibilitychange"));
		dispatchEvent(new Event("visibilitychange"));
	});
	const shift = await page.evaluate(() =>
		(window.dataLayer ?? [])
			.map((a) => Array.from(a as ArrayLike<unknown>))
			.find((a) => a[0] === "event" && a[1] === "layout_shift"),
	);
	expect(shift?.[2]).toMatchObject({
		value: expect.any(Number),
		shift_target: expect.any(String),
		page_path: "/san-pham/chan-vay-chu-a-xoe",
	});
	expect((shift?.[2] as { value: number }).value).toBeGreaterThanOrEqual(0.1);
});
