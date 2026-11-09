import { describe, expect, it } from "vitest";
import type { Look, LookExplained } from "../src/server/looks/rules";
import { createLookWatch } from "../src/server/looks/watch";

// Owner 09/11/2026: "Hôm nay mặc gì?" disappeared from the home page without anyone being told.
const look = (id: string, name: string) =>
	({ id, name, enabled: true, items: [] }) as unknown as Look;
const looks = [
	look("a", "Đi làm"),
	look("b", "Đi tiệc"),
	look("c", "Cuối tuần"),
];

describe("look watch", () => {
	it("tells staff about a look hidden by a missing piece, sold out or a lost photo; never about off or scheduled ones", () => {
		const sent: string[] = [];
		const watch = createLookWatch(
			(t) => sent.push(t),
			() => 0,
		);
		const explained: LookExplained[] = [
			{ id: "a", hidden: "product-missing", productId: "nhanh-model-2144" },
			{ id: "b", hidden: "disabled" },
			{ id: "c", hidden: "scheduled" },
		];
		watch(looks, explained, () => undefined);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toContain('"Đi làm" đang bị ẩn khỏi trang chủ');
		expect(sent[0]).toContain("không còn bán trên website");
		expect(sent[0]).toContain("nhanh-model-2144");
	});

	it("names the piece when it is known, and repeats a reason at most every 12 hours", () => {
		const sent: string[] = [];
		let t = 0;
		const watch = createLookWatch(
			(x) => sent.push(x),
			() => t,
		);
		const explained: LookExplained[] = [
			{ id: "a", hidden: "sold-out", productId: "p1" },
		];
		const name = (id: string) =>
			id === "p1" ? "ECV26.001 · Chân váy dài" : undefined;
		watch(looks, explained, name);
		watch(looks, explained, name);
		t = 11 * 3600_000;
		watch(looks, explained, name);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toContain("Món: ECV26.001 · Chân váy dài");
		t = 12 * 3600_000;
		watch(looks, explained, name);
		expect(sent).toHaveLength(2);
	});

	it("stays quiet while every look shows", () => {
		const sent: string[] = [];
		const watch = createLookWatch((x) => sent.push(x));
		watch(looks, [{ id: "a" }, { id: "b" }], () => undefined);
		expect(sent).toEqual([]);
	});
});
