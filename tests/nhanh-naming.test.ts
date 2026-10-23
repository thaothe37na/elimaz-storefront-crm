import { expect, it } from "vitest";
import { productCode, productDisplayName } from "../src/server/nhanh/naming";

it("turns Nhanh's internal names into customer names and keeps the code apart", () => {
	expect(productDisplayName("EA26.150 SM DÀI TAY CỔ ĐỨC")).toBe(
		"Sơ mi dài tay cổ đức",
	);
	expect(productDisplayName("EA26.149SM DÀI TAY CỔ SEN")).toBe(
		"Sơ mi dài tay cổ sen",
	);
	expect(productDisplayName("ECV26.002 CV CHỮ A XÒE")).toBe(
		"Chân váy chữ A xòe",
	);
	expect(productDisplayName("ECV 26.001 CHÂN VÁY DÁNG DÀI CẠP CAO 3 ĐĨA")).toBe(
		"Chân váy dáng dài cạp cao 3 đĩa",
	);
	expect(productDisplayName("EQ24.001-QUẦN SUÔNG")).toBe("Quần suông");
	expect(productDisplayName("Chân váy chữ A xòe")).toBe("Chân váy chữ A xòe");
	expect(productCode("ECV 26.001 CHÂN VÁY", "ECV26.001")).toBe("ECV26.001");
	expect(productCode("EA26.099 SM", "ea26.099")).toBe("EA26.099");
	expect(productCode("EA26.115 SM", "EA26115")).toBe("EA26.115");
	expect(productCode("EA26.101 SM CỘC TAY", "")).toBe("EA26.101");
	expect(productCode("Không có mã", null)).toBeUndefined();
});
