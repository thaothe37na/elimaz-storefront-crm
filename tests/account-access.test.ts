import { describe, expect, it } from "vitest";
import { safeReturnPath } from "../src/features/account/paths";

describe("account return paths", () => {
	it("retains internal checkout path and rejects scheme-relative, backslash and external destinations", () => {
		expect(safeReturnPath("/dat-hang")).toBe("/dat-hang");
		for (const path of [
			"https://other.invalid",
			"//other.invalid",
			"/\\other.invalid",
			"javascript:alert(1)",
			"/\n/other.invalid",
			"/\t/other.invalid",
		])
			expect(safeReturnPath(path)).toBe("/tai-khoan");
	});
});
