import { describe, expect, it } from "vitest";
import { sizeChartFor, sizeHint } from "../src/features/catalog/size-charts";
import { trueFitShare } from "../src/features/reviews/summary";

describe("shop size charts (owner 2026-10-24)", () => {
	it("picks the chart from the Nhanh category name", () => {
		expect(sizeChartFor("Chân váy nữ")?.rows).toEqual({
			S: "66",
			M: "72",
			L: "78",
			XL: "82",
		});
		expect(sizeChartFor("Quần dài nữ")?.measure).toBe("Vòng eo");
		expect(sizeChartFor("Sơ mi nữ")?.unit).toBe("kg");
		expect(sizeChartFor("Phụ kiện thời trang")).toBeUndefined();
	});
	it("describes one size, and says nothing for a size the chart lacks", () => {
		const shirt = sizeChartFor("Sơ mi nữ");
		expect(sizeHint(sizeChartFor("Chân váy nữ"), "m")).toBe("Vòng eo 72 cm");
		expect(sizeHint(shirt, "M")).toBe("Cân nặng 50–56 kg");
		expect(sizeHint(shirt, "XL")).toBeUndefined();
	});
	it("shows a fit share only once somebody rated the fit", () => {
		const base = { count: 0, average: null, reviews: [] };
		expect(
			trueFitShare({ ...base, fit: { SMALL: 0, TRUE: 0, LARGE: 0 } }),
		).toBeUndefined();
		expect(
			trueFitShare({ ...base, fit: { SMALL: 1, TRUE: 8, LARGE: 1 } }),
		).toEqual({ percent: 80, total: 10 });
	});
});
