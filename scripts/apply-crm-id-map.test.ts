// Task 215 (M5-32): wishlist and reviews in engagement.sqlite move to CRM ids; dry run by default, backup first.
import { createHash } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { createEngagement } from "../src/server/engagement/store";
import {
	applyCrmIdMap,
	checkMap,
	type IdMapForApply,
	reportLines,
} from "./apply-crm-id-map";

const P1 = "00000000-0000-4000-8001-000000000001";
const P2 = "00000000-0000-4000-8001-000000000002";
const V1 = "00000000-0000-4000-8002-00000000000a";
const V2 = "00000000-0000-4000-8002-000000000014";
const map: IdMapForApply = {
	products: { "101": P1, "102": P2 },
	variants: { "1011": V1, "1021": V2 },
	productSlugs: { [P1]: "so-mi-dai-tay-ea26-101", [P2]: "vay-cong-so-2-ea26-102" },
	variantProducts: { [V1]: P1, [V2]: P2 },
};

async function dataDir() {
	const dir = await mkdtemp(join(tmpdir(), "elimaz-apply-idmap-"));
	createEngagement({ dataDir: dir }).wishlist("init"); // creates the tables the website uses
	const db = new Database(join(dir, "engagement.sqlite"));
	const wish = db.prepare(
		"INSERT INTO wishlist(customer_id,slug,variant_id,created_at) VALUES(?,?,?,?)",
	);
	wish.run("c1", "ea26-101-sm-dai-tay-101", "nhanh-1011", 1);
	wish.run("c1", "ao-khoac-3-103", "nhanh-1031", 2); // not in the map
	wish.run("c4", "ea26-101-sm-dai-tay-101", "nhanh-1012", 6); // product matched, this SKU not
	wish.run("c2", "vay-cong-so-2-102", "nhanh-1021", 3);
	// c3 already saved the CRM product: the old row merges into it.
	wish.run("c3", "vay-cong-so-2-102", "nhanh-1021", 4);
	wish.run("c3", "vay-cong-so-2-ea26-102", `crm-${V2}`, 5);
	const review = db.prepare(
		"INSERT INTO reviews(id,slug,customer_id,order_ref,variant_id,size,color,rating,fit,body,author_name,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
	);
	review.run("r1", "ea26-101-sm-dai-tay-101", "c1", "o1", "nhanh-1011", "S", "Đen", 5, "TRUE", "Đẹp", "A. B", "APPROVED", 1);
	review.run("r2", "vay-cong-so-2-102", "c3", "o2", "nhanh-1021", "M", "Đen", 4, "TRUE", "Ổn", "C. D", "PENDING", 2);
	// c3 reviewed the CRM product too: the old review cannot move (one per customer and product), it stays.
	review.run("r3", "vay-cong-so-2-ea26-102", "c3", "o3", `crm-${V2}`, "M", "Đen", 4, "TRUE", "Ổn", "C. D", "PENDING", 3);
	review.run("r4", "ao-khoac-3-103", "c2", "o4", "nhanh-1031", "L", "Trắng", 3, "LARGE", "Rộng", "E. F", "APPROVED", 4);
	db.pragma("wal_checkpoint(TRUNCATE)");
	db.close();
	return dir;
}
const rows = (dir: string, sql: string) => {
	const db = new Database(join(dir, "engagement.sqlite"), { readonly: true });
	try {
		return db.prepare(sql).all();
	} finally {
		db.close();
	}
};
const sha = (file: string) =>
	createHash("sha256").update(readFileSync(file)).digest("hex");

describe("apply-crm-id-map", () => {
	it("dry run: counts what would change and leaves the file untouched, no backup", async () => {
		const dir = await dataDir();
		const before = sha(join(dir, "engagement.sqlite"));
		const report = await applyCrmIdMap({ dataDir: dir, map, apply: false });
		expect(report.wishlist).toEqual({
			nhanhRows: 5,
			changed: 2,
			unmatched: 1,
			skuMissing: 1,
			merged: 1,
			conflicts: 0,
		});
		expect(report.reviews).toEqual({
			nhanhRows: 3,
			changed: 1,
			unmatched: 1,
			skuMissing: 0,
			merged: 0,
			conflicts: 1,
		});
		expect(report.backup).toBeNull();
		expect(sha(join(dir, "engagement.sqlite"))).toBe(before);
		expect(readdirSync(dir).filter((f) => f.includes(".bak-"))).toEqual([]);
		expect(reportLines(report).at(-1)).toBe("Dry run: nothing changed.");
	});

	it("apply on a copy: references change, a backup holds the old rows, a second run changes nothing", async () => {
		const original = await dataDir();
		const dir = await mkdtemp(join(tmpdir(), "elimaz-apply-copy-"));
		copyFileSync(join(original, "engagement.sqlite"), join(dir, "engagement.sqlite"));
		const report = await applyCrmIdMap({
			dataDir: dir,
			map,
			apply: true,
			now: () => new Date("2026-11-27T01:02:03.004Z"),
		});
		expect(report.wishlist.changed).toBe(2);
		expect(report.wishlist.merged).toBe(1);
		expect(report.reviews.changed).toBe(1);
		expect(report.backup).toBe(
			join(dir, "engagement.sqlite.bak-crm-id-map-2026-11-27T01-02-03-004Z"),
		);
		expect(
			rows(dir, "SELECT customer_id c, slug, variant_id v FROM wishlist ORDER BY customer_id, slug"),
		).toEqual([
			{ c: "c1", slug: "ao-khoac-3-103", v: "nhanh-1031" },
			{ c: "c1", slug: "so-mi-dai-tay-ea26-101", v: `crm-${V1}` },
			{ c: "c2", slug: "vay-cong-so-2-ea26-102", v: `crm-${V2}` },
			{ c: "c3", slug: "vay-cong-so-2-ea26-102", v: `crm-${V2}` },
			{ c: "c4", slug: "ea26-101-sm-dai-tay-101", v: "nhanh-1012" },
		]);
		expect(rows(dir, "SELECT id, slug, variant_id v FROM reviews ORDER BY id")).toEqual([
			{ id: "r1", slug: "so-mi-dai-tay-ea26-101", v: `crm-${V1}` },
			{ id: "r2", slug: "vay-cong-so-2-102", v: "nhanh-1021" },
			{ id: "r3", slug: "vay-cong-so-2-ea26-102", v: `crm-${V2}` },
			{ id: "r4", slug: "ao-khoac-3-103", v: "nhanh-1031" },
		]);
		// The backup is the database as it was.
		const backup = new Database(report.backup as string, { readonly: true });
		expect(
			backup.prepare("SELECT count(*) n FROM wishlist WHERE variant_id LIKE 'nhanh-%'").get(),
		).toEqual({ n: 5 });
		backup.close();

		const again = await applyCrmIdMap({
			dataDir: dir,
			map,
			apply: true,
			now: () => new Date("2026-11-27T02:00:00.000Z"),
		});
		expect(again.wishlist.changed + again.wishlist.merged).toBe(0);
		expect(again.reviews.changed).toBe(0);
		// Left as they were and counted again, never changed.
		expect(again.wishlist).toMatchObject({ unmatched: 1, skuMissing: 1 });
		expect(again.reviews).toMatchObject({ unmatched: 1, conflicts: 1 });
		// The original data dir was never touched.
		expect(rows(original, "SELECT count(*) n FROM wishlist WHERE variant_id LIKE 'nhanh-%'")).toEqual([{ n: 5 }]);
	});

	it("refuses a file that is not a version 1 map, or has any malformed entry", () => {
		const ok = { version: 1, ...map };
		expect(checkMap(ok)).toEqual(map);
		expect(checkMap({ ...ok, categories: { "7": P1 } })).toEqual(map);
		expect(() => checkMap({ variants: {} })).toThrow(/version 1/);
		for (const bad of [
			{ ...ok, version: 2 },
			{ ...ok, products: undefined },
			{ ...ok, variants: { a: V1 } },
			{ ...ok, variants: { "1011": "not-a-uuid" } },
			{ ...ok, productSlugs: { [P1]: "Có Dấu" } },
			{ ...ok, productSlugs: { [P1]: "x".repeat(121) } },
			{ ...ok, variantProducts: { [V1]: 7 } },
			// Task 215b: categories are optional, but checked when present.
			{ ...ok, categories: { "7": "not-a-uuid" } },
			{ ...ok, categories: { x: P1 } },
			{ ...ok, categories: null },
		])
			expect(() => checkMap(bad)).toThrow(/version 1/);
	});
	it("the backup is created 0600 (it holds customer data)", async () => {
		const dir = await dataDir();
		const report = await applyCrmIdMap({ dataDir: dir, map, apply: true });
		expect(statSync(report.backup as string).mode & 0o777).toBe(0o600);
	});
});
