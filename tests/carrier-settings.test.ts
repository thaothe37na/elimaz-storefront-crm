import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	applyCarrierSettings,
	readCarrierSettings,
	saveCarrierSettings,
} from "../src/server/shipping/carrier-settings";
import { createCarrierWatch } from "../src/server/shipping/carrier-watch";

// Owner 11/11/2026 (mockup "Hãng giao hàng trên web", chốt): staff choose the carriers checkout offers; Viettel Post
// only by default after the deploy, ticked first.
const dir = () => mkdtempSync(join(tmpdir(), "carriers-"));
const VTP = 2,
	BEST = 26,
	SPX = 29;
const options = [
	{ carrierId: SPX, name: "SPX" },
	{ carrierId: BEST, name: "Best Express" },
	{ carrierId: VTP, name: "Viettel Post" },
];

describe("carrier settings", () => {
	it("offers every carrier until staff save a choice", () => {
		const d = dir();
		expect(readCarrierSettings(d)).toEqual({
			revision: 0,
			enabled: null,
			preferred: null,
		});
		const r = applyCarrierSettings(options, readCarrierSettings(d));
		expect(r.options.map((o) => o.name)).toEqual([
			"SPX",
			"Best Express",
			"Viettel Post",
		]);
		expect(r.fallback).toBe(false);
	});

	it("keeps only the carriers turned on and marks the one ticked first", () => {
		const d = dir();
		const saved = saveCarrierSettings(
			d,
			{ revision: 0, enabled: [VTP], preferred: VTP },
			"nhanvien@elimaz.com.vn",
			new Date("2026-11-11T05:00:00Z"),
		);
		expect(saved).toMatchObject({
			revision: 1,
			enabled: [VTP],
			preferred: VTP,
		});
		expect(readCarrierSettings(d)).toEqual(saved);
		const one = applyCarrierSettings(options, saved);
		expect(one.options).toEqual([
			{ carrierId: VTP, name: "Viettel Post", preferred: true },
		]);
		const two = applyCarrierSettings(
			options,
			saveCarrierSettings(
				d,
				{ revision: 1, enabled: [VTP, BEST], preferred: VTP },
				"a",
			),
		);
		expect(two.options.map((o) => [o.name, o.preferred ?? false])).toEqual([
			["Best Express", false],
			["Viettel Post", true],
		]);
	});

	it("refuses none turned on, a first choice that is off, and a stale revision", () => {
		const d = dir();
		expect(() =>
			saveCarrierSettings(
				d,
				{ revision: 0, enabled: [], preferred: null },
				"a",
			),
		).toThrow();
		expect(() =>
			saveCarrierSettings(
				d,
				{ revision: 0, enabled: [BEST], preferred: VTP },
				"a",
			),
		).toThrow("PREFERRED_NOT_ENABLED");
		saveCarrierSettings(
			d,
			{ revision: 0, enabled: [BEST], preferred: null },
			"a",
		);
		expect(() =>
			saveCarrierSettings(
				d,
				{ revision: 0, enabled: [VTP], preferred: null },
				"b",
			),
		).toThrow("REVISION_CONFLICT");
	});

	it("never leaves the shopper without a carrier: falls back to the first one that quotes", () => {
		const r = applyCarrierSettings(options, { enabled: [VTP], preferred: VTP });
		expect(r.fallback).toBe(false);
		const missing = applyCarrierSettings(
			options.filter((o) => o.carrierId !== VTP),
			{ enabled: [VTP], preferred: VTP },
		);
		expect(missing.fallback).toBe(true);
		expect(missing.options.map((o) => o.name)).toEqual(["SPX"]);
		expect(
			applyCarrierSettings([], { enabled: [VTP], preferred: null }),
		).toEqual({
			options: [],
			fallback: false,
		});
	});

	it("tells staff about a fallback at most every 6 hours", () => {
		const sent: string[] = [];
		let t = 0;
		const warn = createCarrierWatch(
			(x) => sent.push(x),
			() => t,
		);
		expect(warn("SPX")).toBe(true);
		expect(warn("SPX")).toBe(false);
		t = 6 * 3600_000;
		expect(warn("SPX")).toBe(true);
		expect(sent[0]).toContain("Trang đặt hàng tạm hiện: SPX");
	});
});
