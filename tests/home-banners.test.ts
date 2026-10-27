import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PublicProduct } from "../src/features/commerce/contracts";
import {
	type Banner,
	bannerListSchema,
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
});
