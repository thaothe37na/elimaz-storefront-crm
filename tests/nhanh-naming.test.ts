import { expect, it } from "vitest";
import { productCode } from "../src/server/nhanh/naming";

it("reads the product code from Nhanh's code or the start of the name", () => {
	expect(productCode("ECV 26.001 CHÂN VÁY", "ECV26.001")).toBe("ECV26.001");
	expect(productCode("EA26.099 SM", "ea26.099")).toBe("EA26.099");
	expect(productCode("EA26.115 SM", "EA26115")).toBe("EA26.115");
	expect(productCode("EA26.101 SM CỘC TAY", "")).toBe("EA26.101");
	expect(productCode("Không có mã", null)).toBeUndefined();
});
