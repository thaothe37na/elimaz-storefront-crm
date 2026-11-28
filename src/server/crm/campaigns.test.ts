// Discount campaigns from the CRM (Task 463, M5-51), against the fake CRM: the local copy of webCampaigns (ETag,
// 60 s), the same price on the card, in the cart quote (the CRM's webQuote) and in the copy-priced quote while the CRM
// is down; a campaign the CRM stops leaves the website after one round; campaign pages read webCampaign; "Siêu ưu đãi"
// follows the CRM's clearance flag; admin campaign writes answer 410 moved_to_crm. [WB06] [KM04]
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	categoryId,
	crmProduct,
	crmVariant,
	productId,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { ADMIN_COOKIE, hashPassword, issueSession } from "../admin/auth";
import { createAdminHandler } from "../admin/http";
import { campaignPrograms } from "../campaigns/rules";
import { createCommerce, stopCrmOrderTimers } from "../commerce/service";
import { cheapestProgram } from "../promotions/engine";
import {
	CAMPAIGN_STATE,
	CrmCampaignError,
	createCrmCampaigns,
	crmCampaignPath,
	toWebsiteCampaign,
} from "./campaigns";
import { createCatalogSync } from "./catalog-sync";
import { type CrmSchemas, createCrmClient } from "./client";
import {
	CRM_CATEGORY_PREFIX,
	CRM_MODEL_PREFIX,
	CRM_VARIANT_PREFIX,
} from "./mapping";
import { forgetOrderViews } from "./orders";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

type WebCampaign = CrmSchemas["WebCampaignPublic"];
const OWNER = "c".repeat(64);
const HOUR = 3600_000;
const W = (n: number, k = 0) => CRM_VARIANT_PREFIX + variantId(n, k);
const M = (n: number) => CRM_MODEL_PREFIX + productId(n);
const recipient = {
	name: "Nguyễn Thị Lan",
	mobile: "0912345678",
	address: "12 Phố Huế, tầng 3",
	cityId: 1,
	wardId: 4,
	locationVersion: "v2" as const,
};
const CAMPAIGN_A = "0193a5b0-0000-7000-8000-00000000000a";
const CAMPAIGN_B = "0293a5b0-0000-7000-8000-00000000000b";
function webCampaign(o: Partial<WebCampaign> = {}): WebCampaign {
	const id = o.id ?? CAMPAIGN_A;
	return {
		id,
		sellerId: "7e57ca11-0000-4000-8000-000000000001",
		name: "Sale 30",
		percent: 30,
		scope: "products",
		targetIds: [productId(1), productId(2)],
		allowCoupon: false,
		clearance: false,
		startsAt: new Date(Date.now() - HOUR).toISOString(),
		endsAt: new Date(Date.now() + HOUR).toISOString(),
		status: "active",
		revision: 3,
		slug: "sale-30",
		linkKey: id.replace(/-/g, "").slice(0, 8),
		...o,
	};
}

describe("toWebsiteCampaign", () => {
	it("maps CRM targets to the website's ids and the CRM status to a state", () => {
		expect(toWebsiteCampaign(webCampaign())).toMatchObject({
			id: CAMPAIGN_A,
			scope: "products",
			targetIds: [M(1), M(2)],
			percent: 30,
			state: "enabled",
			allowCoupon: false,
			clearance: false,
		});
		expect(
			toWebsiteCampaign(
				webCampaign({ scope: "categories", targetIds: [categoryId(3)] }),
			)?.targetIds,
		).toEqual([CRM_CATEGORY_PREFIX + categoryId(3)]);
		expect(toWebsiteCampaign(webCampaign({ status: "paused" }))?.state).toBe(
			"paused",
		);
		expect(toWebsiteCampaign(webCampaign({ status: "draft" }))?.state).toBe(
			"draft",
		);
		expect(toWebsiteCampaign(webCampaign({ status: "ended" }))?.state).toBe(
			"enabled",
		);
	});
	it("refuses what the website cannot apply safely", () => {
		for (const bad of [
			{ percent: 0 },
			{ percent: 100 },
			{ percent: 12.5 },
			{ id: "not-a-uuid" },
			{ targetIds: ["x"] },
			{ scope: "all" as const },
			{ scope: "products" as const, targetIds: [] },
			{ scope: "shop" as never },
			{ endsAt: new Date(Date.now() - 2 * HOUR).toISOString() },
		])
			expect(toWebsiteCampaign(webCampaign(bad))).toBeNull();
		expect(
			toWebsiteCampaign(webCampaign({ scope: "all", targetIds: [] })),
		).not.toBeNull();
	});
	it("the CRM's link: slug then key; a name with no letters → key only", () => {
		expect(crmCampaignPath({ slug: "sale-30", linkKey: "0193a5b0" })).toBe(
			"/uu-dai/sale-30-0193a5b0",
		);
		expect(crmCampaignPath({ slug: "", linkKey: "0193a5b0" })).toBe(
			"/uu-dai/0193a5b0",
		);
	});
	it("prices the CRM's rounding table (200 rows, web-campaign-rounding.json) on the website's path", () => {
		const rows = JSON.parse(
			readFileSync(
				join(__dirname, "../../../tests/fixtures/web-campaign-rounding.json"),
				"utf8",
			),
		) as {
			listPrice: number;
			percent: number;
			salePrice: number;
			applies: boolean;
		}[];
		expect(rows.length).toBe(200);
		for (const row of rows) {
			const c = toWebsiteCampaign(
				webCampaign({ percent: row.percent, scope: "all", targetIds: [] }),
			);
			const product = {
				id: "p",
				name: "p",
				categoryId: "c",
				variants: [{ id: "v", unitPrice: row.listPrice }],
			};
			const programs = campaignPrograms(
				{ revision: 1, campaigns: c ? [c] : [] },
				[product],
				Date.now(),
			);
			const best = cheapestProgram(programs, "v", row.listPrice);
			expect([row, best?.price]).toEqual([
				row,
				row.applies ? row.salePrice : undefined,
			]);
		}
	});
});

describe("campaigns from the CRM (crm mode)", () => {
	let crm: FakeCrm;
	let dir: string;
	beforeEach(async () => {
		vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "0");
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-campaigns-"));
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [
			crmProduct(1),
			crmProduct(2),
			crmProduct(3, {
				categoryIds: [categoryId(3)],
				variants: [0, 1].map((k) => crmVariant(3, k, { price: 199_999 })),
			}),
		];
		crm.state.priceOrders = true;
		crm.state.shipping.carriers = [
			{
				accountId: "7e57ca11-0000-4000-8000-000000000007",
				carrierKey: "test",
				name: "Hãng thử",
				preferred: false,
				service: "Tiêu chuẩn",
				fee: 30_000,
			},
		];
		await createCatalogSync({
			client: client(),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		vi.unstubAllEnvs();
		stopCrmOrderTimers();
		resetCrmRuntimes();
		forgetOrderViews();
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
	let clock = Date.now();
	const campaigns = () =>
		createCrmCampaigns({
			client: client(),
			store: createCrmStore(dir),
			now: () => clock,
		});
	/** One refresh round of the copy (what the 15 s timer does once 60 s have passed). */
	const round = async () => {
		clock += 60_000;
		await campaigns().tick();
	};
	const requests = (operation: string) =>
		crm.requests.filter((r) => r.operation === operation);
	const card = (n: number, k = 0) =>
		api()
			.catalog({ size: 50 })
			.items.find((p) => p.id === M(n))
			?.variants.find((v) => v.id === W(n, k));
	async function quote(
		lines: { variantId: string; quantity: number }[],
		o: { couponCode?: string; downAfterShipping?: boolean } = {},
	) {
		const ship = await api().shippingOptions(OWNER, { lines, recipient });
		if (o.downAfterShipping) crm.down();
		return api().quote(OWNER, {
			lines,
			recipient,
			shippingOptionRef: ship.options[0].ref,
			...(o.couponCode ? { couponCode: o.couponCode } : {}),
		});
	}

	it("30 % on two products: card, cart quote and the CRM's quote show the same price [WB06]", async () => {
		crm.state.webCampaigns = [webCampaign()];
		await round();
		for (const n of [1, 2]) {
			expect(card(n)).toMatchObject({
				unitPrice: 450_000,
				saleUnitPrice: 315_000,
				saleKind: "campaign",
			});
		}
		expect(card(3)?.saleUnitPrice).toBeUndefined();
		const q = await quote([
			{ variantId: W(1), quantity: 2 },
			{ variantId: W(2), quantity: 1 },
			{ variantId: W(3), quantity: 1 },
		]);
		expect(q.lines.map((l) => [l.variantId, l.unitPrice, l.listPrice])).toEqual(
			[
				[W(1), 315_000, 450_000],
				[W(2), 315_000, 450_000],
				[W(3), 199_999, undefined],
			],
		);
		expect(q.lines.map((l) => l.unitPrice)).toEqual(
			[card(1), card(2), card(3)].map((v) => v?.saleUnitPrice ?? v?.unitPrice),
		);
		expect(q.merchandiseTotal).toBe(2 * 315_000 + 315_000 + 199_999);
		// The CRM priced the lines (webQuote), from the copy's list prices only to compare.
		const asked = requests("webQuote").at(-1)
			?.body as CrmSchemas["WebQuoteRequest"];
		expect(asked.lines.map((l) => l.quotedUnitPrice)).toEqual([
			450_000, 450_000, 199_999,
		]);
	});

	it("CRM down after the fee: the copy prices the quote with the same campaign price", async () => {
		crm.state.webCampaigns = [webCampaign()];
		await round();
		const q = await quote([{ variantId: W(1), quantity: 1 }], {
			downAfterShipping: true,
		});
		expect(q.lines[0]).toMatchObject({
			unitPrice: 315_000,
			listPrice: 450_000,
		});
		expect(card(1)?.saleUnitPrice).toBe(315_000);
	});

	it("the CRM stops the campaign → after one round no discount anywhere", async () => {
		crm.state.webCampaigns = [webCampaign()];
		await round();
		expect(card(1)?.saleUnitPrice).toBe(315_000);
		crm.state.webCampaigns = [webCampaign({ status: "paused", revision: 4 })];
		// Within the 60 s the copy stays (no extra call to the CRM).
		const asked = requests("webCampaigns").length;
		clock += 10_000;
		await campaigns().tick();
		expect(requests("webCampaigns").length).toBe(asked);
		await round();
		expect(card(1)?.saleUnitPrice).toBeUndefined();
		const q = await quote([{ variantId: W(1), quantity: 1 }]);
		expect(q.lines[0]).toMatchObject({ unitPrice: 450_000 });
		expect(q.lines[0].listPrice).toBeUndefined();
	});

	it("a campaign past its end stops on time even with the CRM down", async () => {
		crm.state.webCampaigns = [
			webCampaign({ endsAt: new Date(Date.now() + 1_000).toISOString() }),
		];
		await round();
		crm.down();
		await round();
		expect(card(1)?.saleUnitPrice).toBe(315_000);
		await new Promise((r) => setTimeout(r, 1_100));
		expect(card(1)?.saleUnitPrice).toBeUndefined();
	});

	it("ETag: an unchanged list is a 304 and keeps the copy; a change bumps the revision once", async () => {
		crm.state.webCampaigns = [webCampaign()];
		await round();
		const store = createCrmStore(dir);
		expect(store.getState(CAMPAIGN_STATE.revision)).toBe("1");
		await round();
		const asks = requests("webCampaigns");
		expect(asks.at(-1)?.headers["if-none-match"]).toBe(
			store.getState(CAMPAIGN_STATE.etag),
		);
		expect(store.getState(CAMPAIGN_STATE.revision)).toBe("1");
		expect(card(1)?.saleUnitPrice).toBe(315_000);
		crm.state.webCampaigns = [webCampaign({ percent: 20, revision: 4 })];
		await round();
		expect(store.getState(CAMPAIGN_STATE.revision)).toBe("2");
		expect(card(1)?.saleUnitPrice).toBe(360_000);
	});

	it("a list cursor made before a campaign change is refused", async () => {
		const cursor = api().catalog({ size: 1 }).next as string;
		crm.state.webCampaigns = [webCampaign()];
		await round();
		expect(() => api().catalog({ size: 1, cursor })).toThrow("INVALID_INPUT");
	});

	it("after a failure the CRM is asked again only 15 s later, not on every read", async () => {
		crm.down();
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		await round();
		crm.up();
		const asked = requests("webCampaigns").length;
		for (let i = 0; i < 5; i++) {
			clock += 2_000;
			await campaigns().tick();
		}
		expect(requests("webCampaigns").length).toBe(asked);
		clock += 6_000;
		crm.state.webCampaigns = [webCampaign()];
		await campaigns().tick();
		expect(requests("webCampaigns").length).toBe(asked + 1);
		expect(card(1)?.saleUnitPrice).toBe(315_000);
		errors.mockRestore();
	});

	it("CRM down or a bad answer: the copy keeps serving; nothing before the first answer", async () => {
		crm.down();
		await round();
		expect(card(1)?.saleUnitPrice).toBeUndefined();
		crm.up();
		crm.state.webCampaigns = [webCampaign()];
		await round();
		crm.script("webCampaigns", {
			kind: "reply",
			reply: { status: 200, body: { nope: true } },
		});
		await round();
		crm.script("webCampaigns", {
			kind: "error",
			status: 503,
			error: "retry_later",
		});
		await round();
		expect(card(1)?.saleUnitPrice).toBe(315_000);
	});

	it("a campaign the website cannot apply safely (or not running) is left out", async () => {
		crm.state.webCampaigns = [
			webCampaign({ percent: 0 }),
			webCampaign({
				id: CAMPAIGN_B,
				status: "scheduled",
				startsAt: new Date(Date.now() + HOUR).toISOString(),
				endsAt: new Date(Date.now() + 2 * HOUR).toISOString(),
			}),
		];
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		await round();
		expect(errors).toHaveBeenCalledWith("[crm] campaign skipped", CAMPAIGN_A);
		errors.mockRestore();
		expect(card(1)?.saleUnitPrice).toBeUndefined();
		expect(api().campaignOffers()).toEqual([]);
	});

	it("scope by category, and two campaigns: the lowest price wins, a tie goes to the smaller id", async () => {
		crm.state.webCampaigns = [
			webCampaign({
				scope: "categories",
				targetIds: [categoryId(3)],
				percent: 10,
			}),
			webCampaign({
				id: CAMPAIGN_B,
				scope: "all",
				targetIds: [],
				percent: 10,
				name: "Toàn shop",
				endsAt: new Date(Date.now() + 2 * HOUR).toISOString(),
			}),
		];
		await round();
		// 199.999 × 0.9 = 179.999,1 → 179.999 on both; the tie goes to campaign A (smaller id), as the CRM does: the card
		// carries A's end time, not B's.
		expect(card(3)?.saleUnitPrice).toBe(179_999);
		expect(card(3)?.saleEndsAt).toBe(
			toWebsiteCampaign(crm.state.webCampaigns[0])?.endsAt,
		);
		expect(card(1)?.saleEndsAt).toBe(
			toWebsiteCampaign(crm.state.webCampaigns[1])?.endsAt,
		);
		expect(card(1)?.saleUnitPrice).toBe(405_000);
		const q = await quote([
			{ variantId: W(3), quantity: 1 },
			{ variantId: W(1), quantity: 1 },
		]);
		expect(q.lines.map((l) => l.unitPrice)).toEqual([179_999, 405_000]);
		crm.state.webCampaigns.push(
			webCampaign({
				id: "0393a5b0-0000-7000-8000-00000000000c",
				scope: "products",
				targetIds: [productId(1)],
				percent: 25,
			}),
		);
		await round();
		expect(card(1)?.saleUnitPrice).toBe(337_500);
		expect(card(3)?.saleUnitPrice).toBe(179_999);
	});

	it("allowCoupon=false: the code does not apply to that line; true: it does [KM04]", async () => {
		crm.state.coupons.set("GIAM50", { amount: 50_000 });
		crm.state.webCampaigns = [webCampaign({ targetIds: [productId(1)] })];
		await round();
		const lines = [
			{ variantId: W(1), quantity: 1 },
			{ variantId: W(2), quantity: 1 },
		];
		let q = await quote(lines, { couponCode: "GIAM50" });
		expect(q.promotion?.coupon).toEqual({ code: "GIAM50", amount: 50_000 });
		expect(q.lines.map((l) => l.discount ?? 0)).toEqual([0, 50_000]);
		crm.state.webCampaigns = [
			webCampaign({
				targetIds: [productId(1)],
				allowCoupon: true,
				revision: 4,
			}),
		];
		await round();
		q = await quote(lines, { couponCode: "GIAM50" });
		expect(q.lines.map((l) => l.discount ?? 0)).toEqual([
			Math.floor((50_000 * 315_000) / 765_000),
			50_000 - Math.floor((50_000 * 315_000) / 765_000),
		]);
		expect(q.lines[0].unitPrice).toBe(card(1)?.saleUnitPrice);
	});

	it("PROMO_CAMPAIGNS_ENABLED off does not hide a CRM campaign (the CRM quote applies it anyway)", async () => {
		crm.state.webCampaigns = [webCampaign()];
		await round();
		expect(process.env.PROMO_CAMPAIGNS_ENABLED).toBe("0");
		expect(card(1)?.saleUnitPrice).toBe(315_000);
	});

	it("'Siêu ưu đãi' lists the CRM's clearance campaign models; 'Flash sale' the others", async () => {
		crm.state.webCampaigns = [
			webCampaign({ targetIds: [productId(1)] }),
			webCampaign({
				id: CAMPAIGN_B,
				targetIds: [productId(2)],
				clearance: true,
				name: "Hàng cắt mã",
			}),
		];
		await round();
		const ids = (collection: "sieu-uu-dai" | "flash-sale") =>
			api()
				.catalog({ collection, size: 50 })
				.items.map((p) => p.id);
		expect(ids("sieu-uu-dai")).toEqual([M(2)]);
		expect(ids("flash-sale")).toEqual([M(1)]);
		expect(
			api()
				.campaignOffers()
				.map((p) => p.id),
		).toEqual([`campaign:${CAMPAIGN_A}`]);
	});

	describe("campaign page (/uu-dai/<slug>-<key>) from webCampaign", () => {
		const KEY = CAMPAIGN_A.replace(/-/g, "").slice(0, 8);
		it("gives the CRM's current link (an old name redirects to it) and lists the models covered", async () => {
			crm.state.webCampaigns = [
				webCampaign({ name: "Sale mới", slug: "sale-moi" }),
			];
			const found = await api().campaignByKey(KEY);
			expect(found?.path).toBe(`/uu-dai/sale-moi-${KEY}`);
			expect(found?.path).not.toBe(`/uu-dai/sale-30-${KEY}`);
			expect(found?.campaign.name).toBe("Sale mới");
			expect(
				api()
					.catalog({ campaign: CAMPAIGN_A, size: 50 })
					.items.map((p) => p.id)
					.sort(),
			).toEqual([M(1), M(2)].sort());
			expect(requests("webCampaign").at(-1)?.path).toBe(
				`/api/v1/web/campaigns/${KEY}`,
			);
		});
		it("draft or unknown → none (404); a paused campaign opens as ended", async () => {
			crm.state.webCampaigns = [webCampaign({ status: "draft" })];
			expect(await api().campaignByKey(KEY)).toBeUndefined();
			expect(await api().campaignByKey("ffffffff")).toBeUndefined();
			expect(await api().campaignByKey("../x")).toBeUndefined();
			crm.state.webCampaigns = [
				webCampaign({ id: CAMPAIGN_B, status: "paused" }),
			];
			const paused = await api().campaignByKey(
				CAMPAIGN_B.replace(/-/g, "").slice(0, 8),
			);
			expect(paused?.campaign.state).toBe("paused");
			// Paused: listed by its page (scope), never priced.
			expect(api().catalog({ campaign: CAMPAIGN_B, size: 50 }).total).toBe(2);
			expect(card(1)?.saleUnitPrice).toBeUndefined();
		});
		it("kept 30 s; the CRM down → the copy, not in the copy → CRM_UNAVAILABLE", async () => {
			crm.state.webCampaigns = [webCampaign()];
			await api().campaignByKey(KEY);
			await api().campaignByKey(KEY);
			expect(requests("webCampaign").length).toBe(1);
			resetCrmRuntimes();
			await round();
			crm.down();
			expect((await api().campaignByKey(KEY))?.path).toBe(
				`/uu-dai/sale-30-${KEY}`,
			);
			await expect(api().campaignByKey("ffffffff")).rejects.toMatchObject({
				code: "CRM_UNAVAILABLE",
				status: 503,
			});
			await expect(
				createCrmCampaigns({
					client: client(),
					store: createCrmStore(dir),
				}).byKey("ffffffff"),
			).rejects.toBeInstanceOf(CrmCampaignError);
		});
	});
});

describe("admin campaign routes with COMMERCE_SOURCE=crm (QĐ41)", () => {
	afterEach(() => vi.unstubAllEnvs());
	const input = {
		name: "Sale",
		scope: "products",
		targetIds: ["p1"],
		percent: 10,
		startsAt: "2026-11-01T00:00:00Z",
		endsAt: "2026-11-02T00:00:00Z",
		allowCoupon: false,
	};
	function handler(commerceSource?: string) {
		const dataDir = mkdtempSync(join(tmpdir(), "admin-campaign-crm-"));
		const origin = "http://localhost";
		vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
		vi.stubEnv("ADMIN_ACCOUNTS", `staff:${hashPassword("password-long-123")}`);
		const handle = createAdminHandler({
			dataDir,
			origin,
			mode: "fixture",
			commerceSource,
			campaignCatalog: () => [
				{
					id: "p1",
					slug: "p1",
					name: "P1",
					categoryId: "cat",
					variants: [{ id: "v1", unitPrice: 1000 }],
				},
			],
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
					body: body === undefined ? undefined : JSON.stringify(body),
				}),
				path.split("?")[0].split("/"),
			);
	}
	it("every campaign write → 410 moved_to_crm, nothing saved; reads as before", async () => {
		const call = handler("crm");
		for (const [path, body] of [
			["campaigns/save", input],
			["campaigns/preview", input],
			["campaigns/state", {}],
			["campaigns/delete", {}],
			["campaigns/save", "not json"],
			["campaign-targets", {}],
		] as const) {
			const r = await call(path, body);
			expect([path, r.status]).toEqual([path, 410]);
			expect(await r.json()).toEqual({ error: { code: "moved_to_crm" } });
		}
		const list = await call("campaigns");
		expect(list.status).toBe(200);
		expect((await list.json()).data.items).toEqual([]);
		// Still behind the staff login.
		expect((await call("campaigns/save", input, false)).status).toBe(401);
	});
	it("fixture (or unset) → the website saves as before", async () => {
		for (const source of ["fixture", undefined]) {
			const call = handler(source);
			const r = await call("campaigns/save", input);
			expect(r.status).toBe(200);
			expect((await r.json()).data).toMatchObject({
				name: "Sale",
				state: "draft",
			});
		}
	});
});
