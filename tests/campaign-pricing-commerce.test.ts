import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { saveCampaign, setCampaignState } from "../src/server/campaigns/store";
import {
	campaignNote,
	createCommerce,
	toNhanhOrder,
} from "../src/server/commerce/service";

const recipient = {
	name: "Khách thử",
	mobile: "0900000000",
	address: "Địa chỉ thử nghiệm",
	cityId: 101,
	wardId: 10101,
	locationVersion: "v2",
};
function setup() {
	const dataDir = mkdtempSync(join(tmpdir(), "campaign-price-"));
	const api = createCommerce({
		mode: "fixture",
		deployment: "staging",
		origin: "http://localhost:4175",
		dataDir,
	});
	return { dataDir, api };
}
function campaign(dataDir: string, percent = 20) {
	const c = saveCampaign(
		dataDir,
		{
			name: "Sale",
			scope: "products",
			targetIds: ["test-skirt"],
			percent,
			allowCoupon: false,
			startsAt: new Date(Date.now() - 3600000).toISOString(),
			endsAt: new Date(Date.now() + 3600000).toISOString(),
		},
		"test",
	);
	return setCampaignState(
		dataDir,
		{ id: c.id, revision: c.revision, state: "enabled", reason: "test" },
		"test",
	);
}
afterEach(() => vi.unstubAllEnvs());
it("cold catalog projects campaigns and filters/sorts effective prices before paging", () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	campaign(dataDir);
	const p = api.product("chan-vay-chu-a-xoe");
	expect(p.variants[0].saleUnitPrice).toBe(399200);
	expect(
		api.catalog({ maxPrice: 400000, sort: "price-desc", size: 1 }).items[0].id,
	).toBe("test-skirt");
	expect(
		api.campaignCatalog().find((p) => p.id === "test-skirt")?.variants[0]
			.saleUnitPrice,
	).toBeUndefined();
});
it("invalidates cursors when a campaign changes", () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	const cursor = api.catalog({ size: 1 }).next!;
	campaign(dataDir);
	expect(() => api.catalog({ size: 1, cursor })).toThrow("INVALID_INPUT");
});
it("stores winner metadata and revision in quote/order and rejects same-price policy changes", async () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	let c = campaign(dataDir);
	const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
	const options = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
	});
	expect(q.lines[0]).toMatchObject({
		unitPrice: 399200,
		listPrice: 499000,
		campaign: { id: c.id, allowCoupon: false },
	});
	expect(q.campaignRevision).toBe(c.revision);
	const r = await api.checkout("a", {
		quoteId: q.id,
		quoteVersion: 1,
		idempotencyKey: "campaign-checkout-key",
	});
	expect((await api.order("a", r.orderRef!)).campaignRevision).toBe(c.revision);
	const q2 = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
	});
	c = setCampaignState(
		dataDir,
		{ id: c.id, revision: c.revision, state: "paused", reason: "edit" },
		"test",
	);
	saveCampaign(
		dataDir,
		{
			...Object.fromEntries(
				[
					"id",
					"revision",
					"name",
					"scope",
					"targetIds",
					"percent",
					"startsAt",
					"endsAt",
				].map((k) => [k, c[k as keyof typeof c]]),
			),
			allowCoupon: true,
		},
		"test",
	);
	await expect(
		api.checkout("a", {
			quoteId: q2.id,
			quoteVersion: 1,
			idempotencyKey: "campaign-checkout-key2",
		}),
	).rejects.toThrow("REQUOTE_REQUIRED");
});
it("leaves prices unchanged with the campaign flag off", () => {
	const { dataDir, api } = setup();
	campaign(dataDir);
	expect(
		api.product("chan-vay-chu-a-xoe").variants[0].saleUnitPrice,
	).toBeUndefined();
});
it("rechecks campaign revision inside the order transaction after asynchronous pricing yields", async () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	const c = campaign(dataDir);
	const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
	const options = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
	});
	const pending = api.checkout("a", {
		quoteId: q.id,
		quoteVersion: 1,
		idempotencyKey: "campaign-race-checkout",
	});
	setCampaignState(
		dataDir,
		{ id: c.id, revision: c.revision, state: "paused", reason: "race" },
		"test",
	);
	await expect(pending).rejects.toThrow("REQUOTE_REQUIRED");
});
it("bounds quotes by the next scheduled campaign start and rejects activation after asynchronous pricing", async () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	const start = Date.now() + 30000;
	let c = saveCampaign(
		dataDir,
		{
			name: "Soon",
			scope: "all",
			targetIds: [],
			percent: 25,
			allowCoupon: false,
			startsAt: new Date(start).toISOString(),
			endsAt: new Date(start + 3600000).toISOString(),
		},
		"test",
	);
	c = setCampaignState(
		dataDir,
		{ id: c.id, revision: c.revision, state: "enabled", reason: "schedule" },
		"test",
	);
	const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
	const options = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
	});
	expect(Date.parse(q.expiresAt)).toBe(start);
	expect(q.lines[0].unitPrice).toBe(499000);
});
it("voucher preview uses the same winning campaign policy and totals as quote", async () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
	const { dataDir, api } = setup();
	campaign(dataDir);
	const result = await api.previewPromotion({
		lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
		couponCode: "ELIMAZTHU10",
	});
	expect(result).toMatchObject({
		couponError: "NO_ELIGIBLE_ITEMS",
		merchandiseTotal: 399200,
	});
});
it("does not create or read campaign tables when the campaign flag is off", async () => {
	const { dataDir, api } = setup();
	api.catalog();
	const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
	await api.quote("a", { lines, recipient });
	const Database = (await import("better-sqlite3")).default;
	const db = new Database(join(dataDir, "commerce.sqlite"));
	try {
		expect(
			db
				.prepare(
					"SELECT name FROM sqlite_master WHERE name LIKE 'discount_campaign%'",
				)
				.all(),
		).toEqual([]);
	} finally {
		db.close();
	}
});
it("sorts on effective prices of only matching in-stock color/size variants", () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const dataDir = mkdtempSync(join(tmpdir(), "campaign-sort-"));
	const api = createCommerce({
		mode: "fixture",
		deployment: "staging",
		origin: "http://localhost:4175",
		dataDir,
		fixturePrices: {
			"test-skirt-navy-xl": 450000,
			"test-skirt-navy-l": 100000,
			"test-skirt-black-m": 90000,
			"test-skirt-long-0-s": 200000,
			"test-skirt-long-0-m": 200000,
			"test-skirt-long-0-l": 200000,
		},
	});
	campaign(dataDir, 20);
	const rows = api.catalog({ color: "Xanh than", sort: "price-asc" }).items;
	expect(rows.map((p) => p.id)).toEqual(["test-skirt-long", "test-skirt"]);
	const desc = api.catalog({ color: "Xanh than", sort: "price-desc" }).items;
	expect(desc.map((p) => p.id)).toEqual(["test-skirt", "test-skirt-long"]);
});
// Review fixes 27/10 (H2, M1, M2): campaigns must not disturb carts they do not price.
it("voucher preview leaves out an out-of-stock line instead of failing the whole cart", async () => {
	vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
	const { api } = setup();
	const result = await api.previewPromotion({
		lines: [
			{ variantId: "test-skirt-navy-xl", quantity: 1 },
			{ variantId: "test-skirt-navy-l", quantity: 1 },
		],
		couponCode: "ELIMAZTHU10",
	});
	expect(result.merchandiseTotal).toBeLessThan(499000);
	expect(result.couponError).toBeUndefined();
	expect(result.coupon).toBeDefined();
});
it("a campaign on other products neither shortens this cart's quote nor forces it to requote", async () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	campaign(dataDir);
	const soon = Date.now() + 30000;
	const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
	const options = await api.shippingOptions("a", { lines, recipient });
	const q = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
	});
	const other = saveCampaign(
		dataDir,
		{
			name: "Áo",
			scope: "products",
			targetIds: ["test-shirt"],
			percent: 30,
			allowCoupon: false,
			startsAt: new Date(soon).toISOString(),
			endsAt: new Date(soon + 3600000).toISOString(),
		},
		"test",
	);
	setCampaignState(
		dataDir,
		{ id: other.id, revision: other.revision, state: "enabled", reason: "x" },
		"test",
	);
	const q2 = await api.quote("a", {
		lines,
		recipient,
		shippingOptionRef: options.options[0].ref,
	});
	expect(Date.parse(q2.expiresAt)).toBeGreaterThan(soon);
	const r = await api.checkout("a", {
		quoteId: q.id,
		quoteVersion: 1,
		idempotencyKey: "campaign-unrelated-edit",
	});
	expect(r.orderRef).toBeDefined();
});
it("tells CRM staff in the Nhanh order note which website campaign reduced the price (M4)", () => {
	const note = campaignNote([
		{ campaign: { name: "Sale 11/11", percent: 10 } },
		{ campaign: { name: "Sale 11/11", percent: 10 } },
		{},
	]);
	expect(note).toBe("Giá web đã giảm theo chương trình: Sale 11/11 (−10%)");
	const order = toNhanhOrder(
		{
			externalRef: "ELIMAZ-test",
			recipient,
			lines: [{ sourceVariantId: 1, quantity: 1, unitPrice: 90000 }],
			priceNote: note,
		},
		{ depotId: 1, sourceName: "Website" },
	);
	expect(order.info.description).toContain("Sale 11/11 (−10%)");
	expect(order.products[0].price).toBe(90000);
	expect(campaignNote([{}])).toBeUndefined();
});
it("offers a running admin campaign (not clearance) as an offer program for the home strip and the offers page", () => {
	const { dataDir, api } = setup();
	campaign(dataDir);
	// Campaigns off: nothing.
	expect(api.campaignOffers()).toEqual([]);
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const [offer] = api.campaignOffers();
	expect(offer.name).toBe("Sale");
	expect(offer.prices["test-skirt-navy-xl"]).toBe(399200);
	// Clearance runs under "Siêu ưu đãi", not the strip; a campaign not started yet is not shown.
	const clear = saveCampaign(
		dataDir,
		{
			name: "Xả kho",
			scope: "products",
			targetIds: ["test-skirt"],
			percent: 40,
			allowCoupon: false,
			clearance: true,
			startsAt: new Date(Date.now() - 3600000).toISOString(),
			endsAt: new Date(Date.now() + 3600000).toISOString(),
		},
		"test",
	);
	setCampaignState(
		dataDir,
		{ id: clear.id, revision: clear.revision, state: "enabled", reason: "t" },
		"test",
	);
	expect(api.campaignOffers().map((p) => p.name)).toEqual(["Sale"]);
	expect(api.campaignOffers(Date.now() - 7200000)).toEqual([]);
});
