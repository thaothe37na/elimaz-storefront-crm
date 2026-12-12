import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
	catalogFiltersFromSearch,
	catalogSearch,
} from "../src/features/catalog/filters";
import {
	campaignKey,
	campaignKeyOf,
	campaignPath,
	campaignSlug,
} from "../src/features/promotions/campaign-link";
import { saveCampaign, setCampaignState } from "../src/server/campaigns/store";
import { createCommerce } from "../src/server/commerce/service";

// Owner 05/11: one shareable link per discount campaign, listing the models it covers.
it("builds the link from the name and the first 8 hex of the id, and reads the id part back", () => {
	const c = {
		id: "FFA3155F-790a-4556-ab0d-c3157658ff83",
		name: "Flash sale 11.11",
	};
	expect(campaignKey(c.id)).toBe("ffa3155f");
	expect(campaignSlug(c)).toBe("flash-sale-11-11-ffa3155f");
	expect(campaignPath(c)).toBe("/uu-dai/flash-sale-11-11-ffa3155f");
	expect(campaignSlug({ id: c.id, name: "Đồ ngủ: giảm sâu!" })).toBe(
		"do-ngu-giam-sau-ffa3155f",
	);
	expect(campaignSlug({ id: c.id, name: "!!!" })).toBe("ffa3155f");
	expect(campaignSlug({ id: c.id, name: "a".repeat(120) })).toBe(
		`${"a".repeat(60)}-ffa3155f`,
	);
	// A renamed campaign: the old name part still names the same id.
	expect(campaignKeyOf("ten-cu-ffa3155f")).toBe("ffa3155f");
	expect(campaignKeyOf("ffa3155f")).toBe("ffa3155f");
	expect(campaignKeyOf("flash-sale")).toBeNull();
	expect(campaignKeyOf("flash-sale-ffa3155")).toBeNull();
	expect(campaignKeyOf("flash-sale-ffa3155g")).toBeNull();
});
it("round-trips the campaign filter in the list URL and rejects a bad id", () => {
	const id = "ffa3155f-790a-4556-ab0d-c3157658ff83";
	const query = catalogSearch({ campaign: id, color: "Đen" });
	expect(catalogFiltersFromSearch(query)).toEqual({
		campaign: id,
		color: "Đen",
	});
	expect(() =>
		catalogFiltersFromSearch(new URLSearchParams({ campaign: "x" })),
	).toThrow();
});

afterEach(() => vi.unstubAllEnvs());
function setup() {
	const dataDir = mkdtempSync(join(tmpdir(), "campaign-link-"));
	return {
		dataDir,
		api: createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://localhost:4175",
			dataDir,
		}),
	};
}
function campaign(
	dataDir: string,
	input: Partial<{ scope: string; targetIds: string[]; startsAt: string }>,
	state?: "enabled" | "paused",
) {
	const c = saveCampaign(
		dataDir,
		{
			name: "Sale",
			scope: "products",
			targetIds: ["test-skirt"],
			percent: 20,
			allowCoupon: false,
			startsAt: new Date(Date.now() - 3600000).toISOString(),
			endsAt: new Date(Date.now() + 3600000).toISOString(),
			...input,
		},
		"test",
	);
	return state
		? setCampaignState(
				dataDir,
				{ id: c.id, revision: c.revision, state, reason: "test" },
				"test",
			)
		: c;
}
it("lists exactly the models a campaign covers, in any state, and nothing for an unknown id", () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	const all = api.catalog({ size: 100 });
	const products = campaign(dataDir, {}, "enabled");
	expect(api.catalog({ campaign: products.id }).items.map((p) => p.id)).toEqual(
		["test-skirt"],
	);
	// Not started yet: still listed (the page shows them at today's price).
	const later = campaign(dataDir, {
		startsAt: new Date(Date.now() + 1800000).toISOString(),
	});
	expect(api.catalog({ campaign: later.id }).total).toBe(1);
	const shop = campaign(dataDir, { scope: "all", targetIds: [] }, "enabled");
	expect(api.catalog({ campaign: shop.id, size: 100 }).total).toBe(all.total);
	const category = all.items[0].categoryId;
	const inCategory = campaign(
		dataDir,
		{ scope: "categories", targetIds: [category] },
		"paused",
	);
	const listed = api.catalog({ campaign: inCategory.id, size: 100 }).items;
	expect(listed.length).toBeGreaterThan(0);
	expect(listed.every((p) => p.categoryId === category)).toBe(true);
	// Filters still apply inside the campaign.
	expect(
		api.catalog({ campaign: shop.id, categoryId: category, size: 100 }).total,
	).toBe(api.catalog({ categoryId: category, size: 100 }).total);
	expect(
		api.catalog({ campaign: "00000000-0000-4000-8000-000000000000" }).total,
	).toBe(0);
	// Without the filter the list is unchanged.
	expect(api.catalog({ size: 100 }).total).toBe(all.total);
});
it("keeps a cursor bound to its campaign", () => {
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const { dataDir, api } = setup();
	const shop = campaign(dataDir, { scope: "all", targetIds: [] }, "enabled");
	const cursor = api.catalog({ campaign: shop.id, size: 1 }).next!;
	expect(
		api.catalog({ campaign: shop.id, size: 1, cursor }).items,
	).toHaveLength(1);
	expect(() => api.catalog({ size: 1, cursor })).toThrow("INVALID_INPUT");
});
