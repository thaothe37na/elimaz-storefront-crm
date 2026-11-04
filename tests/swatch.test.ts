import { expect, it } from "vitest";
import {
	colorLabel,
	parseColorName,
	swatchStyle,
} from "../src/features/catalog/swatch";

it("reads Nhanh colour names: single, compound, two-tone, shade, pattern, multi", () => {
	expect(parseColorName("ĐỎ").colors).toEqual(["#b8302f"]);
	expect(parseColorName("XANH THAN").colors).toEqual(["#1f2a44"]);
	expect(parseColorName("TRẮNG XANH").colors).toEqual(["#f7f5f0", "#4a78ad"]);
	expect(parseColorName("HỒNG ĐẬM").colors[0]).not.toBe("#e9a3b5");
	expect(parseColorName("HOA ĐỎ")).toMatchObject({
		colors: ["#b8302f"],
		pattern: true,
	});
	expect(parseColorName("SẮC MẦU").multi).toBe(true);
	expect(swatchStyle("Xanh than").background).toBe("#1f2a44");
	expect(String(swatchStyle("TRẮNG ĐEN").background)).toMatch(
		/linear-gradient/,
	);
	// Unknown names fall back to a neutral tone instead of a guessed colour.
	expect(swatchStyle("MÀU LẠ").background).toBe("#d9c7c1");
});
it("shows uppercase source names in sentence case", () => {
	expect(colorLabel("TRẮNG XANH")).toBe("Trắng xanh");
	expect(colorLabel("Xanh than")).toBe("Xanh than");
});
it("draws navy (and Nhanh's 'xanh lavy' typo) as the dark navy of 'xanh than', not the generic blue", () => {
	expect(swatchStyle("XANH NAVY")).toEqual({ background: "#1f2a44" });
	expect(swatchStyle("XANH LAVY")).toEqual({ background: "#1f2a44" });
	expect(swatchStyle("Xanh")).toEqual({ background: "#4a78ad" });
});
