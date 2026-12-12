import { describe, expect, it } from "vitest";
import {
	demoReviewSummary,
	demoReviewsEnabled,
} from "../src/server/engagement/demo-reviews";

describe("demo reviews (client demos only)", () => {
	it("is off unless DEMO_REVIEWS=1", () => {
		expect(demoReviewsEnabled({})).toBe(false);
		expect(demoReviewsEnabled({ DEMO_REVIEWS: "0" })).toBe(false);
		expect(demoReviewsEnabled({ DEMO_REVIEWS: "1" })).toBe(true);
	});
	it("gives each product the same 3–8 reviews of 3–5 stars, in its own colours and sizes", () => {
		const variants = [
			{ color: "Đỏ", size: "M" },
			{ color: "Đỏ", size: "L" },
		];
		const a = demoReviewSummary("ao-so-mi-1", variants, 0);
		expect(demoReviewSummary("ao-so-mi-1", variants, 0)).toEqual(a);
		expect(a.demo).toBe(true); // the page labels them as samples
		expect(a.count).toBeGreaterThanOrEqual(3);
		expect(a.count).toBeLessThanOrEqual(8);
		expect(a.reviews).toHaveLength(a.count);
		for (const r of a.reviews) {
			expect([3, 4, 5]).toContain(r.rating);
			expect(variants).toContainEqual({ color: r.color, size: r.size });
		}
		expect(a.fit.SMALL + a.fit.TRUE + a.fit.LARGE).toBe(a.count);
		expect(a.average).toBeGreaterThanOrEqual(3);
		expect(demoReviewSummary("chan-vay-2", variants, 0)).not.toEqual(a);
	});
});
