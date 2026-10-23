import { departmentOf } from "./departments";

/**
 * Size charts by department, from the shop's own charts (owner, 2026-10-24). They describe the body, not the
 * garment: skirts and trousers by waist measured 5 cm above the navel, shirts by weight. A model-specific
 * measurement table (content/products `measurements`) still takes precedence where one exists.
 */
export type SizeChart = {
	title: string;
	/** Column heading, e.g. "Vòng eo". */
	measure: string;
	/** Where/how it is measured, shown under the heading. */
	hint?: string;
	unit: "cm" | "kg";
	rows: Record<string, string>;
};

const waist = (title: string): SizeChart => ({
	title,
	measure: "Vòng eo",
	hint: "đo trên rốn 5 cm",
	unit: "cm",
	rows: { S: "66", M: "72", L: "78", XL: "82" },
});

const charts: Record<string, SizeChart> = {
	skirts: waist("Chân váy"),
	trousers: waist("Quần dài nữ"),
	shirts: {
		title: "Áo sơ mi nữ",
		measure: "Cân nặng",
		unit: "kg",
		rows: { S: "44–49", M: "50–56", L: "57–66" },
	},
};

export function sizeChartFor(categoryName: string) {
	const key = departmentOf(categoryName)?.key;
	return key ? charts[key] : undefined;
}

/** "Vòng eo 72 cm" / "Cân nặng 50–56 kg" for one size, or undefined when the chart has no row for it. */
export function sizeHint(chart: SizeChart | undefined, size: string) {
	const value = chart?.rows[size.toUpperCase()];
	return value ? `${chart.measure} ${value} ${chart.unit}` : undefined;
}
