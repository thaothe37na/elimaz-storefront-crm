import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PublicProduct } from "../src/features/commerce/contracts";
import { campaignPath } from "../src/features/promotions/campaign-link";
import {
	type Banner,
	bannerListSchema,
	explainBanners,
	resolveBanners,
	until,
} from "../src/server/banners/rules";
import { bannerSnapshot, saveBanners } from "../src/server/banners/store";
import type { Campaign } from "../src/server/campaigns/store";

const product = (
	id: string,
	categoryId: string,
	price: number,
	extra: { sale?: number; sold?: number } = {},
) =>
	({
		id,
		slug: `sp-${id}`,
		name: `Sản phẩm ${id}`,
		categoryId,
		mediaStatus: "AVAILABLE",
		soldRecently: extra.sold,
		galleryByColor: { Đen: [{ url: `https://img/${id}.jpg`, alt: id }] },
		variants: [
			{
				id: `${id}-v`,
				color: "Đen",
				size: "M",
				unitPrice: price,
				...(extra.sale
					? { saleUnitPrice: extra.sale, saleKind: "campaign" as const }
					: {}),
			},
		],
	}) as unknown as PublicProduct;
const products = [
	product("a", "skirts", 500000, { sale: 400000, sold: 120 }),
	product("b", "skirts", 450000, { sale: 360000 }),
	product("c", "shirts", 399000, { sold: 300 }),
	product("d", "shirts", 399000),
];
const categories = [
	{ id: "skirts", name: "Chân váy nữ" },
	{ id: "shirts", name: "Sơ mi nữ" },
] as never;
// 31/10 Vietnam time all day.
const campaign: Campaign = {
	id: "8d7c2f0e-1111-4222-8333-944455556666",
	revision: 2,
	state: "enabled",
	name: "Chân váy cuối tuần",
	scope: "categories",
	targetIds: ["skirts"],
	percent: 20,
	startsAt: "2026-10-30T17:00:00.000Z",
	endsAt: "2026-10-31T17:00:00.000Z",
	allowCoupon: false,
	createdAt: "",
	updatedAt: "",
	createdBy: "",
	updatedBy: "",
} as Campaign;
const now = Date.parse("2026-10-31T05:00:00.000Z");
const banner = (patch: Partial<Banner>): Banner => ({
	id: "0f0e0d0c-0b0a-4908-8706-050403020100",
	enabled: true,
	kind: "new",
	kicker: "",
	title: "",
	cta: "",
	theme: "auto",
	productIds: [],
	alt: "",
	...patch,
});
const resolve = (banners: Banner[], campaigns = [campaign], at = now) =>
	resolveBanners(banners, {
		products,
		categories,
		campaigns: { revision: 1, campaigns },
		now: at,
	});

describe("home banners", () => {
	it("a campaign banner shows only its products at their campaign price, while it runs", () => {
		const b = banner({ kind: "campaign", campaignId: campaign.id });
		const [shown] = resolve([b]);
		expect(shown).toMatchObject({
			kicker: "Ưu đãi có hạn",
			badge: "−20%",
			note: "đến hết 31/10",
			title: ["Chân váy cuối tuần"],
			cta: "Mua ngay",
			href: "/san-pham?categoryId=skirts",
		});
		expect(shown.items.map((i) => [i.slug, i.price, i.compare])).toEqual([
			["sp-a", 400000, 500000],
			["sp-b", 360000, 450000],
		]);
		expect(resolve([b], [{ ...campaign, state: "paused" }])).toEqual([]);
		expect(resolve([b], [campaign], Date.parse(campaign.endsAt))).toEqual([]);
		expect(
			resolve([
				banner({
					kind: "campaign",
					campaignId: "8d7c2f0e-1111-4222-8333-000000000000",
				}),
			]),
		).toEqual([]);
	});
	it("trending lists best sellers first and hides without sales data", () => {
		const [shown] = resolve([banner({ kind: "trending" })]);
		expect(shown.items.map((i) => i.slug)).toEqual(["sp-c", "sp-a"]);
		expect(shown).toMatchObject({
			title: ["Top bán chạy"],
			note: "30 ngày qua",
			badge: "TOP 2",
			href: "/san-pham?sort=best-selling",
		});
		expect(
			resolveBanners([banner({ kind: "trending" })], {
				products: products.map((p) => ({ ...p, soldRecently: undefined })),
				categories,
				campaigns: { revision: 0, campaigns: [] },
				now,
			}),
		).toEqual([]);
	});
	it("picks models other than the flash sale's first, and still fills in from them when nothing else is left (owner 05/11)", () => {
		const avoidResolve = (b: Banner, avoid: string[]) =>
			resolveBanners([b], {
				products,
				categories,
				campaigns: { revision: 1, campaigns: [campaign] },
				now,
				avoid: new Set(avoid),
			})[0];
		// "Mẫu mới": a and b are in the flash sale → c and d come first, then a to make three.
		expect(
			avoidResolve(banner({ kind: "new" }), ["a", "b"]).items.map((i) => i.slug),
		).toEqual(["sp-c", "sp-d", "sp-a"]);
		// Trending: c is in the flash sale → a first, c still shown second (only two best sellers).
		expect(
			avoidResolve(banner({ kind: "trending" }), ["c"]).items.map((i) => i.slug),
		).toEqual(["sp-a", "sp-c"]);
		// A piece staff pinned stays first even when it is in the flash sale.
		expect(
			avoidResolve(banner({ kind: "new", productIds: ["a"] }), ["a"]).items.map(
				(i) => i.slug,
			),
		).toEqual(["sp-a", "sp-b", "sp-c"]);
		// Nothing to avoid: unchanged.
		expect(avoidResolve(banner({ kind: "new" }), []).items.map((i) => i.slug)).toEqual(
			resolve([banner({ kind: "new" })])[0].items.map((i) => i.slug),
		);
	});
	it("a model or colour with no price yet (0 ₫) never shows in a banner (owner 04/11)", () => {
		const unpriced = product("z", "shirts", 0);
		const mixed = product("m", "shirts", 0);
		mixed.variants.push({
			...mixed.variants[0],
			id: "m-v2",
			color: "Trắng",
			unitPrice: 350000,
		});
		const [shown] = resolveBanners(
			[banner({ kind: "new", productIds: ["z", "m"] })],
			{
				products: [unpriced, mixed, ...products],
				categories,
				campaigns: { revision: 0, campaigns: [] },
				now,
			},
		);
		expect(shown.items.map((i) => [i.slug, i.price])).not.toContainEqual([
			"sp-z",
			0,
		]);
		expect(shown.items.map((i) => i.slug)).not.toContain("sp-z");
		expect(shown.items[0]).toMatchObject({ slug: "sp-m", price: 350000 });
		expect(shown.items.every((i) => i.price > 0)).toBe(true);
	});
	it("staff text wins over the automatic text; schedule and switch are respected", () => {
		const [shown] = resolve([
			banner({
				kind: "category",
				categoryId: "shirts",
				kicker: "Bộ mới",
				title: "Sơ mi công sở, thanh lịch mỗi ngày",
				cta: "Xem ngay",
			}),
		]);
		expect(shown).toMatchObject({
			kicker: "Bộ mới",
			title: ["Sơ mi công sở,", "thanh lịch mỗi ngày"],
			cta: "Xem ngay",
			href: "/san-pham?categoryId=shirts",
		});
		expect(resolve([banner({ enabled: false })])).toEqual([]);
		expect(resolve([banner({ startsAt: "2026-11-01T00:00:00.000Z" })])).toEqual(
			[],
		);
		expect(resolve([banner({ endsAt: "2026-10-31T00:00:00.000Z" })])).toEqual(
			[],
		);
		expect(
			resolve([banner({ kind: "category", categoryId: "missing" })]),
		).toEqual([]);
	});
	it("a parent category banner (Áo nữ) shows its sub-categories' products", () => {
		const [shown] = resolveBanners(
			[banner({ kind: "category", categoryId: "tops" })],
			{
				products,
				categories: [
					{ id: "tops", name: "Áo nữ" },
					{ id: "shirts", name: "Sơ mi nữ", parentId: "tops" },
					{ id: "skirts", name: "Chân váy nữ" },
				] as never,
				campaigns: { revision: 1, campaigns: [campaign] },
				now,
			},
		);
		expect(shown).toMatchObject({ href: "/san-pham?categoryId=tops" });
		expect(JSON.stringify(shown)).toContain("sp-c");
		expect(JSON.stringify(shown)).not.toContain("sp-a");
	});
	it("validates the list and its limits", () => {
		const ok = { revision: 0, banners: [banner({})] };
		expect(bannerListSchema.safeParse(ok).success).toBe(true);
		for (const bad of [
			[banner({ kind: "campaign" })],
			[banner({ kind: "category" })],
			[banner({ title: "x".repeat(61) })],
			[banner({}), banner({})],
			[
				banner({
					startsAt: "2026-11-02T00:00:00.000Z",
					endsAt: "2026-11-01T00:00:00.000Z",
				}),
			],
		])
			expect(
				bannerListSchema.safeParse({ revision: 0, banners: bad }).success,
			).toBe(false);
		expect(until("2026-10-31T13:00:00.000Z")).toBe("đến 20:00 31/10");
	});
	it("stores one revisioned list and refuses a stale save", () => {
		const dir = mkdtempSync(join(tmpdir(), "banners-"));
		expect(bannerSnapshot(dir)).toEqual({ revision: 0, banners: null });
		const saved = saveBanners(
			dir,
			{ revision: 0, banners: [banner({})] },
			"staff",
		);
		expect(saved.revision).toBe(1);
		expect(bannerSnapshot(dir).banners).toHaveLength(1);
		expect(() =>
			saveBanners(dir, { revision: 0, banners: [] }, "staff"),
		).toThrow("REVISION_CONFLICT");
		expect(() =>
			saveBanners(dir, { revision: 1, banners: "x" }, "staff"),
		).toThrow("INVALID_INPUT");
		saveBanners(dir, { revision: 1, banners: [] }, "staff");
		expect(bannerSnapshot(dir)).toEqual({ revision: 2, banners: [] });
	});
	it("colours: auto by kind, or the staff choice; pinned products come first", () => {
		const [sale, trend, fresh] = resolve([
			banner({
				id: "11111111-1111-4111-8111-111111111111",
				kind: "campaign",
				campaignId: campaign.id,
			}),
			banner({ id: "22222222-2222-4222-8222-222222222222", kind: "trending" }),
			banner({
				id: "33333333-3333-4333-8333-333333333333",
				kind: "new",
				theme: "black",
				productIds: ["d", "c"],
			}),
		]);
		expect([sale.theme, trend.theme, fresh.theme]).toEqual([
			"red",
			"black",
			"black",
		]);
		expect(fresh.items.map((i) => i.slug)).toEqual(["sp-d", "sp-c", "sp-a"]);
		// A pinned product the campaign does not cover is ignored, never shown at a fake price.
		const [pinned] = resolve([
			banner({
				kind: "campaign",
				campaignId: campaign.id,
				productIds: ["c", "b"],
			}),
		]);
		expect(pinned.items.map((i) => i.slug)).toEqual(["sp-b", "sp-a"]);
	});
	it("says why a banner is hidden", () => {
		const ctx = {
			products,
			categories,
			campaigns: { revision: 1, campaigns: [campaign] },
			now,
		};
		const why = (b: Banner) => explainBanners([b], ctx)[0].hidden;
		expect(why(banner({ enabled: false }))).toBe("disabled");
		expect(why(banner({ startsAt: "2026-11-01T00:00:00.000Z" }))).toBe(
			"scheduled",
		);
		expect(why(banner({ endsAt: "2026-10-30T00:00:00.000Z" }))).toBe("expired");
		expect(
			why(
				banner({
					kind: "campaign",
					campaignId: "8d7c2f0e-1111-4222-8333-000000000000",
				}),
			),
		).toBe("campaign-missing");
		expect(
			explainBanners([banner({ kind: "campaign", campaignId: campaign.id })], {
				...ctx,
				campaigns: {
					revision: 1,
					campaigns: [{ ...campaign, state: "paused" }],
				},
			})[0].hidden,
		).toBe("campaign-not-running");
		expect(why(banner({ kind: "category", categoryId: "x" }))).toBe(
			"category-missing",
		);
		expect(
			explainBanners([banner({ kind: "trending" })], {
				...ctx,
				products: [],
			})[0].hidden,
		).toBe("no-products");
		expect(explainBanners([banner({ kind: "trending" })], ctx)[0].auto).toEqual(
			{
				kicker: "Xu hướng",
				title: "Top bán chạy",
				cta: "Xem bán chạy",
			},
		);
	});
});

describe("campaign banners link to the campaign's own page (owner 12/11)", () => {
	// Owner 12/11: the "Siêu sale 11/11 −50%" banner's "Mua ngay" opened every product (/san-pham), not the sale.
	const wide: Campaign[] = [
		{ ...campaign, name: "Siêu sale 11/11", scope: "all", targetIds: [] },
		{ ...campaign, name: "Sale hai nhóm", targetIds: ["skirts", "shirts"] },
		{
			...campaign,
			name: "Sale hai mẫu",
			scope: "products",
			targetIds: ["a", "b"],
		},
	];
	it.each(wide)("$name: the button opens the campaign page", (c) => {
		const [shown] = resolve(
			[banner({ kind: "campaign", campaignId: c.id })],
			[c],
		);
		expect(shown.href).toBe(campaignPath(c));
		expect(shown.href).not.toBe("/san-pham");
	});
	it.each(wide)("$name: an image banner linked to it opens the campaign page", (c) => {
		const [shown] = resolveBanners(
			[
				banner({
					kind: "image",
					image: { desktop: "a".repeat(32) },
					alt: "Siêu sale",
					link: { kind: "campaign", id: c.id },
				}),
			],
			{
				products,
				categories,
				campaigns: { revision: 1, campaigns: [c] },
				now,
				hasImage: () => true,
			},
		);
		expect(shown.href).toBe(campaignPath(c));
	});
	it("one category or one product still opens that category or product", () => {
		const [cat] = resolve([banner({ kind: "campaign", campaignId: campaign.id })]);
		expect(cat.href).toBe("/san-pham?categoryId=skirts");
		const one = { ...campaign, scope: "products" as const, targetIds: ["a"] };
		const [prod] = resolve([banner({ kind: "campaign", campaignId: one.id })], [one]);
		expect(prod.href).toBe("/san-pham/sp-a");
	});
});

describe("image banners (owner 29/10)", () => {
	const pic = "a".repeat(32),
		phone = "b".repeat(32);
	const img = (patch: Partial<Banner> = {}) =>
		banner({
			kind: "image",
			image: { desktop: pic, mobile: phone },
			alt: "Flash sale 11.11, giảm đến 50%",
			link: { kind: "campaign", id: campaign.id },
			...patch,
		});
	const ctx = (hasImage: (id: string) => boolean = () => true) => ({
		products,
		categories,
		campaigns: { revision: 1, campaigns: [campaign] },
		now,
		hasImage,
	});
	it("shows the designer's pictures as they are, linking to the target", () => {
		const [shown] = resolveBanners([img()], ctx());
		expect(shown.picture).toEqual({
			desktop: `/anh-banner/${pic}.webp`,
			desktopSmall: `/anh-banner/${pic}-s.webp`,
			mobile: `/anh-banner/${phone}-s.webp`,
			alt: "Flash sale 11.11, giảm đến 50%",
		});
		expect(shown.href).toBe("/san-pham?categoryId=skirts");
		expect(shown.items).toEqual([]);
		const href = (link: Banner["link"]) =>
			resolveBanners([img({ link })], ctx())[0]?.href;
		expect(href({ kind: "category", id: "shirts" })).toBe(
			"/san-pham?categoryId=shirts",
		);
		expect(href({ kind: "product", id: "c" })).toBe("/san-pham/sp-c");
		expect(href({ kind: "offers" })).toBe("/uu-dai");
		// No phone picture: phones get the small copy of the laptop one.
		expect(
			resolveBanners([img({ image: { desktop: pic } })], ctx())[0].picture
				?.mobile,
		).toBe(`/anh-banner/${pic}-s.webp`);
	});
	it("hides itself when its picture or its target is gone, or outside its time", () => {
		const why = (b: Banner, has?: (id: string) => boolean) =>
			explainBanners([b], ctx(has))[0].hidden;
		expect(why(img(), (id) => id !== phone)).toBe("image-missing");
		expect(why(img({ link: { kind: "product", id: "zz" } }))).toBe(
			"product-missing",
		);
		expect(why(img({ link: { kind: "category", id: "zz" } }))).toBe(
			"category-missing",
		);
		expect(
			explainBanners([img()], {
				...ctx(),
				campaigns: {
					revision: 1,
					campaigns: [{ ...campaign, state: "paused" }],
				},
			})[0].hidden,
		).toBe("campaign-not-running");
		expect(why(img({ endsAt: "2026-10-30T00:00:00.000Z" }))).toBe("expired");
		expect(why(img({ enabled: false }))).toBe("disabled");
	});
	it("needs a picture, a description and a target to be saved", () => {
		const list = (b: Banner) =>
			bannerListSchema.safeParse({ revision: 0, banners: [b] }).success;
		expect(list(img())).toBe(true);
		expect(list(img({ alt: "" }))).toBe(false);
		expect(list(img({ image: undefined }))).toBe(false);
		expect(list(img({ link: { kind: "product" } }))).toBe(false);
		expect(list(img({ link: { kind: "offers" } }))).toBe(true);
		expect(list(img({ image: { desktop: "../../etc/passwd" } }))).toBe(false);
	});
});
