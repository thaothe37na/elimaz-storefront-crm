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
	/** Height–weight guide: one row per height band, several per size (sets). */
	byHeight?: { size: string; height: string; weight: string }[];
	/** Body measurements in cm, one value per column for each size. */
	body?: { columns: string[]; rows: Record<string, string[]> };
};

// Waist ranges for skirts and trousers from the owner, 2026-11-16.
const waist = (title: string): SizeChart => ({
	title,
	measure: "Vòng eo",
	hint: "đo trên rốn 5 cm",
	unit: "cm",
	rows: { S: "66–70", M: "70–74", L: "74–78", XL: "78–83" },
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

// Set bộ chart from the owner's ELIMAZ image (2026-10-27): weight by height band, plus body measurements.
const heights = ["1m50 – 1m53", "1m55 – 1m58", "1m60 – 1m65"];
const setWeights: Record<string, [string, string, string]> = {
	S: ["43–45", "44–46", "46–49"],
	M: ["48–50", "49–52", "52–54"],
	L: ["52–55", "54–57", "55–60"],
	XL: ["58–60", "60–62", "62–65"],
	XXL: ["63–65", "65–67", "67–69"],
};
const sets: SizeChart = {
	title: "Set bộ",
	measure: "Cân nặng",
	unit: "kg",
	// Whole range per size, for the hint next to each size button.
	rows: { S: "43–49", M: "48–54", L: "52–60", XL: "58–65", XXL: "63–69" },
	byHeight: Object.entries(setWeights).flatMap(([size, weights]) =>
		weights.map((weight, i) => ({ size, height: heights[i], weight })),
	),
	body: {
		columns: ["Ngực", "Eo", "Mông", "Eo rốn"],
		rows: {
			S: ["81–84", "65–69", "86–89", "70"],
			M: ["85–88", "70–73", "90–93", "74"],
			L: ["89–91", "74–77", "94–97", "78"],
			XL: ["92–95", "78–80", "98–101", "82"],
			XXL: ["96–99", "81–84", "102–105", "86"],
		},
	},
};

export function sizeChartFor(categoryName: string) {
	// "Set Bộ" as a category (and product names such as "EB27.009 SET BỘ - GHI"); not a menu department.
	if (/\bset\b/i.test(categoryName)) return sets;
	const key = departmentOf(categoryName)?.key;
	return key ? charts[key] : undefined;
}

/** "Vòng eo 72 cm" / "Cân nặng 50–56 kg" for one size, or undefined when the chart has no row for it. */
export function sizeHint(chart: SizeChart | undefined, size: string) {
	const value = chart?.rows[size.toUpperCase()];
	return value ? `${chart.measure} ${value} ${chart.unit}` : undefined;
}
