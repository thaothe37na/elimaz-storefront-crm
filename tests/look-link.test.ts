import { describe, expect, it } from "vitest";
import { lookKey, lookKeyOf, lookPath } from "../src/features/looks/look-link";

// Owner 13/11 (staff: "phối set như này, kick vào nó ra link nguyên set"): one shareable page per look. Same rule as
// the admin's src/lib/look-link.mjs, so the link it copies opens this page.
describe("look links", () => {
	it("is the occasion in plain letters plus the first 8 hex of the id", () => {
		expect(
			lookPath({ id: "ffa3155f-790a-4556-ab0d-c3157658ff83", name: "Đi làm" }),
		).toBe("/bo-phoi/di-lam-ffa3155f");
		expect(
			lookPath({
				id: "436CF878-007e-4b3a-9367-1fdf59553bf6",
				name: "Đi làm ngày thường",
			}),
		).toBe("/bo-phoi/di-lam-ngay-thuong-436cf878");
		expect(
			lookPath({ id: "531e4067-9240-4dc0-a73c-3facb8f645f0", name: "!!!" }),
		).toBe("/bo-phoi/531e4067");
	});
	it("finds the id part of a link, whatever the name part says", () => {
		expect(lookKeyOf("ten-cu-436cf878")).toBe(
			lookKey("436cf878-007e-4b3a-9367-1fdf59553bf6"),
		);
		expect(lookKeyOf("di-lam-ngay-thuong-436CF878")).toBe("436cf878");
		expect(lookKeyOf("di-lam")).toBeNull();
		expect(lookKeyOf("di-lam-436cf87")).toBeNull();
		expect(lookKeyOf("%E2%80%A6-436cf878")).toBe("436cf878");
	});
});
