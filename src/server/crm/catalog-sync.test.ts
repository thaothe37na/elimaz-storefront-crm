// Local copy of the CRM web catalogue (Task 211, M5-28), against the fake CRM: [WB02] price change reaches the
// site after one sync round, [WB09] discontinued variants hidden, [WB14] the site keeps selling from the copy while
// the CRM is down and staff are told once after 10 minutes.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	crmProduct,
	crmVariant,
	productId,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import {
	type FakeCrm,
	startFakeCrm,
	times,
} from "../../../tests/support/fake-crm";
import { LEGACY_SOURCE } from "../../features/checkout/legacy-source";
import { createCatalogSync } from "./catalog-sync";
import { createCrmClient } from "./client";
import { CRM_VARIANT_PREFIX } from "./mapping";
import { CrmSourceError, createCrmSource, resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

let crm: FakeCrm;
let dir: string;
let clock: number;
let alerts: string[];
const T0 = Date.parse("2026-11-25T03:00:00Z");

beforeEach(async () => {
	crm = await startFakeCrm();
	dir = mkdtempSync(join(tmpdir(), "crm-sync-"));
	clock = T0;
	alerts = [];
	crm.state.taxonomy = sampleTaxonomy;
	crm.state.locations = sampleLocations;
});
afterEach(async () => {
	resetCrmRuntimes();
	await crm.close();
	rmSync(dir, { recursive: true, force: true });
});

const client = (timeoutMs = 1000) =>
	createCrmClient({ baseUrl: crm.url, serviceKey: crm.serviceKey, timeoutMs });
function sync(c = client()) {
	return createCatalogSync({
		client: c,
		store: createCrmStore(dir),
		now: () => clock,
		notify: (text) => {
			alerts.push(text);
		},
	});
}
function source(c = client()) {
	return createCrmSource(
		{
			dataDir: dir,
			background: false,
			now: () => clock,
			notify: (text) => {
				alerts.push(text);
			},
		},
		c,
	);
}
const seed = (n: number) =>
	Array.from({ length: n }, (_, i) => crmProduct(i + 1));
const ops = (name: string) => crm.requests.filter((r) => r.operation === name);

describe("first start: full catalogue by pages", () => {
	it("450 products in the CRM → 450 in the copy (3 pages of ≤ 200)", async () => {
		crm.state.products = seed(450);
		await sync().tick();
		expect(createCrmStore(dir).count()).toBe(450);
		const pages = ops("webCatalogProducts");
		expect(pages).toHaveLength(3);
		expect(pages.every((r) => r.query.limit === "200")).toBe(true);
		expect(pages.map((r) => r.query.cursor)).toEqual([undefined, "200", "400"]);
		expect(source().catalog().products).toHaveLength(450);
	});

	it("before the first copy, the catalogue is unavailable (never empty or fixture)", () => {
		expect(() => source().catalog()).toThrow(CrmSourceError);
	});

	it("a failed page leaves no half copy", async () => {
		crm.state.products = seed(450);
		crm.script("webCatalogProducts", { kind: "ok" }, { kind: "drop" });
		await sync().tick();
		expect(createCrmStore(dir).count()).toBe(0);
		expect(() => source().catalog()).toThrow(CrmSourceError);
	});
});

describe("change feed every 15 s", () => {
	it("a price changed in the CRM shows after one sync round [WB02]", async () => {
		crm.state.products = seed(3);
		const s = sync();
		await s.tick();
		const before = source()
			.catalog()
			.products.find((p) => p.sourceModelId === productId(2))!;
		expect(before.variants[0].unitPrice).toBe(450_000);

		crm.state.products[1] = crmProduct(2, {
			variants: [crmVariant(2, 0, { price: 399_000 })],
			version: 2,
		});
		crm.state.changedProductIds = [productId(2)];
		clock += 15_000;
		await s.tick();
		const changes = ops("webCatalogChanges");
		expect(changes).toHaveLength(1);
		// since = first copy time − 90 s (clock skew margin); later rounds use the CRM's until − 90 s.
		expect(changes[0].query.since).toBe(new Date(T0 - 90_000).toISOString());
		const byIds = ops("webCatalogProducts").filter((r) => r.query.ids);
		expect(byIds.map((r) => r.query.ids)).toEqual([productId(2)]);
		const after = source()
			.catalog()
			.products.find((p) => p.sourceModelId === productId(2))!;
		expect(after.variants.map((v) => v.unitPrice)).toEqual([399_000]);
	});

	it("measurements entered in the CRM reach the product after one sync round (CRM Task 516)", async () => {
		crm.state.products = seed(2);
		const s = sync();
		await s.tick();
		const read = () =>
			source()
				.catalog()
				.products.find((p) => p.sourceModelId === productId(2))!;
		expect(read()).not.toHaveProperty("measureCm");

		crm.state.products[1] = crmProduct(2, {
			measureCm: { length: 88, width: 20 },
			version: 2,
		});
		crm.state.changedProductIds = [productId(2)];
		clock += 15_000;
		await s.tick();
		expect(read().measureCm).toEqual({ length: 88, width: 20 });

		// Staff clear the figures (CRM sends no measureCm) → the row goes too.
		crm.state.products[1] = crmProduct(2, { version: 3 });
		crm.state.changedProductIds = [productId(2)];
		clock += 15_000;
		await s.tick();
		expect(read()).not.toHaveProperty("measureCm");
	});

	it("next round asks from the CRM's until − 90 s, and not before 15 s", async () => {
		crm.state.products = seed(1);
		const s = sync();
		await s.tick();
		crm.handle("webCatalogChanges", () => ({
			status: 200,
			body: {
				productIds: [],
				until: "2026-11-25T03:00:10.000Z",
				hasMore: false,
			},
		}));
		clock += 15_000;
		await s.tick();
		clock += 5_000;
		await s.tick(); // too early: no request
		clock += 10_000;
		await s.tick();
		expect(ops("webCatalogChanges").map((r) => r.query.since)).toEqual([
			new Date(T0 - 90_000).toISOString(),
			"2026-11-25T02:58:40.000Z",
		]);
	});

	it("an id the CRM no longer returns (deleted, seller stopped) leaves the copy", async () => {
		crm.state.products = seed(3);
		const s = sync();
		await s.tick();
		crm.state.products = crm.state.products.filter(
			(p) => p.id !== productId(3),
		);
		crm.state.changedProductIds = [productId(3)];
		clock += 15_000;
		await s.tick();
		expect(createCrmStore(dir).count()).toBe(2);
		expect(
			source()
				.catalog()
				.products.map((p) => p.sourceModelId),
		).not.toContain(productId(3));
	});

	it("more than 100 changed ids are fetched 100 at a time", async () => {
		crm.state.products = seed(250);
		const s = sync();
		await s.tick();
		crm.state.changedProductIds = crm.state.products.map((p) => p.id);
		clock += 15_000;
		await s.tick();
		const byIds = ops("webCatalogProducts").filter((r) => r.query.ids);
		expect(byIds.map((r) => r.query.ids.split(",").length)).toEqual([
			100, 100, 50,
		]);
	});

	it("hasMore → asks again from until − 90 s in the same round", async () => {
		crm.state.products = seed(2);
		const s = sync();
		await s.tick();
		crm.handle("webCatalogChanges", (req) => ({
			status: 200,
			body:
				req.query.since === new Date(T0 - 90_000).toISOString()
					? {
							productIds: [productId(1)],
							until: "2026-11-25T03:00:05.000Z",
							hasMore: true,
						}
					: {
							productIds: [productId(2)],
							until: "2026-11-25T03:00:09.000Z",
							hasMore: false,
						},
		}));
		clock += 15_000;
		await s.tick();
		expect(ops("webCatalogChanges").map((r) => r.query.since)).toEqual([
			new Date(T0 - 90_000).toISOString(),
			"2026-11-25T02:58:35.000Z",
		]);
	});

	it("hasMore while until does not move → reloads the whole catalogue", async () => {
		crm.state.products = seed(2);
		const s = sync();
		await s.tick();
		crm.handle("webCatalogChanges", () => ({
			status: 200,
			body: {
				productIds: [productId(1)],
				until: "2026-11-25T03:00:05.000Z",
				hasMore: true,
			},
		}));
		const pagesBefore = ops("webCatalogProducts").filter(
			(r) => !r.query.ids,
		).length;
		clock += 15_000;
		await s.tick();
		expect(ops("webCatalogChanges")).toHaveLength(2);
		expect(ops("webCatalogProducts").filter((r) => !r.query.ids).length).toBe(
			pagesBefore + 1,
		);
	});
});

describe("CRM down [WB14]", () => {
	it("the catalogue keeps coming from the copy; staff told once after 10 minutes; told again only after a recovery", async () => {
		crm.state.products = seed(5);
		const s = sync(client(300));
		await s.tick();
		crm.down();
		for (let i = 0; i < 39; i++) {
			clock += 15_000;
			await s.tick();
		}
		// 9 min 45 s: still silent, still serving.
		expect(alerts).toHaveLength(0);
		expect(source(client(300)).catalog().products).toHaveLength(5);
		clock += 15_000;
		await s.tick();
		expect(alerts).toHaveLength(1);
		expect(alerts[0]).toContain("CRM");
		expect(alerts[0]).not.toContain(crm.serviceKey);
		for (let i = 0; i < 10; i++) {
			clock += 15_000;
			await s.tick();
		}
		expect(alerts).toHaveLength(1);
		crm.up();
		clock += 15_000;
		await s.tick();
		crm.down();
		for (let i = 0; i < 41; i++) {
			clock += 15_000;
			await s.tick();
		}
		expect(alerts).toHaveLength(2);
	});

	it("503 answers count as down too, and the copy still serves", async () => {
		crm.state.products = seed(2);
		const s = sync();
		await s.tick();
		crm.script(
			"webCatalogChanges",
			...times(50, { kind: "error", status: 503, error: "busy" }),
		);
		for (let i = 0; i < 41; i++) {
			clock += 15_000;
			await s.tick();
		}
		expect(alerts).toHaveLength(1);
		expect(source().catalog().products).toHaveLength(2);
	});
});

describe("catalogue cache", () => {
	it("a round with nothing changed does not invalidate the built catalogue", async () => {
		crm.state.products = seed(2);
		const s = sync();
		await s.tick();
		const store = createCrmStore(dir);
		const before = store.revision();
		clock += 15_000;
		await s.tick();
		expect(ops("webCatalogChanges")).toHaveLength(1);
		expect(store.revision()).toBe(before);
		const first = source().catalog();
		expect(source().catalog().products).toBe(first.products);
	});
});

describe("taxonomy (5 min, ETag), sold 30 days (10 min), locations (1 day, ETag)", () => {
	it("refreshes on their own schedule and sends the stored ETag", async () => {
		crm.state.products = seed(1);
		const s = sync();
		await s.tick();
		expect(ops("webCatalogTaxonomy")).toHaveLength(1);
		expect(ops("webSold30d")).toHaveLength(1);
		expect(ops("webLocations")).toHaveLength(1);
		clock += 5 * 60_000;
		await s.tick();
		expect(ops("webCatalogTaxonomy")).toHaveLength(2);
		expect(ops("webCatalogTaxonomy")[1].headers["if-none-match"]).toMatch(
			/^"[0-9a-f]{64}"$/,
		);
		expect(ops("webSold30d")).toHaveLength(1);
		clock += 5 * 60_000;
		await s.tick();
		expect(ops("webSold30d")).toHaveLength(2);
		expect(ops("webLocations")).toHaveLength(1);
		clock += 24 * 3600_000;
		await s.tick();
		expect(ops("webLocations")).toHaveLength(2);
		expect(ops("webLocations")[1].headers["if-none-match"]).toMatch(
			/^"[0-9a-f]{64}"$/,
		);
	});

	it("304 keeps the stored taxonomy; a new one replaces it", async () => {
		crm.state.products = seed(1);
		const s = sync();
		await s.tick();
		clock += 5 * 60_000;
		await s.tick();
		expect(
			source()
				.catalog()
				.categories.map((c) => c.name),
		).toEqual(["Váy đầm", "Váy công sở"]);
		crm.state.taxonomy = {
			...sampleTaxonomy,
			categories: sampleTaxonomy.categories.map((c) =>
				c.name === "Váy công sở" ? { ...c, name: "Váy văn phòng" } : c,
			),
		};
		clock += 5 * 60_000;
		await s.tick();
		expect(
			source()
				.catalog()
				.categories.map((c) => c.name),
		).toEqual(["Váy đầm", "Váy văn phòng"]);
	});

	it("units sold over 30 days add up per product", async () => {
		crm.state.products = seed(1);
		crm.state.sold = [
			{ productId: productId(1), variantId: variantId(1, 0), sold: 3 },
			{ productId: productId(1), variantId: variantId(1, 1), sold: 2 },
		];
		await sync().tick();
		expect(source().catalog().products[0].soldRecently).toBe(5);
	});
});

describe("createCrmSource: what checkout reads", () => {
	beforeEach(async () => {
		crm.state.products = [
			crmProduct(1, {
				variants: [
					crmVariant(1, 0, { weightGrams: 300 }),
					crmVariant(1, 1, { status: "discontinued", sellable: false }),
					crmVariant(1, 2, { available: false }),
				],
			}),
		];
		await sync().tick();
	});

	it("a discontinued variant cannot be ordered [WB09]", () => {
		const s = source();
		expect(s.sourceVariant(CRM_VARIANT_PREFIX + variantId(1, 1))).toBeNull();
		expect(s.sourceVariant(CRM_VARIANT_PREFIX + variantId(1, 0))).toMatchObject(
			{
				publication: "SELLABLE",
				unitPrice: 450_000,
				weightGrams: 300,
			},
		);
		// A variant id from before the CRM (an old cart line) is not orderable.
		expect(s.sourceVariant(`${LEGACY_SOURCE}-${123}`)).toBeNull();
		expect(s.sourceVariant(CRM_VARIANT_PREFIX + "not-a-uuid")).toBeNull();
	});

	it("liveAvailable: the CRM's count when few are left (lowStockQuantity, Task 676), else 3 for low", async () => {
		crm.state.lowStock.add(variantId(1, 0));
		crm.state.lowStockQuantity.set(variantId(1, 0), 2);
		const s = source();
		const id = CRM_VARIANT_PREFIX + variantId(1, 0);
		expect((await s.liveAvailable([id])).get(id)).toBe(2);
		// An answer without the count (a CRM before Task 676): the upper bound of low.
		crm.state.lowStockQuantity.clear();
		clock += 6_000;
		expect((await s.liveAvailable([id])).get(id)).toBe(3);
	});

	it("liveAvailable asks the CRM and remembers the answer 5 s", async () => {
		crm.state.lowStock.add(variantId(1, 0));
		const s = source();
		const ids = [
			CRM_VARIANT_PREFIX + variantId(1, 0),
			CRM_VARIANT_PREFIX + variantId(1, 2),
			`${LEGACY_SOURCE}-5`,
		];
		const first = await s.liveAvailable(ids);
		expect([...first]).toEqual([
			[ids[0], 3],
			[ids[1], 0],
			[ids[2], 0],
		]);
		expect(ops("webAvailability")).toHaveLength(1);
		expect(ops("webAvailability")[0].query.variantIds.split(",")).toEqual([
			variantId(1, 0),
			variantId(1, 2),
		]);
		clock += 4_000;
		await s.liveAvailable(ids);
		expect(ops("webAvailability")).toHaveLength(1);
		clock += 2_000;
		await s.liveAvailable(ids);
		expect(ops("webAvailability")).toHaveLength(2);
	});

	it("liveAvailable with the CRM unreachable fails (checkout must not guess stock)", async () => {
		crm.down();
		await expect(
			source(client(200)).liveAvailable([CRM_VARIANT_PREFIX + variantId(1, 0)]),
		).rejects.toBeInstanceOf(CrmSourceError);
	});

	it("addresses and validLocation come from the CRM's administrative units", async () => {
		const s = source();
		expect(await s.addresses()).toEqual([
			{ id: 1, parentId: null, name: "Thành phố Hà Nội" },
			{ id: 79, parentId: null, name: "Thành phố Hồ Chí Minh" },
		]);
		expect((await s.addresses(79)).map((w) => w.name)).toEqual([
			"Phường Sài Gòn",
		]);
		expect(s.validLocation(1, 4)).toBe(true);
		expect(s.validLocation(79, 4)).toBe(false);
		expect(s.validLocation(2, 4)).toBe(false);
	});

	it("no locations yet and the CRM failing: asks again at most every 30 s", async () => {
		const store = createCrmStore(dir);
		store.setState("locations", "");
		crm.script(
			"webLocations",
			{ kind: "error", status: 503, error: "busy" },
			{ kind: "error", status: 503, error: "busy" },
		);
		const s = source();
		await expect(s.addresses()).rejects.toBeInstanceOf(CrmSourceError);
		await expect(s.addresses()).rejects.toBeInstanceOf(CrmSourceError);
		expect(ops("webLocations")).toHaveLength(2); // 1 from the first sync, 1 retry
		clock += 30_000;
		await expect(s.addresses()).rejects.toBeInstanceOf(CrmSourceError);
		expect(ops("webLocations")).toHaveLength(3);
		clock += 30_000;
		expect((await s.addresses()).length).toBe(2);
	});

	it("article HTML of a product is kept for its page", async () => {
		const s = source();
		const p = s.catalog().products[0];
		// The sample article is one plain line: a point of the description, no article of its own.
		expect(p.description).toContain("Bài viết");
		expect(s.article(p.id)).toBe("");
		const html = "<h2>Chất liệu</h2><p>Mềm</p>";
		crm.state.products[0] = crmProduct(1, { articleHtml: html, version: 2 });
		crm.state.changedProductIds = [productId(1)];
		clock += 15_000;
		await sync().tick();
		expect(source().article(p.id)).toBe(html);
	});

	it("carriers come from the CRM; promotions give nothing from the copy (Task 213, Task 222)", async () => {
		const s = source();
		// Task 222: the source has no order or shipping-choice calls any more (orders: crm/orders.ts, fees: crm.shipping).
		expect("createOrder" in s || "shippingChoices" in s).toBe(false);
		// Task 214: carriers come from the CRM (webShippingCarriers; none set in this fake → empty list).
		expect(await s.carrierCatalog()).toEqual([]);
		expect(await s.promotions.flashPrograms(clock)).toEqual([]);
		expect(await s.promotions.coupon("ABC")).toBeUndefined();
		expect(s.sourceName).toBe("crm");
	});

	it("never calls the CRM with anything but the web API and its own key", () => {
		expect(
			crm.requests.every(
				(r) =>
					r.path.startsWith("/api/v1/web/") &&
					r.headers.authorization === `Bearer ${crm.serviceKey}`,
			),
		).toBe(true);
	});
});
