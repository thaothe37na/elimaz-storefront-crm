import { describe, expect, it } from "vitest";
import {
	categoryScope,
	categoryTree,
	upcomingTopLevel,
} from "../src/features/catalog/category-tree";
import {
	collectionRows,
	collectionRules,
} from "../src/features/catalog/collections";
import { catalogFiltersFromSearch } from "../src/features/catalog/filters";
import { clearanceProductIds } from "../src/server/campaigns/rules";
import type { Campaign } from "../src/server/campaigns/store";

const DAY = 86_400_000;
const now = Date.parse("2026-10-29T12:00:00Z");
const rules = { newDays: 7, newMin: 3, bestMax: 2 };
const row = (
	id: string,
	daysAgo: number,
	sold = 0,
	available = 1,
	sale?: number,
) => ({
	id,
	listedAt: new Date(now - daysAgo * DAY).toISOString(),
	soldRecently: sold,
	variants: [
		{ available, ...(sale !== undefined ? { saleUnitPrice: sale } : {}) },
	],
});
const context = { now, rules, clearanceIds: new Set<string>() };

describe("menu: Nhanh parent categories", () => {
	const categories = [
		{ id: "ao", name: "Áo nữ" },
		{ id: "so-mi", name: "Sơ mi nữ", parentId: "ao" },
		{ id: "polo", name: "Polo", parentId: "ao" },
		{ id: "set", name: "Set bộ" },
		{ id: "lost", name: "Đầm", parentId: "gone" },
	];
	it("top-level categories keep Nhanh's order and carry their sub-categories", () => {
		expect(
			categoryTree(categories).map((c) => [
				c.name,
				c.children.map((x) => x.name),
			]),
		).toEqual([
			["Áo nữ", ["Sơ mi nữ", "Polo"]],
			["Set bộ", []],
			// Its parent is not listed (no products, deleted): shown at the top level rather than lost.
			["Đầm", []],
		]);
	});
	it("menus show every Nhanh sub-category: one with nothing on sale yet is marked Sắp ra mắt", () => {
		const live = [
			{ id: "quan", name: "Quần nữ" },
			{ id: "dai", name: "Quần dài nữ", parentId: "quan" },
		];
		const upcoming = [
			{ id: "short", name: "Quần short nữ", parentId: "quan" },
			{ id: "lot", name: "Đồ lót nữ" },
		];
		expect(categoryTree(live, upcoming)[0].children).toEqual([
			{ id: "dai", name: "Quần dài nữ", parentId: "quan" },
			{ id: "short", name: "Quần short nữ", parentId: "quan", soon: true },
		]);
		// Shown under its parent, so the "Sắp ra mắt" list keeps only the rest.
		expect(upcomingTopLevel(live, upcoming).map((c) => c.name)).toEqual([
			"Đồ lót nữ",
		]);
	});
	it("a parent's page lists its sub-categories' models; a sub-category only its own", () => {
		expect([...categoryScope(categories, "ao")]).toEqual([
			"ao",
			"so-mi",
			"polo",
		]);
		expect([...categoryScope(categories, "so-mi")]).toEqual(["so-mi"]);
	});
});

describe("lists the site fills by itself", () => {
	it("Sản phẩm mới: created in Nhanh within 7 days, newest first", () => {
		const rows = [
			row("old", 30),
			row("a", 1),
			row("b", 6),
			row("c", 3),
			row("d", 2),
		];
		expect(collectionRows("moi", rows, context).map((p) => p.id)).toEqual([
			"a",
			"d",
			"c",
			"b",
		]);
	});
	it("Sản phẩm mới: a quiet week still shows the newest few, never an empty page", () => {
		const rows = [row("x", 40), row("y", 20), row("z", 2), row("w", 90)];
		expect(collectionRows("moi", rows, context).map((p) => p.id)).toEqual([
			"z",
			"y",
			"x",
		]);
	});
	it("Dành cho bạn: best sellers of 30 days that are in stock, at most the set number", () => {
		const rows = [
			row("slow", 50, 1),
			row("top", 50, 9),
			row("gone", 50, 20, 0),
			row("never", 1, 0),
			row("second", 50, 5),
		];
		expect(
			collectionRows("danh-cho-ban", rows, context).map((p) => p.id),
		).toEqual(["top", "second"]);
	});
	it("Siêu ưu đãi: only models of a running clearance campaign that carry its sale price", () => {
		const rows = [
			row("cut", 90, 0, 1, 199000),
			row("cut-no-price", 90),
			row("other", 9, 0, 1, 299000),
		];
		expect(
			collectionRows("sieu-uu-dai", rows, {
				...context,
				clearanceIds: new Set(["cut", "cut-no-price"]),
			}).map((p) => p.id),
		).toEqual(["cut"]);
	});
	it("Flash Sale: models on a running sale that is not clearance (those are Siêu ưu đãi)", () => {
		const rows = [
			row("cut", 90, 0, 1, 199000),
			row("sale", 9, 0, 1, 299000),
			row("full-price", 9),
		];
		expect(
			collectionRows("flash-sale", rows, {
				...context,
				clearanceIds: new Set(["cut"]),
			}).map((p) => p.id),
		).toEqual(["sale"]);
	});
	it("the number of new days comes from CATALOG_NEW_DAYS (default 7, bad values ignored)", () => {
		expect(collectionRules({}).newDays).toBe(7);
		expect(collectionRules({ CATALOG_NEW_DAYS: "10" }).newDays).toBe(10);
		expect(collectionRules({ CATALOG_NEW_DAYS: "0" }).newDays).toBe(7);
		expect(collectionRules({ CATALOG_NEW_DAYS: "abc" }).newDays).toBe(7);
	});
	it("the list is a catalogue filter in the URL; unknown lists are refused", () => {
		expect(
			catalogFiltersFromSearch(new URLSearchParams("collection=moi")),
		).toEqual({ collection: "moi" });
		expect(() =>
			catalogFiltersFromSearch(new URLSearchParams("collection=khac")),
		).toThrow();
	});
});

describe("Siêu ưu đãi = campaigns ticked 'Hàng cắt mã'", () => {
	const campaign = (over: Partial<Campaign>): Campaign => ({
		id: "c1",
		revision: 1,
		name: "Xả hàng",
		scope: "products",
		targetIds: ["p1"],
		percent: 30,
		startsAt: "2026-10-28T00:00:00.000Z",
		endsAt: "2026-11-30T00:00:00.000Z",
		allowCoupon: false,
		clearance: true,
		state: "enabled",
		createdAt: "",
		updatedAt: "",
		createdBy: "",
		updatedBy: "",
		...over,
	});
	const products = [
		{ id: "p1", categoryId: "skirts" },
		{ id: "p2", categoryId: "skirts" },
		{ id: "p3", categoryId: "shirts" },
	];
	const ids = (campaigns: Campaign[]) => [
		...clearanceProductIds({ revision: 1, campaigns }, products, now),
	];
	it("covers the campaign's products or categories while it runs", () => {
		expect(ids([campaign({})])).toEqual(["p1"]);
		expect(
			ids([campaign({ scope: "categories", targetIds: ["skirts"] })]),
		).toEqual(["p1", "p2"]);
	});
	it("ordinary sales, campaigns saved before the tick, paused, future and ended ones are not clearance", () => {
		expect(ids([campaign({ clearance: false })])).toEqual([]);
		expect(ids([campaign({ clearance: undefined })])).toEqual([]);
		expect(ids([campaign({ state: "paused" })])).toEqual([]);
		expect(ids([campaign({ startsAt: "2026-11-01T00:00:00.000Z" })])).toEqual(
			[],
		);
		expect(ids([campaign({ endsAt: "2026-10-29T00:00:00.000Z" })])).toEqual([]);
	});
});
