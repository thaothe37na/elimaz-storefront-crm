import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SizeChartTable } from "../src/components/SizeChartTable";
import { sizeChartFor, sizeHint } from "../src/features/catalog/size-charts";
import { trueFitShare } from "../src/features/reviews/summary";

describe("shop size charts (owner 2026-10-24)", () => {
	it("picks the chart from the Nhanh category name", () => {
		expect(sizeChartFor("Chân váy nữ")?.rows).toEqual({
			S: "66–70",
			M: "70–74",
			L: "74–78",
			XL: "78–83",
		});
		// Trousers use the same waist ranges (owner 16/11).
		expect(sizeChartFor("Quần dài nữ")?.rows).toEqual(
			sizeChartFor("Chân váy nữ")?.rows,
		);
		expect(sizeChartFor("Quần dài nữ")?.measure).toBe("Vòng eo");
		expect(sizeChartFor("Sơ mi nữ")?.unit).toBe("kg");
		expect(sizeChartFor("Phụ kiện thời trang")).toBeUndefined();
	});
	it("describes one size, and says nothing for a size the chart lacks", () => {
		const shirt = sizeChartFor("Sơ mi nữ");
		expect(sizeHint(sizeChartFor("Chân váy nữ"), "m")).toBe("Vòng eo 70–74 cm");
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
describe("Set bộ chart (owner image 2026-10-27)", () => {
	it("applies to the Set Bộ category and set product names only", () => {
		const chart = sizeChartFor("Set Bộ");
		expect(chart?.title).toBe("Set bộ");
		expect(sizeChartFor("eb27.009 set bộ - ghi")).toBe(chart);
		expect(sizeChartFor("Chân váy nữ")?.title).toBe("Chân váy");
		expect(sizeChartFor("Áo vest nữ")).toBeUndefined();
	});
	it("keeps every height band and body measurement from the image", () => {
		const chart = sizeChartFor("Set Bộ")!;
		expect(chart.byHeight).toHaveLength(15);
		expect(
			chart.byHeight?.find((r) => r.size === "L" && r.height.startsWith("1m60"))
				?.weight,
		).toBe("55–60");
		expect(chart.body?.rows.XXL).toEqual(["96–99", "81–84", "102–105", "86"]);
		// The hint next to each size spans that size's whole weight range.
		expect(sizeHint(chart, "m")).toBe("Cân nặng 48–54 kg");
	});
});
describe("Set bộ chart rendering", () => {
	it("shows one row per size with a column per height range, and highlights the chosen size in both tables", () => {
		const html = renderToStaticMarkup(
			createElement(SizeChartTable, {
				chart: sizeChartFor("Set Bộ")!,
				selected: "XL",
			}),
		);
		expect(html.match(/<table/g)).toHaveLength(2);
		// Owner 04/11: size × height matrix — 5 size rows, 3 height columns, no row spans.
		expect(html).not.toMatch(/rowspan/i);
		expect(html).toContain("1m55 – 1m58");
		// 1 matrix row + 1 body row for XL.
		expect(html.match(/aria-current="true"/g)).toHaveLength(2);
		expect(html).toContain("Eo rốn");
	});
});
