import { describe, expect, it } from "vitest";
import { departmentOf } from "../src/features/catalog/departments";

describe("garment hints matched on category names", () => {
	it("recognises the names staff use, old or new", () => {
		expect(departmentOf("Áo")?.key).toBe("shirts");
		expect(departmentOf("Sơ mi nữ")?.key).toBe("shirts");
		expect(departmentOf("Quần dài nữ")?.key).toBe("trousers");
		expect(departmentOf("Quần short nữ")?.key).toBe("shorts");
		expect(departmentOf("Áo vest nữ")?.key).toBe("vest");
		expect(departmentOf("Đồ mặc nhà và đồ ngủ nữ")?.key).toBe("homewear");
		expect(departmentOf("Phụ kiện thời trang")?.note).toBe(
			"Thắt lưng · Giày · Dép",
		);
		expect(departmentOf("Túi xách")).toBeUndefined();
	});
});
