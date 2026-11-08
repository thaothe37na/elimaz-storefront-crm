import { beforeAll, describe, expect, it } from "vitest";
import {
	checkoutProgress,
	startAnalytics,
	trackCheckoutStop,
} from "../src/features/analytics/track";

// Owner 08/11/2026: GA showed 72 shoppers starting checkout and 27 buying, without saying where the rest stopped.
describe("checkout progress", () => {
	it("is the first step not yet done", () => {
		const all = {
			contactValid: true,
			addressValid: true,
			shippingConfirmed: true,
		};
		expect(checkoutProgress({ ...all, contactValid: false })).toBe("contact");
		// A missing name counts as contact even when the address is also missing.
		expect(
			checkoutProgress({ ...all, contactValid: false, addressValid: false }),
		).toBe("contact");
		expect(checkoutProgress({ ...all, addressValid: false })).toBe("address");
		expect(checkoutProgress({ ...all, shippingConfirmed: false })).toBe(
			"shipping",
		);
		expect(checkoutProgress(all)).toBe("ready");
	});
});

describe("checkout_stop", () => {
	const g = globalThis as unknown as Record<string, unknown>;
	beforeAll(() => {
		// A bare browser: consent off (no cookie bar), a GA id, scripts swallowed.
		g.window = globalThis;
		g.document = {
			documentElement: { dataset: { consent: "off", ga: "G-TEST12345" } },
			head: { append() {} },
			createElement: () => ({}),
		};
		startAnalytics();
	});
	const last = () => {
		const layer = (g.dataLayer as ArrayLike<unknown>[]) ?? [];
		return Array.from(layer[layer.length - 1]);
	};

	it("sends the reason and the field names, joined", () => {
		trackCheckoutStop("invalid_fields", { fields: ["mobile", "address"] });
		expect(last()).toEqual([
			"event",
			"checkout_stop",
			{ currency: "VND", reason: "invalid_fields", fields: "mobile,address" },
		]);
	});

	it("sends the server's error code, and nothing empty", () => {
		trackCheckoutStop("submit_failed", { error_code: "CRM_UNAVAILABLE" });
		expect(last()[2]).toEqual({
			currency: "VND",
			reason: "submit_failed",
			error_code: "CRM_UNAVAILABLE",
		});
		trackCheckoutStop("no_shipping", { fields: [] });
		expect(last()[2]).toEqual({ currency: "VND", reason: "no_shipping" });
	});
});
