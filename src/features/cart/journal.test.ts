import { describe, expect, it } from "vitest";
import { newestCart, noteWrite } from "./journal";

describe("cart journal", () => {
	const first = noteWrite("", "A", undefined, 1000);
	const second = noteWrite("A", "AB", first, 1010);
	it("a tab still reading a cart another tab has replaced gets the last one", () => {
		expect(newestCart("", first, 1001)).toBe("A");
		expect(newestCart("A", second, 1011)).toBe("AB");
		expect(newestCart("", second, 1011)).toBe("AB");
	});
	it("keeps what the tab reads when it is the last one, unknown, or there is no journal", () => {
		expect(newestCart("AB", second, 1011)).toBe("AB");
		expect(newestCart("other", second, 1011)).toBe("other");
		expect(newestCart("A", undefined, 1011)).toBe("A");
	});
	it("a cart that went back to an earlier value is not taken for a late one", () => {
		const removed = noteWrite("AB", "A", second, 1020);
		expect(newestCart("A", removed, 1021)).toBe("A");
		expect(newestCart("AB", removed, 1021)).toBe("A");
	});
	it("an old journal, or one from a clock set back, never brings a cart back", () => {
		expect(newestCart("", second, 1010 + 5000)).toBe("");
		expect(newestCart("", second, 900)).toBe("");
	});
	it("remembers the last ten carts only", () => {
		let journal = first;
		for (let i = 0; i < 20; i++)
			journal = noteWrite(journal.last, "c" + i, journal, 2000);
		expect(journal.replaced).toHaveLength(10);
		expect(journal.replaced.at(-1)).toBe("c18");
	});
});
