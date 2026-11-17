import { describe, expect, it } from "vitest";
import { measureText as raw } from "../src/features/catalog/measure";

// No-break spaces keep "Rộng 32,5 cm" together; compare as plain text.
const measureText = (m: Parameters<typeof raw>[0]) =>
	raw(m)?.replaceAll("\u00a0", " ");

describe("product measurements from Nhanh Kích thước (owner 17/11)", () => {
	it("lists only the figures staff entered, in Dài · Rộng · Cao order", () => {
		expect(measureText({ length: 88, width: 20 })).toBe(
			"Dài 88 cm · Rộng 20 cm",
		);
		expect(measureText({ length: 70, width: 45, height: 2 })).toBe(
			"Dài 70 cm · Rộng 45 cm · Cao 2 cm",
		);
		expect(measureText({ width: 32.5 })).toBe("Rộng 32,5 cm");
		expect(measureText({})).toBeUndefined();
		expect(measureText(undefined)).toBeUndefined();
		expect(raw({ width: 20 })).toBe("Rộng\u00a020\u00a0cm");
	});
});
