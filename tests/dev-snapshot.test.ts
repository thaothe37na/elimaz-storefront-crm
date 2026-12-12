import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	devSnapshot,
	snapshotPrice,
} from "../src/server/commerce/dev-snapshot";

describe("dev catalogue snapshot (npm run dev:data)", () => {
	it("charges the sale price the live site showed while that sale runs", () => {
		const now = Date.parse("2026-10-29T05:00:00Z");
		expect(snapshotPrice({ unitPrice: 399000 }, now)).toBe(399000);
		expect(
			snapshotPrice(
				{
					unitPrice: 399000,
					saleUnitPrice: 279300,
					saleEndsAt: "2026-11-11T17:00:00Z",
				},
				now,
			),
		).toBe(279300);
		expect(
			snapshotPrice(
				{
					unitPrice: 399000,
					saleUnitPrice: 279300,
					saleEndsAt: "2026-10-01T00:00:00Z",
				},
				now,
			),
		).toBe(399000);
	});
	it("is off unless a file is given, and refuses a file that is not a snapshot", () => {
		expect(devSnapshot(undefined)).toBeNull();
		const dir = mkdtempSync(join(tmpdir(), "dev-snap-"));
		const good = join(dir, "catalog.json"),
			bad = join(dir, "bad.json");
		writeFileSync(
			good,
			JSON.stringify({ takenAt: "", products: [], categories: [] }),
		);
		writeFileSync(bad, JSON.stringify({ items: [] }));
		expect(devSnapshot(good)?.products).toEqual([]);
		expect(() => devSnapshot(bad)).toThrow("not a catalogue snapshot");
	});
});
