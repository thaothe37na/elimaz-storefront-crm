// Home banners and looks from the CRM (Task 464, M5-52), against the fake CRM: local copies of webHomeBanners and
// webHomeLooks (ETag, 60 s), the same resolver as before builds the blocks from the live catalogue, the CRM down →
// the copies keep serving, a look not on the home still opens by its link, hidden home looks are still told on
// Telegram, admin banner and look writes answer 410 moved_to_crm. [KM04]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	categoryId,
	crmProduct,
	FILES,
	imageOf,
	productId,
	sampleLocations,
	sampleTaxonomy,
} from "../../../tests/support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { lookPath } from "../../features/looks/look-link";
import { ADMIN_COOKIE, hashPassword, issueSession } from "../admin/auth";
import { createAdminHandler } from "../admin/http";
import { saveBanners } from "../banners/store";
import { CommerceError, createCommerce } from "../commerce/service";
import { saveLooks } from "../looks/store";
import { createCatalogSync } from "./catalog-sync";
import { type CrmSchemas, createCrmClient } from "./client";
import {
	CONTENT_EVERY_MS,
	contentState,
	createCrmContent,
	toWebsiteBanner,
	toWebsiteLook,
} from "./content";
import { CRM_CATEGORY_PREFIX, CRM_MODEL_PREFIX } from "./mapping";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

const sent = vi.hoisted(() => [] as string[]);
vi.mock("../notify/telegram", () => ({
	notifyStaff: (text: string) => {
		sent.push(text);
		return Promise.resolve(true);
	},
}));

type WebBanner = CrmSchemas["WebHomeBanner"];
type WebLook = CrmSchemas["WebLook"];
const HOUR = 3600_000;
const M = (n: number) => CRM_MODEL_PREFIX + productId(n);
const id = (kind: string, n: number) =>
	`${kind}0000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const bannerId = (n: number) => id("b", n);
/** Look ids differ in their first 8 hex (the link key). */
const lookId = (n: number) =>
	`${n.toString(16).padStart(8, "0")}-0000-4000-8000-00000000000c`;
const CAMPAIGN = "0193a5b0-0000-7000-8000-00000000000a";

function banner(
	n: number,
	o: Partial<WebBanner & { enabled: boolean }> = {},
): WebBanner & {
	enabled: boolean;
} {
	return {
		id: bannerId(n),
		kind: "new",
		kicker: "",
		title: `Banner ${n}`,
		cta: "",
		theme: "auto",
		productIds: [],
		enabled: true,
		...o,
	};
}
const pic = (name: string): NonNullable<WebBanner["picture"]> => ({
	desktop: `${FILES}/${name}-2400.webp`,
	desktopSmall: `${FILES}/${name}-1200.webp`,
	mobile: `${FILES}/${name}-m-1200.webp`,
	alt: "Flash sale 11.11",
});
function look(n: number, o: Partial<WebLook> = {}): WebLook {
	const lid = lookId(n);
	return {
		id: lid,
		linkKey: lid.slice(0, 8),
		slug: `di-lam-${n}`,
		name: `Đi làm ${n}`,
		title: "Váy công sở 1, váy công sở 2",
		headline: "Sáng thứ Hai, họp quan trọng",
		model: "Mẫu 1m62 · size S",
		photo: {
			fileId: id("f", n),
			alt: `Đi làm ${n}: …`,
			variants: imageOf(0, "p1").variants,
		},
		items: [
			{ productId: productId(1), color: "Đen", x: 30, y: 40 },
			{ productId: productId(2), color: "", x: 60, y: 70 },
		],
		categoryIds: [],
		onHome: true,
		...o,
	};
}

describe("CRM banner and look → the website's", () => {
	it("banner: ids get the catalogue's prefixes, pictures stay the CRM's https URLs", () => {
		const w = toWebsiteBanner({
			...banner(1, {
				kind: "image",
				picture: pic("sale"),
				link: { kind: "category", id: categoryId(2) },
				productIds: [productId(1)],
				startsAt: "2026-11-01T00:00:00+07:00",
			}),
		});
		expect(w?.banner).toMatchObject({
			id: bannerId(1),
			enabled: true,
			kind: "image",
			alt: "Flash sale 11.11",
			link: { kind: "category", id: CRM_CATEGORY_PREFIX + categoryId(2) },
			productIds: [M(1)],
			startsAt: "2026-10-31T17:00:00.000Z",
		});
		const { desktop, mobile } = w?.banner.image ?? {};
		expect(w?.pictures.get(desktop ?? "")).toEqual({
			full: `${FILES}/sale-2400.webp`,
			small: `${FILES}/sale-1200.webp`,
		});
		expect(w?.pictures.get(mobile ?? "")?.small).toBe(
			`${FILES}/sale-m-1200.webp`,
		);
		expect(
			toWebsiteBanner(
				banner(2, { kind: "category", categoryId: categoryId(3) }),
			)?.banner.categoryId,
		).toBe(CRM_CATEGORY_PREFIX + categoryId(3));
		expect(
			toWebsiteBanner(
				banner(3, {
					kind: "image",
					picture: pic("x"),
					link: { kind: "product", id: productId(2) },
				}),
			)?.banner.link,
		).toEqual({ kind: "product", id: M(2) });
		expect(
			toWebsiteBanner(
				banner(4, { kind: "campaign", campaignId: CAMPAIGN.toUpperCase() }),
			)?.banner.campaignId,
		).toBe(CAMPAIGN);
	});
	it("banner: what the website cannot use safely is refused", () => {
		const http = { ...pic("x"), desktop: "http://files.crm.test/x.webp" };
		const bads: Partial<WebBanner>[] = [
			{ id: "nope" },
			{
				kind: "image" as const,
				picture: http,
				link: { kind: "offers" as const },
			},
			{
				kind: "image" as const,
				picture: { ...pic("x"), mobile: "javascript:alert(1)" },
				link: { kind: "offers" as const },
			},
			// image without picture or link; campaign without campaign; category without category
			{ kind: "image" as const },
			{ kind: "campaign" as const },
			{ kind: "category" as const },
			{ productIds: ["x"] },
			{ productIds: [productId(1), productId(2), productId(3), productId(4)] },
			{ kicker: "x".repeat(41) },
			{ theme: "pink" as never },
			{
				startsAt: "2026-11-02T00:00:00Z",
				endsAt: "2026-11-01T00:00:00Z",
			},
		];
		for (const bad of bads) expect(toWebsiteBanner(banner(9, bad))).toBeNull();
		expect(
			toWebsiteBanner(
				banner(9, {
					kind: "image",
					picture: pic("x"),
					link: { kind: "offers" },
				}),
			),
		).not.toBeNull();
	});
	it("look: pieces and categories get the prefixes, the photo is the gallery's URL of that file, the CRM's model line", () => {
		const l = toWebsiteLook(
			look(1, {
				categoryIds: [categoryId(2)],
				startsAt: "2026-11-01T00:00:00Z",
			}),
			false,
		);
		expect(l).toMatchObject({
			id: lookId(1),
			enabled: false,
			name: "Đi làm 1",
			items: [
				{ productId: M(1), color: "Đen", x: 30, y: 40 },
				{ productId: M(2), color: "", x: 60, y: 70 },
			],
			photo: `${FILES}/p1-1200.webp`,
			categoryIds: [CRM_CATEGORY_PREFIX + categoryId(2)],
			model: "Mẫu 1m62 · size S",
			startsAt: "2026-11-01T00:00:00.000Z",
		});
		// A blank title the CRM filled with the pieces' names (no length limit there): the website builds it again.
		const long =
			"Áo sơ mi lụa dài tay cổ đức công sở, quần suông ống rộng cạp cao, túi da mini";
		expect(toWebsiteLook(look(4, { title: long }), true)?.title).toBe("");
		expect(toWebsiteLook(look(4, { title: "x".repeat(60) }), true)?.title).toBe(
			"x".repeat(60),
		);
		// A broken rendition entry is ignored, not a crash.
		expect(
			toWebsiteLook(
				look(4, {
					photo: {
						fileId: id("f", 4),
						alt: "",
						variants: [null as never, ...imageOf(0, "p1").variants],
					},
				}),
				true,
			)?.photo,
		).toBe(`${FILES}/p1-1200.webp`);
		// No https rendition: kept, hidden as photo-missing by the resolver.
		expect(
			toWebsiteLook(
				look(2, { photo: { fileId: id("f", 2), alt: "", variants: [] } }),
				true,
			)?.photo,
		).toBe(`crm-file:${id("f", 2)}`);
		for (const bad of [
			{ id: "nope" },
			{ name: "" },
			{ name: "x".repeat(29) },
			{ items: [] },
			{ items: [{ productId: "x", color: "", x: 1, y: 1 }] },
			{ items: [{ productId: productId(1), color: "", x: 120, y: 1 }] },
			{
				items: [
					{ productId: productId(1), color: "", x: 1, y: 1 },
					{ productId: productId(1), color: "", x: 2, y: 2 },
				],
			},
			{ categoryIds: ["x"] },
		])
			expect(toWebsiteLook(look(3, bad as Partial<WebLook>), true)).toBeNull();
	});
});

describe("home banners and looks from the CRM (crm mode)", () => {
	let crm: FakeCrm;
	let dir: string;
	let clock = Date.now();
	beforeEach(async () => {
		vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "0");
		sent.length = 0;
		clock = Date.now();
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-content-"));
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [1, 2, 3, 4].map((n) =>
			crmProduct(n, { images: [imageOf(0, `p${n}`)] }),
		);
		await createCatalogSync({
			client: client(),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		vi.unstubAllEnvs();
		resetCrmRuntimes();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const client = () =>
		createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
			timeoutMs: 400,
		});
	const api = () =>
		createCommerce({
			mode: "crm",
			deployment: "live",
			origin: "https://elimaz.com.vn",
			dataDir: dir,
			crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
			crmBackground: false,
			freeShipThreshold: null,
			notify: () => undefined,
		});
	const content = () =>
		createCrmContent({
			client: client(),
			store: createCrmStore(dir),
			now: () => clock,
		});
	/** One refresh round of the copies (what the 15 s timer does once 60 s have passed). */
	const round = async () => {
		clock += CONTENT_EVERY_MS;
		await content().tick();
	};
	const requests = (operation: string) =>
		crm.requests.filter((r) => r.operation === operation);
	const shop = () => {
		const a = api();
		const products = a
			.catalog({ size: 50 })
			.items.filter((p) => p.mediaStatus === "AVAILABLE");
		return { a, products, categories: a.categories() };
	};
	const homeBanners = () => {
		const { a, products, categories } = shop();
		return a.homeBanners(products, categories);
	};
	const homeLooks = () => {
		const { a, products, categories } = shop();
		return a.homeLooks(products, categories);
	};

	it("8 banners, 1 outside its hours → 7 on the home, in the CRM's order, built from the live catalogue", async () => {
		crm.state.webBanners = [
			banner(1, {
				kind: "image",
				picture: pic("sale"),
				link: { kind: "product", id: productId(2) },
			}),
			...[2, 3, 4, 5, 6, 7].map((n) =>
				banner(n, n === 3 ? { productIds: [productId(4)] } : {}),
			),
			banner(8, {
				startsAt: new Date(Date.now() + HOUR).toISOString(),
			}),
		];
		await round();
		const shown = homeBanners();
		expect(shown?.map((b) => b.id)).toEqual(
			[1, 2, 3, 4, 5, 6, 7].map(bannerId),
		);
		// Image banner: the CRM's pictures, a tap opens the product.
		expect(shown?.[0]).toMatchObject({
			kind: "image",
			picture: {
				desktop: `${FILES}/sale-2400.webp`,
				desktopSmall: `${FILES}/sale-1200.webp`,
				mobile: `${FILES}/sale-m-1200.webp`,
				alt: "Flash sale 11.11",
			},
		});
		expect(shown?.[0].href).toMatch(/^\/san-pham\//);
		// Product banners: prices from the catalogue, the pinned piece first.
		expect(shown?.[2].items[0].name).toBe("Váy công sở 4");
		expect(shown?.[1].items[0].price).toBe(450_000);
	});

	it("a campaign banner follows the CRM campaign copy (Task 463); a category banner its CRM category", async () => {
		crm.state.webCampaigns = [
			{
				id: CAMPAIGN,
				sellerId: "7e57ca11-0000-4000-8000-000000000001",
				name: "Sale 30",
				percent: 30,
				scope: "products",
				targetIds: [productId(1)],
				allowCoupon: false,
				clearance: false,
				startsAt: new Date(Date.now() - HOUR).toISOString(),
				endsAt: new Date(Date.now() + HOUR).toISOString(),
				status: "active",
				revision: 1,
				slug: "sale-30",
				linkKey: "0193a5b0",
			},
		];
		crm.state.webBanners = [
			banner(1, { kind: "campaign", campaignId: CAMPAIGN }),
			banner(2, { kind: "category", categoryId: categoryId(2) }),
		];
		const { campaigns } = await import("./campaigns").then((m) => ({
			campaigns: m.createCrmCampaigns({
				client: client(),
				store: createCrmStore(dir),
				now: () => clock,
			}),
		}));
		await campaigns.refresh();
		await round();
		const [sale, category] = homeBanners() ?? [];
		expect(sale).toMatchObject({ kind: "campaign", badge: "−30%" });
		expect(sale.items.map((i) => [i.name, i.price, i.compare])).toEqual([
			["Váy công sở 1", 315_000, 450_000],
		]);
		expect(category.href).toBe(
			`/san-pham?categoryId=${encodeURIComponent(CRM_CATEGORY_PREFIX + categoryId(2))}`,
		);
	});

	it("before the first answer: null (the home keeps its built-in blocks), and the website's own lists are not used", async () => {
		// Lists saved in the website admin earlier must not show in crm mode.
		saveBanners(
			dir,
			{
				revision: 0,
				banners: [
					{ id: bannerId(50), enabled: true, kind: "new", productIds: [] },
				],
			},
			"staff",
		);
		crm.down();
		await round();
		expect(homeBanners()).toBeNull();
		expect(homeLooks()).toBeNull();
		crm.up();
		await round();
		expect(homeBanners()).toEqual([]);
		expect(homeLooks()).toEqual([]);
	});

	it("10 looks, 6 on the home → 6 on the home in order, with the CRM's model line; the others open by their link", async () => {
		crm.state.webLooks = Array.from({ length: 10 }, (_, i) =>
			look(i + 1, {
				onHome: i % 2 === 0 || i === 9,
				// Look 3: the CRM's automatic title, longer than a staff one can be → the website's own automatic title.
				...(i === 2 ? { title: "Váy công sở 1, ".repeat(5) } : {}),
			}),
		);
		await round();
		const shown = homeLooks();
		expect(shown?.map((l) => l.id)).toEqual([1, 3, 5, 7, 9, 10].map(lookId));
		expect(shown?.[0]).toMatchObject({
			name: "Đi làm 1",
			model: "Mẫu 1m62 · size S",
			photo: { url: `${FILES}/p1-1200.webp` },
		});
		expect(shown?.[0].title).toBe("Váy công sở 1, váy công sở 2");
		expect(shown?.[1].title).toBe("Váy công sở 1, váy công sở 2");
		expect(shown?.[0].items.map((i) => [i.product.id, i.color])).toEqual([
			[M(1), "Đen"],
			[M(2), "Đen"],
		]);
		// Look 2 is not on the home: its link still opens it, on the same block.
		const a = api();
		const saved = await a.lookByLink(
			lookPath({ id: lookId(2), name: "Đi làm 2" }).slice(9),
		);
		expect(saved?.id).toBe(lookId(2));
		expect(saved?.enabled).toBe(false);
		const { products, categories } = shop();
		expect(a.lookById(lookId(2), products, categories)?.shown).toMatchObject({
			name: "Đi làm 2",
			model: "Mẫu 1m62 · size S",
		});
		// An old name part still finds the look (the page redirects to lookPath); a wrong key finds nothing.
		expect((await a.lookByLink(`ten-cu-${lookId(2).slice(0, 8)}`))?.id).toBe(
			lookId(2),
		);
		expect(await a.lookByLink("di-lam-ffffffff")).toBeUndefined();
		expect(await a.lookByLink("khong-co-khoa")).toBeUndefined();
	});

	it("a look made after the last copy opens at once (webLook), a deleted one is 404, both kept 30 s", async () => {
		await round();
		crm.state.webLooks = [look(1, { onHome: false })];
		const a = api();
		const key = lookId(1).slice(0, 8);
		expect((await a.lookByLink(`di-lam-1-${key}`))?.id).toBe(lookId(1));
		expect(requests("webLook")).toHaveLength(1);
		expect(await a.lookByLink("x-0000000f")).toBeUndefined();
		expect(await a.lookByLink("x-0000000f")).toBeUndefined();
		expect(requests("webLook")).toHaveLength(2);
	});

	it("a saved look the CRM hides (Task 678: webLook 200 with hidden) opens by its link and says it is not shown", async () => {
		crm.state.webLooks = [
			look(1, {
				onHome: false,
				story: "Câu chuyện bộ chưa mở",
				endsAt: new Date(Date.now() - 3_600_000).toISOString(),
			}),
		];
		await round();
		const a = api();
		const key = lookId(1).slice(0, 8);
		const saved = await a.lookByLink(`di-lam-1-${key}`);
		expect(saved?.id).toBe(lookId(1));
		const { products, categories } = shop();
		const explained = a.lookById(lookId(1), products, categories);
		expect(explained?.shown).toBeUndefined();
		expect(explained?.hidden).toBe("expired");
		// Only the name and the reason are kept: no pieces, photo, title, headline or story to print anywhere.
		expect(saved).toMatchObject({
			name: "Đi làm 1",
			hidden: "expired",
			items: [],
			photo: "",
			title: "",
			headline: "",
			story: "",
			categoryIds: [],
		});
		const text = JSON.stringify(saved);
		expect(text).not.toContain("Váy công sở");
		expect(text).not.toContain("p1-1200");
		expect(text).not.toContain("Sáng thứ Hai");
		expect(text).not.toContain("Câu chuyện bộ chưa mở");
		expect(text).not.toContain(productId(1));
		expect(text).not.toContain("Mẫu 1m62");
	});

	it("the CRM down: the copies keep serving; a look not in the copy → CRM_UNAVAILABLE", async () => {
		crm.state.webBanners = [banner(1)];
		crm.state.webLooks = [look(1), look(2, { onHome: false })];
		await round();
		crm.down();
		await round();
		expect(homeBanners()?.map((b) => b.id)).toEqual([bannerId(1)]);
		expect(homeLooks()?.map((l) => l.id)).toEqual([lookId(1)]);
		const a = api();
		expect((await a.lookByLink(`x-${lookId(2).slice(0, 8)}`))?.id).toBe(
			lookId(2),
		);
		await expect(a.lookByLink("x-0000000e")).rejects.toMatchObject({
			code: "CRM_UNAVAILABLE",
		});
		await expect(a.lookByLink("x-0000000e")).rejects.toBeInstanceOf(
			CommerceError,
		);
	});

	it("ETag: an unchanged list is a 304 and keeps the copy; a change shows after one round; a failure waits 15 s", async () => {
		crm.state.webBanners = [banner(1)];
		await round();
		await round();
		const calls = requests("webHomeBanners");
		expect(calls).toHaveLength(2);
		expect(calls[1].headers["if-none-match"]).toMatch(/^"/);
		expect(homeBanners()?.map((b) => b.id)).toEqual([bannerId(1)]);
		// Not due yet: no call.
		await content().tick();
		expect(requests("webHomeBanners")).toHaveLength(2);
		crm.state.webBanners = [banner(2), banner(1, { enabled: false })];
		await round();
		expect(homeBanners()?.map((b) => b.id)).toEqual([bannerId(2)]);
		crm.script("webHomeBanners", {
			kind: "error",
			status: 503,
			error: "busy",
		});
		await round();
		const before = requests("webHomeBanners").length;
		clock += 5_000;
		await content().tick();
		expect(requests("webHomeBanners")).toHaveLength(before);
		clock += 10_000;
		await content().tick();
		expect(requests("webHomeBanners")).toHaveLength(before + 1);
	});

	it("a bad answer keeps the copy; a banner or look the website cannot use is left out, the rest shows", async () => {
		crm.state.webBanners = [banner(1)];
		crm.state.webLooks = [look(1)];
		await round();
		crm.script("webHomeBanners", {
			kind: "reply",
			reply: { status: 200, body: { nothing: true } },
		});
		await round();
		expect(homeBanners()?.map((b) => b.id)).toEqual([bannerId(1)]);
		expect(
			createCrmStore(dir).getState(contentState("banners").failedAt),
		).not.toBeNull();
		crm.state.webBanners = [
			banner(2, { id: "bad" }),
			banner(3, {
				kind: "image",
				picture: { ...pic("x"), desktop: "http://x/y.webp" },
				link: { kind: "offers" },
			}),
			banner(4),
		];
		crm.state.webLooks = [look(5, { items: [] }), look(6)];
		clock += CONTENT_EVERY_MS;
		await round();
		expect(homeBanners()?.map((b) => b.id)).toEqual([bannerId(4)]);
		expect(homeLooks()?.map((l) => l.id)).toEqual([lookId(6)]);
	});

	it("an ended banner or look stops on time with the CRM down", async () => {
		const endsAt = new Date(Date.now() + 1_000).toISOString();
		crm.state.webBanners = [banner(1, { endsAt })];
		crm.state.webLooks = [look(1, { endsAt })];
		await round();
		crm.down();
		const { a, products, categories } = shop();
		const later = Date.parse(endsAt) + 1;
		expect(a.homeBanners(products, categories, later)).toEqual([]);
		expect(a.homeLooks(products, categories, later)).toEqual([]);
	});

	it("hidden home looks are told on Telegram as before (the CRM's reasons and the website's own), staff sent to the CRM", async () => {
		crm.state.webLooks = [
			look(0x21, { onHome: true }),
			{
				...look(0x22),
				hidden: "sold-out",
				hiddenProductId: productId(3),
				productName: "Váy công sở 3",
			},
			{
				...look(0x23),
				hidden: "product-missing",
				hiddenProductId: productId(9),
				productName: "Áo đã ngừng",
			},
			// Shown by the CRM but a piece the website's copy does not list yet: hidden here, told as well.
			look(0x24, {
				items: [{ productId: productId(8), color: "", x: 1, y: 1 }],
			}),
			// Switched off / scheduled: quiet.
			{ ...look(0x25), hidden: "disabled" },
		];
		await round();
		expect(homeLooks()?.map((l) => l.id)).toEqual([lookId(0x21)]);
		expect(sent).toHaveLength(3);
		expect(sent.join("\n")).toContain(
			'"Đi làm 34" đang bị ẩn khỏi trang chủ: có món đã hết hàng',
		);
		expect(sent.join("\n")).toContain("Món: ECV3 · Váy công sở 3");
		expect(sent.join("\n")).toContain("Món: Áo đã ngừng");
		expect(sent.join("\n")).toContain('"Đi làm 36"');
		expect(sent[0]).toContain("Vào CRM → Website → Bộ phối");
		expect(sent.join("\n")).not.toContain("Vào admin");
		// Once per look and reason every 12 hours.
		homeLooks();
		expect(sent).toHaveLength(3);
	});
});

describe("fixture keeps the website's own banners and looks", () => {
	it("homeBanners / homeLooks / lookByLink read commerce.sqlite as before", async () => {
		const dir = mkdtempSync(join(tmpdir(), "content-fixture-"));
		try {
			const a = createCommerce({
				mode: "fixture",
				deployment: "staging",
				origin: "http://127.0.0.1:4175",
				dataDir: dir,
			});
			const products = a
				.catalog({ size: 50 })
				.items.filter((p) => p.mediaStatus === "AVAILABLE");
			const categories = a.categories();
			expect(a.homeBanners(products, categories)).toBeNull();
			expect(a.homeLooks(products, categories)).toBeNull();
			saveBanners(
				dir,
				{
					revision: 0,
					banners: [
						{ id: bannerId(1), enabled: true, kind: "new", productIds: [] },
					],
				},
				"staff",
			);
			expect(a.homeBanners(products, categories)?.map((b) => b.id)).toEqual([
				bannerId(1),
			]);
			const p = products[0];
			const photo = Object.values(p.galleryByColor)[0][0].url;
			saveLooks(
				dir,
				{
					revision: 0,
					looks: [
						{
							id: lookId(7),
							enabled: false,
							name: "Đi chơi",
							items: [{ productId: p.id, color: "", x: 1, y: 1 }],
							photo,
						},
					],
				},
				"staff",
			);
			expect(a.homeLooks(products, categories)).toEqual([]);
			const saved = await a.lookByLink(`di-choi-${lookId(7).slice(0, 8)}`);
			expect(saved?.name).toBe("Đi chơi");
			expect(a.lookById(lookId(7), products, categories)?.shown?.name).toBe(
				"Đi chơi",
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("admin banner and look routes with COMMERCE_SOURCE=crm (QĐ41)", () => {
	afterEach(() => vi.unstubAllEnvs());
	function handler(commerceSource?: string) {
		const dataDir = mkdtempSync(join(tmpdir(), "admin-content-crm-"));
		const origin = "http://localhost";
		vi.stubEnv("ADMIN_ACCOUNTS", `staff:${hashPassword("password-long-123")}`);
		const handle = createAdminHandler({
			dataDir,
			origin,
			mode: "fixture",
			commerceSource,
			homeProducts: () => [],
			categories: () => [],
		});
		const cookie = `${ADMIN_COOKIE}=${issueSession(dataDir, "staff")}`;
		return (path: string, body?: unknown, auth = true) =>
			handle(
				new Request(`${origin}/api/admin/${path}`, {
					method: body === undefined ? "GET" : "POST",
					headers: {
						origin,
						cookie: auth ? cookie : "",
						"content-type": "application/json",
					},
					body:
						body === undefined
							? undefined
							: typeof body === "string"
								? body
								: JSON.stringify(body),
				}),
				path.split("?")[0].split("/"),
			);
	}
	const banners = { revision: 0, banners: [] };
	const looks = { revision: 0, looks: [] };
	it("every banner and look write → 410 moved_to_crm, nothing saved; reads as before", async () => {
		const call = handler("crm");
		for (const [path, body] of [
			["banners/save", banners],
			["banners/preview", { banners: [] }],
			["banners/upload", "not an image"],
			["banners/save", "not json"],
			["looks/save", looks],
			["looks/preview", { looks: [] }],
		] as const) {
			const r = await call(path, body);
			expect([path, r.status]).toEqual([path, 410]);
			expect(await r.json()).toEqual({ error: { code: "moved_to_crm" } });
		}
		for (const path of ["banners", "looks"]) {
			const r = await call(path);
			expect(r.status).toBe(200);
			expect((await r.json()).data).toMatchObject({
				configured: false,
				revision: 0,
			});
		}
		// Still behind the staff login.
		expect((await call("banners/save", banners, false)).status).toBe(401);
		expect((await call("looks/save", looks, false)).status).toBe(401);
	});
	it("fixture (or unset) → the website saves as before", async () => {
		for (const source of ["fixture", undefined]) {
			const call = handler(source);
			const b = await call("banners/save", banners);
			expect(b.status).toBe(200);
			expect((await b.json()).data).toMatchObject({ revision: 1 });
			const l = await call("looks/save", looks);
			expect(l.status).toBe(200);
			expect((await l.json()).data).toMatchObject({ revision: 1 });
		}
	});
});

describe("CRM_FILES_ORIGIN (the CRM's public file server)", () => {
	it("only a bare https origin is taken; the page CSP then allows its pictures", async () => {
		const { crmFilesOrigin } = await import("./files-origin");
		const { buildCsp } = await import("../security/csp");
		expect(
			crmFilesOrigin({ CRM_FILES_ORIGIN: "https://files.elimaz.com.vn" })
				?.origin,
		).toBe("https://files.elimaz.com.vn");
		expect(
			crmFilesOrigin({ CRM_FILES_ORIGIN: "https://files.test:8443/" })?.origin,
		).toBe("https://files.test:8443");
		for (const bad of [
			undefined,
			"",
			"http://files.test",
			"https://files.test/img",
			"https://u:p@files.test",
			"https://files.test?x=1",
			"files.test",
		])
			expect(crmFilesOrigin({ CRM_FILES_ORIGIN: bad })).toBeNull();
		const img = (csp: string) =>
			csp.split("; ").find((d) => d.startsWith("img-src")) ?? "";
		expect(
			img(buildCsp("n", { crmFiles: new URL("https://files.test") })),
		).toContain(" https://files.test");
		expect(img(buildCsp("n", { crmFiles: null }))).not.toContain("files.test");
	});
});
