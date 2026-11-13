import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PublicProduct } from "../src/features/commerce/contracts";
import {
	autoTitle,
	explainLooks,
	type Look,
	lookListSchema,
	modelLine,
	resolveLooks,
} from "../src/server/looks/rules";
import { lookSnapshot, saveLooks } from "../src/server/looks/store";

const product = (
	id: string,
	name: string,
	categoryId: string,
	stock: Record<string, number> = { "Trắng/S": 2, "Trắng/M": 0, "Đen/M": 1 },
) =>
	({
		id,
		slug: `sp-${id}`,
		name,
		categoryId,
		mediaStatus: "AVAILABLE",
		galleryByColor: {
			Trắng: [
				{ url: `https://img/${id}-trang-0.jpg`, alt: name },
				{ url: `https://img/${id}-trang-1.jpg`, alt: name },
			],
			Đen: [{ url: `https://img/${id}-den-0.jpg`, alt: name }],
		},
		variants: Object.entries(stock).map(([key, available]) => {
			const [color, size] = key.split("/");
			return {
				id: `${id}-${color}-${size}`,
				color,
				size,
				unitPrice: 399000,
				available,
			};
		}),
	}) as unknown as PublicProduct;
const shirt = product("1", "Sơ mi dài tay nhún vai", "shirts");
const pants = product("2", "Quần suông", "pants");
const shirt2 = product("3", "Sơ mi cổ sen", "shirts");
const soldOut = product("4", "Chân váy chữ A", "skirts", {
	"Đen/S": 0,
	"Đen/M": 0,
});
const products = [shirt, pants, shirt2, soldOut];
const categories = [
	{ id: "shirts", name: "Sơ mi nữ" },
	{ id: "pants", name: "Quần dài nữ" },
	{ id: "skirts", name: "Chân váy nữ" },
] as never;
const now = Date.parse("2026-10-29T05:00:00.000Z");
const look = (patch: Partial<Look> = {}): Look => ({
	id: "5f0c2c1e-1111-4222-8333-944455556666",
	enabled: true,
	name: "Đi làm ngày thường",
	title: "",
	headline: "",
	story: "",
	items: [
		{ productId: "1", color: "Trắng", x: 50, y: 32 },
		{ productId: "2", color: "", x: 48, y: 66 },
	],
	photo: "https://img/2-trang-1.jpg",
	categoryIds: [],
	modelSize: "",
	...patch,
});
const ctx = { products, categories, now };

describe("looks off the home (owner 13/11)", () => {
	it("a look switched off still shows by its own link, but not on the home", () => {
		const off = look({ enabled: false });
		expect(resolveLooks([off], ctx)).toEqual([]);
		const [byLink] = explainLooks([off], ctx, { ignoreEnabled: true });
		expect(byLink.shown?.id).toBe(off.id);
		// Out of its dates or with a sold-out piece it stays hidden even by link.
		const [ended] = explainLooks(
			[look({ enabled: false, endsAt: "2026-10-01T00:00:00.000Z" })],
			ctx,
			{ ignoreEnabled: true },
		);
		expect(ended.hidden).toBe("expired");
		const [gone] = explainLooks(
			[
				look({
					enabled: false,
					items: [{ productId: "4", color: "", x: 1, y: 1 }],
				}),
			],
			ctx,
			{ ignoreEnabled: true },
		);
		expect(gone.hidden).toBe("sold-out");
	});
});

describe("home looks (Hôm nay mặc gì?)", () => {
	it("shows the pieces with live products, the colour in the photo and the dots", () => {
		const [shown] = resolveLooks([look()], ctx);
		expect(shown.items.map((i) => [i.product.id, i.color, i.x, i.y])).toEqual([
			["1", "Trắng", 50, 32],
			// Blank colour: the first colour with stock.
			["2", "Trắng", 48, 66],
		]);
		expect(shown.photo.url).toBe("https://img/2-trang-1.jpg");
		expect(shown.title).toBe("Sơ mi dài tay nhún vai, quần suông");
	});
	it("'Bán chạy cho dịp này': the occasion's best sellers, most sold first, hidden under 4 (owner 04/11)", () => {
		const sold = (p: PublicProduct, n: number) =>
			({ ...p, soldRecently: n }) as PublicProduct;
		const unpriced = sold(product("5", "Áo chưa có giá", "shirts"), 99);
		for (const v of unpriced.variants) v.unitPrice = 0;
		const sellers = [
			sold(product("a", "a", "shirts"), 3),
			sold(product("b", "b", "pants"), 9),
			sold(product("c", "c", "shirts"), 5),
			sold(product("d", "d", "pants"), 1),
			product("e", "never sold", "shirts"),
			sold(product("f", "other category", "skirts"), 50),
		];
		const [shown] = resolveLooks([look()], {
			...ctx,
			products: [
				sold(shirt, 40),
				sold(pants, 40),
				...products.slice(2),
				unpriced,
				...sellers,
			],
		});
		// Pieces of the look, unpriced, unsold and other categories stay out; the rest by sales.
		expect(shown.more.map((p) => p.id)).toEqual(["b", "c", "a", "d"]);
		// Fewer than 4 best sellers: no row at all, nothing filled in from elsewhere.
		const [few] = resolveLooks([look()], {
			...ctx,
			products: [...products, ...sellers.slice(0, 2), sellers[5]],
		});
		expect(few.more).toEqual([]);
	});
	it("hides itself, with the reason, when a piece stops selling or sells out, or the photo is gone", () => {
		const reasons = explainLooks(
			[
				look({ enabled: false }),
				look({ items: [{ productId: "9", color: "", x: 1, y: 1 }] }),
				look({
					items: [{ productId: "4", color: "Đen", x: 1, y: 1 }],
					photo: "https://img/4-den-0.jpg",
				}),
				look({ photo: "https://img/elsewhere.jpg" }),
				look({ startsAt: "2026-11-01T00:00:00.000Z" }),
				look({ endsAt: "2026-10-28T00:00:00.000Z" }),
			],
			ctx,
		).map((e) => [e.hidden, e.productId]);
		expect(reasons).toEqual([
			["disabled", undefined],
			["product-missing", "9"],
			["sold-out", "4"],
			["photo-missing", undefined],
			["scheduled", undefined],
			["expired", undefined],
		]);
	});
	it("staff headline and model line", () => {
		const [shown] = resolveLooks(
			[look({ title: "Gọn gàng cả ngày", modelHeight: 162, modelSize: "S" })],
			ctx,
		);
		expect(shown.title).toBe("Gọn gàng cả ngày");
		expect(shown.model).toBe("Mẫu 1m62 · size S");
		expect(modelLine(160)).toBe("Mẫu 1m60");
		expect(modelLine(undefined, "M")).toBe("Mẫu mặc size M");
		expect(modelLine()).toBeUndefined();
		expect(autoTitle([shirt])).toBe("Sơ mi dài tay nhún vai");
	});
	it("validates the list: 1–3 different pieces, at most 6 looks on the home, unique ids, a sane schedule", () => {
		const ok = (looks: unknown[]) =>
			lookListSchema.safeParse({ revision: 0, looks }).success;
		expect(ok([look()])).toBe(true);
		expect(ok([look({ items: [] })])).toBe(false);
		expect(
			ok([
				look({
					items: [1, 2, 3, 4].map((i) => ({
						productId: String(i),
						color: "",
						x: 1,
						y: 1,
					})),
				}),
			]),
		).toBe(false);
		expect(
			ok([
				look({
					items: [
						{ productId: "1", color: "", x: 1, y: 1 },
						{ productId: "1", color: "", x: 2, y: 2 },
					],
				}),
			]),
		).toBe(false);
		expect(
			ok([look({ items: [{ productId: "1", color: "", x: 120, y: 1 }] })]),
		).toBe(false);
		expect(ok([look(), look()])).toBe(false);
		expect(
			ok([
				look({
					startsAt: "2026-11-02T00:00:00.000Z",
					endsAt: "2026-11-01T00:00:00.000Z",
				}),
			]),
		).toBe(false);
		expect(
			ok(
				Array.from({ length: 7 }, (_, i) =>
					look({ id: `5f0c2c1e-1111-4222-8333-94445555666${i}` }),
				),
			),
		).toBe(false);
		// Owner 13/11: a library of looks, any number, as long as at most 6 are switched on for the home.
		const many = Array.from({ length: 40 }, (_, i) =>
			look({
				id: `5f0c2c1e-1111-4222-8333-${String(i).padStart(12, "0")}`,
				enabled: i < 6,
			}),
		);
		expect(ok(many)).toBe(true);
		expect(
			ok(many.map((l, i) => (i === 6 ? { ...l, enabled: true } : l))),
		).toBe(false);
	});
	it("stores one revisioned list and refuses a stale save", () => {
		const dir = mkdtempSync(join(tmpdir(), "looks-"));
		expect(lookSnapshot(dir)).toEqual({ revision: 0, looks: null });
		const saved = saveLooks(
			dir,
			{ revision: 0, looks: [look()] },
			"staff@elimaz.test",
		);
		expect(saved.revision).toBe(1);
		expect(lookSnapshot(dir).looks?.[0].name).toBe("Đi làm ngày thường");
		expect(() =>
			saveLooks(dir, { revision: 0, looks: [] }, "other@elimaz.test"),
		).toThrow("REVISION_CONFLICT");
		expect(
			saveLooks(dir, { revision: 1, looks: [] }, "staff@elimaz.test").revision,
		).toBe(2);
	});
});
