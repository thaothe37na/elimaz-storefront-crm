import { describe, expect, it } from "vitest";
import { measuringBlocked } from "../src/features/analytics/track";

// GA review 17/11: ~800 "visitors" a week from Singapore data centres and the shop's own staff were counted.
describe("measuring guard", () => {
	const shopper = { webdriver: false, internal: false };
	it("measures real phones and in-app browsers", () => {
		for (const userAgent of [
			"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.40.108;FBBV/123;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBID/phone;FBLC/vi_VN;FBOP/5]",
			"Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 Zalo android/12100659 ZaloTheme/light ZaloLanguage/vi",
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
		])
			expect(measuringBlocked({ ...shopper, userAgent })).toBe(false);
	});
	it("skips automated browsers and crawlers", () => {
		const chrome =
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
		expect(
			measuringBlocked({ ...shopper, webdriver: true, userAgent: chrome }),
		).toBe(true);
		for (const userAgent of [
			chrome.replace("Chrome/", "HeadlessChrome/"),
			"Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
			"Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
		])
			expect(measuringBlocked({ ...shopper, userAgent })).toBe(true);
	});
	it("skips a device the shop marked as its own", () => {
		expect(
			measuringBlocked({ webdriver: false, internal: true, userAgent: "" }),
		).toBe(true);
	});
});
