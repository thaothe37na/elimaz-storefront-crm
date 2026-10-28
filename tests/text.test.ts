import { describe, expect, it } from "vitest";
import { lowerVi, slugify, stripAccents } from "../src/features/text";

describe("Vietnamese text helpers", () => {
	const decomposed = "Cổ Đức"; // "Cổ Đức" typed with combining marks
	it("compares composed and decomposed text alike, keeping accents", () => {
		expect(lowerVi("  Cổ Đức ")).toBe("cổ đức");
		expect(lowerVi(decomposed)).toBe("cổ đức");
	});
	it("strips accents including upper-case Đ, the way shoppers type", () => {
		expect(stripAccents("Đà Nẵng")).toBe("da nang");
		expect(stripAccents(decomposed)).toBe("co duc");
	});
	it("keeps product slugs stable", () => {
		expect(slugify("EA26.156 SM DÀI TAY CỔ SEN")).toBe(
			"ea26-156-sm-dai-tay-co-sen",
		);
		expect(slugify("Đầm  công sở – xòe")).toBe("dam-cong-so-xoe");
		expect(slugify("x".repeat(100))).toHaveLength(80);
	});
});
