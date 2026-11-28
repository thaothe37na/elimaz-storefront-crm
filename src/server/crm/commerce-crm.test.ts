// The commerce service with COMMERCE_SOURCE=crm (Task 211, M5-28): the catalogue comes from the local CRM copy,
// orders go through the CRM (Task 212, orders.test.ts). [WB02], [WB09], [WB14]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { productSchema } from "../../features/commerce/contracts";
import {
	crmProduct,
	crmVariant,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { catalogAll } from "../commerce/read";
import { createCommerce } from "../commerce/service";
import { createCatalogSync } from "./catalog-sync";
import { createCrmClient } from "./client";
import { CRM_VARIANT_PREFIX } from "./mapping";
import { commerceMode } from "./settings";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";
import { LEGACY_SOURCE } from "../../features/checkout/legacy-source";

describe("commerceMode: which source createCommerce opens", () => {
	it.each([
		[{}, "fixture"],
		// Task 222: COMMERCE_SOURCE only, "crm" or "fixture". The removed COMMERCE_MODE and the old source name read as
		// fixture, which createCommerce refuses on live or a public origin (FIXTURE_NOT_ALLOWED, test below).
		[{ COMMERCE_MODE: LEGACY_SOURCE }, "fixture"],
		[{ COMMERCE_MODE: "crm" }, "fixture"],
		[{ COMMERCE_SOURCE: "bogus", COMMERCE_MODE: LEGACY_SOURCE }, "fixture"],
		[{ COMMERCE_SOURCE: "crm", COMMERCE_MODE: LEGACY_SOURCE }, "crm"],
		[{ COMMERCE_SOURCE: LEGACY_SOURCE }, "fixture"],
		[{ COMMERCE_SOURCE: "fixture", COMMERCE_MODE: LEGACY_SOURCE }, "fixture"],
		[{ COMMERCE_SOURCE: " CRM " }, "crm"],
	])("%j → %s", (env, mode) => {
		expect(commerceMode(env)).toBe(mode);
	});
});

describe("createCommerce in crm mode", () => {
	let crm: FakeCrm;
	let dir: string;
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-commerce-"));
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [
			crmProduct(1, { name: "Đầm suông", code: "DS01" }),
			crmProduct(2, {
				variants: [
					crmVariant(2, 0, { status: "discontinued", sellable: false }),
					crmVariant(2, 1),
				],
			}),
		];
	});
	afterEach(async () => {
		resetCrmRuntimes();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const client = () =>
		createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
			timeoutMs: 300,
		});
	const api = () =>
		createCommerce({
			mode: "crm",
			deployment: "live",
			origin: "https://elimaz.com.vn",
			dataDir: dir,
			crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
			crmBackground: false,
		});
	const synced = async () => {
		await createCatalogSync({
			client: client(),
			store: createCrmStore(dir),
		}).tick();
	};

	it("lists the CRM products with the public product shape [WB02]", async () => {
		await synced();
		const items = catalogAll(api());
		expect(items).toHaveLength(2);
		for (const p of items)
			expect(productSchema.safeParse(p).success).toBe(true);
		expect(JSON.stringify(items)).not.toContain("sourceModelId");
		const p = api().product("dam-suong-ds01");
		expect(p.name).toBe("Đầm suông");
		expect(p.categoryName).toBe("Váy công sở");
	});

	it("a discontinued variant is not in the list nor in the cart [WB09]", async () => {
		await synced();
		const hidden = CRM_VARIANT_PREFIX + variantId(2, 0);
		const cart = api().cartProducts([
			hidden,
			CRM_VARIANT_PREFIX + variantId(2, 1),
		]);
		expect(cart.unavailableVariantIds).toEqual([hidden]);
	});

	it("the CRM down: the catalogue still comes from the copy [WB14]", async () => {
		await synced();
		crm.down();
		expect(catalogAll(api())).toHaveLength(2);
		expect(await api().addresses()).toHaveLength(2);
	});

	it("no copy yet → CRM_UNAVAILABLE (503), never fixture products", () => {
		expect(() => api().catalog({})).toThrow(
			expect.objectContaining({ code: "CRM_UNAVAILABLE", status: 503 }),
		);
	});

	it("missing CRM settings → CRM_UNAVAILABLE (503)", () => {
		const saved = { ...process.env };
		try {
			delete process.env.CRM_API_URL;
			delete process.env.CRM_SERVICE_KEY;
			process.env.COMMERCE_SOURCE = "crm";
			expect(() =>
				createCommerce({
					mode: "crm",
					deployment: "live",
					origin: "https://elimaz.com.vn",
					dataDir: dir,
				}),
			).toThrow(
				expect.objectContaining({ code: "CRM_UNAVAILABLE", status: 503 }),
			);
		} finally {
			process.env = saved;
		}
	});

	it("an order left PROCESSING by the old POS in the same data folder is not resent, marked or alerted in crm mode", async () => {
		await synced();
		const sentAt = Date.now() - 30 * 60_000;
		const row = {
			owner: "owner-1",
			fingerprint: "f",
			sourceOrderRef: "ELIMAZ-old",
			result: { status: "PROCESSING" },
			[LEGACY_SOURCE]: {
				appOrderId: "ELIMAZ-old",
				createdAt: sentAt,
				payload: { x: 1 },
			},
		};
		const db = new Database(join(dir, "commerce.sqlite"));
		db.exec(
			"CREATE TABLE IF NOT EXISTS intents(id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)))",
		);
		db.prepare("INSERT INTO intents(id,owner,payload) VALUES(?,?,?)").run(
			"k-old",
			"owner-1",
			JSON.stringify(row),
		);
		expect(await api().recoverStuck(Date.now() + 3600_000)).toBe(0);
		const after = db
			.prepare("SELECT payload FROM intents WHERE id=?")
			.get("k-old") as { payload: string };
		db.close();
		expect(JSON.parse(after.payload)).toEqual(row);
		expect(crm.requests.some((r) => r.operation === "webCreateOrder")).toBe(
			false,
		);
	});

	it("checkout is open in crm mode (Task 212); an unknown quote sends nothing", async () => {
		await synced();
		await expect(
			api().checkout("owner-1", {
				quoteId: "00000000-0000-4000-8000-000000000001",
				quoteVersion: 1,
				idempotencyKey: "k".repeat(20),
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
		expect(crm.requests.some((r) => r.operation === "webCreateOrder")).toBe(
			false,
		);
	});
});
