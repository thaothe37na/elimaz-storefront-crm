// Task 215 (M5-32): old Nhanh product URLs answer 301 to the CRM product page in CRM mode; anything else goes on.
import { utimesSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "../../proxy";
import {
	legacyCategorySearch,
	legacyProductPath,
	loadLegacyCategoryMap,
	loadLegacyIdMap,
	movedCategorySearch,
	movedProductPath,
	parseLegacyCategoryMap,
	parseLegacyIdMap,
} from "./legacy-redirect";

const P1 = "00000000-0000-4000-8001-000000000001";
const P2 = "00000000-0000-4000-8001-000000000002";
const P3 = "00000000-0000-4000-8001-000000000003";
const C1 = "00000000-0000-4000-8003-000000000001";
const C2 = "00000000-0000-4000-8003-000000000002";
// As scripts/crm-id-map.ts writes it: Nhanh 101 and 150 matched; 103 not; 104 matched but its slug is shared (no hint).
const file = {
	version: 1,
	products: { "101": P1, "150": P2, "104": P3, "105": "not-a-uuid" },
	nhanhSlugs: {
		"101": "ea26-101-sm-dai-tay-101",
		"103": "ao-khoac-3-103",
		"104": "ao-104",
		"105": "vay-105",
		"150": "vay-cong-so-150",
	},
	productSlugs: {
		[P1]: "so-mi-dai-tay-ea26-101",
		[P2]: "vay-cong-so-ea26-150",
	},
	// Task 215b: Nhanh 7 "Áo" and its sub-category 12 "Áo > Áo sơ mi" matched; "13" is not a uuid (dropped).
	categories: { "7": C1, "12": C2, "13": "not-a-uuid", x: C1 },
};
const map = parseLegacyIdMap(file);

afterEach(() => vi.unstubAllEnvs());

describe("legacyProductPath", () => {
	it("an old Nhanh URL → the CRM product page", () => {
		expect(legacyProductPath("/san-pham/ea26-101-sm-dai-tay-101", map)).toBe(
			"/san-pham/so-mi-dai-tay-ea26-101",
		);
		expect(legacyProductPath("/san-pham/vay-cong-so-150/", map)).toBe(
			"/san-pham/vay-cong-so-ea26-150",
		);
	});
	it("exact old slugs only: a CRM slug ending in digits, another name with the same id, unknown → null", () => {
		// A CRM product page that went 404 (discontinued) is never taken for Nhanh model 150.
		expect(legacyProductPath("/san-pham/dam-xoe-ea26-150", map)).toBeNull();
		expect(legacyProductPath("/san-pham/ao-0150", map)).toBeNull();
		expect(legacyProductPath("/san-pham/ao-khoac-3-103", map)).toBeNull(); // not matched
		expect(legacyProductPath("/san-pham/ao-104", map)).toBeNull(); // no slug hint
		expect(legacyProductPath("/san-pham/vay-105", map)).toBeNull(); // bad CRM id
		expect(legacyProductPath("/san-pham/ao-la-999", map)).toBeNull();
		expect(legacyProductPath("/san-pham/ao-%E0%A4%A", map)).toBeNull(); // bad escape
		expect(
			legacyProductPath("/san-pham/so-mi-dai-tay-ea26-101", map),
		).toBeNull(); // the new page itself
		expect(
			legacyProductPath("/san-pham/x/ea26-101-sm-dai-tay-101", map),
		).toBeNull();
		expect(
			legacyProductPath("/uu-dai/ea26-101-sm-dai-tay-101", map),
		).toBeNull();
		expect(
			legacyProductPath("/san-pham/ea26-101-sm-dai-tay-101", null),
		).toBeNull();
	});
	it("keeps only well-formed entries; not a version 1 file → null", () => {
		expect([...(map ?? new Map())]).toEqual([
			["ea26-101-sm-dai-tay-101", "so-mi-dai-tay-ea26-101"],
			["vay-cong-so-150", "vay-cong-so-ea26-150"],
		]);
		expect(parseLegacyIdMap({ ...file, version: 2 })).toBeNull();
		expect(parseLegacyIdMap(null)).toBeNull();
		expect(
			parseLegacyIdMap({
				...file,
				productSlugs: { [P1]: "Bad Slug", [P2]: "vay-cong-so-150" },
			})?.size,
		).toBe(0);
	});
});

async function mapDir() {
	const dir = await mkdtemp(join(tmpdir(), "elimaz-legacy-"));
	writeFileSync(join(dir, "crm-id-map.json"), JSON.stringify(file));
	return dir;
}

describe("movedProductPath", () => {
	it("only in CRM mode, with the map in the data dir or CRM_ID_MAP_FILE", async () => {
		const dir = await mapDir();
		const crm = { COMMERCE_SOURCE: "crm", FIXTURE_DATA_DIR: dir };
		expect(movedProductPath("/san-pham/ea26-101-sm-dai-tay-101", crm)).toBe(
			"/san-pham/so-mi-dai-tay-ea26-101",
		);
		for (const env of [
			{ COMMERCE_MODE: "nhanh", FIXTURE_DATA_DIR: dir },
			{ COMMERCE_SOURCE: "nhanh", FIXTURE_DATA_DIR: dir },
			{ FIXTURE_DATA_DIR: dir },
		])
			expect(
				movedProductPath("/san-pham/ea26-101-sm-dai-tay-101", env),
			).toBeNull();
		const other = await mkdtemp(join(tmpdir(), "elimaz-legacy-file-"));
		const named = join(other, "map.json");
		writeFileSync(
			named,
			JSON.stringify({ ...file, nhanhSlugs: { "101": "ao-cu-101" } }),
		);
		expect(
			movedProductPath("/san-pham/ao-cu-101", {
				...crm,
				CRM_ID_MAP_FILE: named,
			}),
		).toBe("/san-pham/so-mi-dai-tay-ea26-101");
		const empty = await mkdtemp(join(tmpdir(), "elimaz-legacy-none-"));
		expect(
			movedProductPath("/san-pham/ea26-101-sm-dai-tay-101", {
				COMMERCE_SOURCE: "crm",
				FIXTURE_DATA_DIR: empty,
			}),
		).toBeNull();
	});
	it("an unreadable file means no redirects, and is read again once fixed", async () => {
		const dir = await mkdtemp(join(tmpdir(), "elimaz-legacy-bad-"));
		const f = join(dir, "crm-id-map.json");
		writeFileSync(f, "{not json");
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		expect(loadLegacyIdMap({ FIXTURE_DATA_DIR: dir })).toBeNull();
		writeFileSync(f, JSON.stringify(file));
		utimesSync(f, new Date(), new Date(Date.now() + 5_000));
		expect(loadLegacyIdMap({ FIXTURE_DATA_DIR: dir })?.size).toBe(2);
		expect(warn).toHaveBeenCalledTimes(1);
		warn.mockRestore();
	});
});

describe("src/proxy.ts", () => {
	it("CRM mode: an old URL answers 301 with the query kept", async () => {
		vi.stubEnv("COMMERCE_SOURCE", "crm");
		vi.stubEnv("FIXTURE_DATA_DIR", await mapDir());
		const r = proxy(
			new NextRequest(
				"https://elimaz.com.vn/san-pham/ea26-101-sm-dai-tay-101?mau=Xanh%20than&utm_source=zalo",
			),
		);
		expect(r.status).toBe(301);
		expect(r.headers.get("location")).toBe(
			"https://elimaz.com.vn/san-pham/so-mi-dai-tay-ea26-101?mau=Xanh%20than&utm_source=zalo",
		);
	});
	it("an unknown URL, or Nhanh mode, goes on to the page (404 there when nothing is found)", async () => {
		const dir = await mapDir();
		vi.stubEnv("COMMERCE_SOURCE", "crm");
		vi.stubEnv("FIXTURE_DATA_DIR", dir);
		const unknown = proxy(
			new NextRequest("https://elimaz.com.vn/san-pham/dam-xoe-ea26-150"),
		);
		expect(unknown.status).toBe(200);
		expect(unknown.headers.get("location")).toBeNull();
		vi.stubEnv("COMMERCE_SOURCE", "nhanh");
		const nhanh = proxy(
			new NextRequest("https://elimaz.com.vn/san-pham/ea26-101-sm-dai-tay-101"),
		);
		expect(nhanh.status).toBe(200);
		expect(nhanh.headers.get("location")).toBeNull();
	});
});

// Task 215b: old category listings "/san-pham?categoryId=nhanh-cat-<id>".
const cats = parseLegacyCategoryMap(file);
const q = (s: string) => new URLSearchParams(s);

describe("legacyCategorySearch", () => {
	it("a matched category and sub-category → the CRM category, other filters kept in order", () => {
		expect(
			legacyCategorySearch(
				"/san-pham",
				q("categoryId=nhanh-cat-7"),
				cats,
			)?.toString(),
		).toBe(`categoryId=crm-cat-${C1}`);
		expect(
			legacyCategorySearch(
				"/san-pham",
				q(
					"sort=price-asc&categoryId=nhanh-cat-12&color=%C4%90en%2CTr%E1%BA%AFng&tt.chat-lieu=linen&utm_source=zalo",
				),
				cats,
			)?.toString(),
		).toBe(
			`sort=price-asc&categoryId=crm-cat-${C2}&color=%C4%90en%2CTr%E1%BA%AFng&tt.chat-lieu=linen&utm_source=zalo`,
		);
		expect(
			legacyCategorySearch(
				"/san-pham/",
				q("categoryId=nhanh-cat-7"),
				cats,
			)?.get("categoryId"),
		).toBe(`crm-cat-${C1}`);
	});
	it("not matched, not Nhanh, several or no categoryId, another page → null (goes on as today)", () => {
		for (const s of [
			"categoryId=nhanh-cat-99", // not matched (deleted, name clash): today's "removed category" page
			"categoryId=nhanh-cat-13", // bad CRM id in the file
			`categoryId=crm-cat-${C1}`, // the new URL itself: never moved again (no loop)
			"categoryId=nhanh-cat-0", // Nhanh's "no category"
			"categoryId=nhanh-cat-7x",
			"categoryId=nhanh-cat-7&categoryId=nhanh-cat-12",
			"sort=newest",
			"",
		])
			expect(legacyCategorySearch("/san-pham", q(s), cats)).toBeNull();
		expect(
			legacyCategorySearch("/tim-kiem", q("categoryId=nhanh-cat-7"), cats),
		).toBeNull();
		expect(
			legacyCategorySearch("/san-pham/ao-7", q("categoryId=nhanh-cat-7"), cats),
		).toBeNull();
		expect(
			legacyCategorySearch("/san-pham", q("categoryId=nhanh-cat-7"), null),
		).toBeNull();
	});
	it("keeps only well-formed entries; a map without categories still moves products", () => {
		expect([...(cats ?? new Map())]).toEqual([
			["7", C1],
			["12", C2],
		]);
		const { categories: _, ...older } = file;
		expect(parseLegacyCategoryMap(older)?.size).toBe(0);
		expect(parseLegacyIdMap(older)?.size).toBe(2);
		expect(parseLegacyCategoryMap({ ...file, version: 2 })).toBeNull();
	});
});

describe("movedCategorySearch", () => {
	it("only in CRM mode", async () => {
		const dir = await mapDir();
		expect(
			movedCategorySearch("/san-pham", q("categoryId=nhanh-cat-7"), {
				COMMERCE_SOURCE: "crm",
				FIXTURE_DATA_DIR: dir,
			})?.toString(),
		).toBe(`categoryId=crm-cat-${C1}`);
		expect(loadLegacyCategoryMap({ FIXTURE_DATA_DIR: dir })?.size).toBe(2);
		for (const env of [
			{ COMMERCE_MODE: "nhanh", FIXTURE_DATA_DIR: dir },
			{ COMMERCE_SOURCE: "nhanh", FIXTURE_DATA_DIR: dir },
			{ FIXTURE_DATA_DIR: dir },
		])
			expect(
				movedCategorySearch("/san-pham", q("categoryId=nhanh-cat-7"), env),
			).toBeNull();
	});
});

describe("src/proxy.ts, category listings", () => {
	it("CRM mode: an old category URL answers 301, filters kept; the new URL goes on (no loop)", async () => {
		vi.stubEnv("COMMERCE_SOURCE", "crm");
		vi.stubEnv("FIXTURE_DATA_DIR", await mapDir());
		const r = proxy(
			new NextRequest(
				"https://elimaz.com.vn/san-pham?categoryId=nhanh-cat-12&variantSize=M%2CL&minPrice=200000&cursor=abc",
			),
		);
		expect(r.status).toBe(301);
		expect(r.headers.get("location")).toBe(
			`https://elimaz.com.vn/san-pham?categoryId=crm-cat-${C2}&variantSize=M%2CL&minPrice=200000&cursor=abc`,
		);
		const next = proxy(new NextRequest(r.headers.get("location") ?? ""));
		expect(next.status).toBe(200);
		expect(next.headers.get("location")).toBeNull();
		const unknown = proxy(
			new NextRequest("https://elimaz.com.vn/san-pham?categoryId=nhanh-cat-99"),
		);
		expect(unknown.status).toBe(200);
		expect(unknown.headers.get("location")).toBeNull();
	});
	it("Nhanh mode: the old category URL is the live one (no redirect)", async () => {
		vi.stubEnv("COMMERCE_SOURCE", "nhanh");
		vi.stubEnv("FIXTURE_DATA_DIR", await mapDir());
		const r = proxy(
			new NextRequest("https://elimaz.com.vn/san-pham?categoryId=nhanh-cat-7"),
		);
		expect(r.status).toBe(200);
		expect(r.headers.get("location")).toBeNull();
	});
});
