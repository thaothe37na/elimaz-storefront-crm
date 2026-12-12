// Task 218 (M5-35): the fixture export for `crm seed-web-fixture` follows the format in docs/tasks/task-218.md
// ("Định dạng tệp fixture cho CRM"): same ids on every run, the fixture's own order, every reference resolvable,
// prices and stock exactly the fixture's, slugs as the website will build them in CRM mode, no personal data.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { slugify } from "../src/features/text";
import * as fixture from "../src/server/commerce/fixture";
import { CRM_VARIANT_PREFIX, mapCrmCatalog } from "../src/server/crm/mapping";
import { crmProduct, crmVariant } from "../tests/support/crm-catalog";
import {
	buildFixtureExport,
	crmVariantId,
	exportJson,
	FIXTURE_NAMESPACE,
	type FixtureExport,
	type FixtureInput,
	fixtureUuid,
	loadFixtureInput,
	uuidV5,
} from "./export-fixture-for-crm";

const root = resolve(import.meta.dirname, "..");
let input: FixtureInput;
let data: FixtureExport;
beforeAll(async () => {
	input = await loadFixtureInput(root);
	data = buildFixtureExport(input);
});

describe("ids", () => {
	it("UUID v5 matches the RFC 4122 test vector", () => {
		// Python: uuid.uuid5(uuid.NAMESPACE_DNS, "www.example.com")
		expect(uuidV5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com")).toBe(
			"2ed6657d-e927-568b-95e1-2665a8aea6a2",
		);
	});
	it("same key → same id; kinds never collide; namespace fixed", () => {
		expect(fixtureUuid("variant", "test-skirt-navy-xl")).toBe(
			fixtureUuid("variant", "test-skirt-navy-xl"),
		);
		expect(fixtureUuid("product", "test-pants")).not.toBe(
			fixtureUuid("category", "test-pants"),
		);
		expect(FIXTURE_NAMESPACE).toBe("6f1d3c2a-8b47-4e59-9a0c-2d5e7f81b3c4");
		// Pinned: an e2e spec or the CRM seed may hard-code it; changing the namespace changes every id.
		expect(fixtureUuid("variant", "test-skirt-navy-xl")).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
	});
	it("crmVariantId is the website's id of the seeded variant (CRM_VARIANT_PREFIX + its UUID)", () => {
		expect(crmVariantId("test-skirt-navy-xl")).toBe(
			CRM_VARIANT_PREFIX + fixtureUuid("variant", "test-skirt-navy-xl"),
		);
	});
	it("the e2e spec loads under Playwright's CommonJS transform: it imports only fixture-uuid.ts, which has no import.meta", () => {
		const spec = readFileSync(join(root, "tests/e2e/crm-outage.spec.ts"), "utf8");
		const local = [...spec.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1]);
		expect(local).toEqual(["../../scripts/fixture-uuid"]);
		const ids = readFileSync(join(root, "scripts/fixture-uuid.ts"), "utf8");
		expect(ids.replace(/\/\/.*$/gm, "")).not.toContain("import.meta");
		expect([...ids.matchAll(/from "([^"]+)"/g)].map((m) => m[1])).toEqual(["node:crypto"]);
	});
	it("every id in the file is unique", () => {
		const ids = [
			data.seller.id,
			...data.categories.map((c) => c.id),
			...data.products.map((p) => p.id),
			...data.products.flatMap((p) => p.variants.map((v) => v.id)),
		];
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe("the fixture as the CRM seed reads it", () => {
	it("version 1, one seller, every category including the empty ones, in fixture order", () => {
		expect(data.version).toBe(1);
		expect(data.namespace).toBe(FIXTURE_NAMESPACE);
		expect(data.seller).toEqual({
			id: fixtureUuid("seller", "elimaz-e2e"),
			key: "elimaz-e2e",
			name: "ELIMAZ (dữ liệu thử nghiệm)",
		});
		expect(data.categories.map((c) => c.key)).toEqual([
			...fixture.categories.map((c) => c.id),
			...fixture.upcomingCategories.map((c) => c.id),
		]);
		expect(data.categories.map((c) => c.position)).toEqual([0, 1, 2, 3, 4, 5]);
		expect(
			data.categories.filter((c) => !c.hasProducts).map((c) => c.key),
		).toEqual(["test-dresses", "test-vests"]);
		for (const c of data.categories) expect(c.slug).toBe(slugify(c.name));
	});
	it("products, variants, prices and stock are exactly the fixture's, in its order", () => {
		expect(data.products.map((p) => p.key)).toEqual(fixture.products.map((p) => p.id));
		for (const [i, p] of data.products.entries()) {
			const f = fixture.products[i];
			expect(p.position).toBe(i);
			expect(p.sellerId).toBe(data.seller.id);
			expect(p.name).toBe(f.name);
			expect(p.status).toBe("active");
			expect(p.categoryIds).toEqual([fixtureUuid("category", f.categoryId)]);
			expect(p.fixtureSlug).toBe(f.slug);
			expect(
				p.variants.map((v) => [v.key, v.color, v.size, v.price, v.stock]),
			).toEqual(f.variants.map((v) => [v.id, v.color, v.size, v.unitPrice, v.available]));
			for (const v of p.variants) {
				expect(v.id).toBe(fixtureUuid("variant", v.key));
				expect(v.sku).toBe(v.key);
				expect(Number.isSafeInteger(v.price) && v.price > 0).toBe(true);
			}
		}
		const skirt = data.products.find((p) => p.key === "test-skirt");
		expect(skirt?.code).toBe("ECV26.002");
		// Out of stock but on sale: the seed keeps the variant with stock 0.
		expect(skirt?.variants.find((v) => v.key === "test-skirt-navy-l")?.stock).toBe(0);
		// A product with no variants stays (the website hides it, as in fixture mode).
		expect(data.products.find((p) => p.key === "test-nightwear")?.variants).toEqual([]);
	});
	it("photos point at the fixture files with their checksum, per colour, in gallery order", () => {
		const s147 = data.products.find((p) => p.key === "test-shirt-147");
		expect(s147?.images.map((img) => [img.position, img.color, img.file])).toEqual([
			[0, "Xanh", "public/media/fixture/product-8.jpg"],
			[1, "Xanh", "public/media/fixture/product-2.jpg"],
			[2, "Xanh", "public/media/fixture/product-3.jpg"],
			[3, "Vàng", "public/media/fixture/product-9.jpg"],
			[4, "Vàng", "public/media/fixture/product-4.jpg"],
			[5, "Cam", "public/media/fixture/product-10.jpg"],
		]);
		for (const p of data.products)
			for (const img of p.images)
				expect(img.sha256).toBe(
					createHash("sha256").update(readFileSync(join(root, img.file))).digest("hex"),
				);
		expect(data.products.find((p) => p.key === "test-nightwear")?.images).toEqual([]);
	});
	it("origin and specs become attributes the website reads back the same; sizes are kept", () => {
		const skirt = data.products.find((p) => p.key === "test-skirt");
		expect(skirt?.attributes).toEqual([{ name: "Xuất xứ", value: "Việt Nam", position: 1 }]);
		const long = data.products.find((p) => p.key === "test-skirt-long");
		expect(long?.attributes).toEqual([
			{ name: "Chất liệu", value: "Chéo Hàn nhập", position: 1 },
			{ name: "Chất liệu", value: "Tơ Hàn", position: 2 },
			{ name: "Độ dài", value: "Qua gối", position: 3 },
		]);
		expect(data.products.find((p) => p.key === "test-pants")?.measureCm).toEqual({
			length: 88,
			width: 20,
		});
	});
	it("storefrontSlug, origin and specs equal what crm/mapping.ts builds from the seeded product", () => {
		const items = data.products
			.filter((p) => p.variants.length)
			.map((p) =>
				crmProduct(0, {
					id: p.id,
					sellerId: p.sellerId,
					code: p.code,
					name: p.name,
					categoryIds: p.categoryIds,
					attributes: p.attributes,
					images: [],
					variants: p.variants.map((v, k) =>
						crmVariant(0, k, {
							id: v.id,
							sku: v.sku,
							color: v.color,
							size: v.size,
							price: v.price,
							available: v.stock > 0,
						}),
					),
				}),
			);
		const mapped = mapCrmCatalog(items, { taxonomy: null, sold: [] }, { requireImages: false });
		for (const p of data.products.filter((x) => x.variants.length)) {
			const m = mapped.products.find((x) => x.sourceModelId === p.id);
			expect(m?.slug).toBe(p.storefrontSlug);
			const pub = fixture.publicProduct(fixture.products[p.position]);
			expect(m?.origin).toBe(pub.origin);
			expect(m?.specs?.map((s) => [s.name, s.values])).toEqual(
				pub.specs?.map((s) => [s.name, s.values]),
			);
		}
	});
	it("the fixture coupon, as the CRM coupon it stands for", () => {
		expect(data.coupons).toEqual([
			{
				code: "ELIMAZTHU10",
				kind: "percent",
				value: 10,
				maxDiscount: 50000,
				minSubtotal: 300000,
				startsAt: "2026-01-01T00:00:00.000Z",
				endsAt: "2027-01-01T00:00:00.000Z",
				usageLimit: 100,
				combinableWithSale: false,
				channel: "web",
				productIds: [],
			},
		]);
	});
	it("the fixture address units, wards under their province, codes as strings", () => {
		expect(data.locations).toEqual([
			{
				code: "101",
				name: "Tỉnh/thành thử nghiệm A",
				wards: [{ code: "10101", name: "Phường thử nghiệm A" }],
			},
			{
				code: "202",
				name: "Tỉnh/thành thử nghiệm B",
				wards: [{ code: "20201", name: "Phường thử nghiệm B" }],
			},
		]);
	});
	it("stable: two builds give the same bytes", () => {
		expect(exportJson(buildFixtureExport(input))).toBe(exportJson(data));
	});
	it("no personal data: no phone number, e-mail, address beyond the test units, no Nhanh reference", () => {
		const json = exportJson(data);
		expect(json).not.toMatch(/(?:\+?84|0)\d{9}\b/);
		expect(json).not.toContain("@");
		expect(json.toLowerCase()).not.toContain("nhanh");
		expect(json).not.toMatch(/https?:\/\//);
		expect(Object.keys(data).sort()).toEqual(
			["categories", "coupons", "locations", "namespace", "products", "seller", "version"].sort(),
		);
	});
});

describe("refuses a fixture it cannot export faithfully", () => {
	const base = (): FixtureInput => ({
		categories: [{ id: "c1", name: "Áo" }],
		upcomingCategories: [],
		products: [
			{
				id: "p1",
				slug: "ao-1",
				name: "Áo 1",
				categoryId: "c1",
				mediaStatus: "AVAILABLE",
				variants: [{ id: "v1", color: "Đen", size: "M", unitPrice: 100000, available: 1 }],
			},
		],
		publicProduct: (p) => ({ ...structuredClone(p), code: "A1", galleryByColor: {} }),
		coupons: [],
		locations: [],
		slugify: (t) => slugify(t),
		root,
	});
	it("a clean input exports", () => {
		expect(buildFixtureExport(base()).products[0].variants[0].price).toBe(100000);
	});
	it.each([
		["a price that is not whole VND", (i: FixtureInput) => (i.products[0].variants[0].unitPrice = 99.5)],
		["a zero price", (i: FixtureInput) => (i.products[0].variants[0].unitPrice = 0)],
		["negative stock", (i: FixtureInput) => (i.products[0].variants[0].available = -1)],
		["an unknown category", (i: FixtureInput) => (i.products[0].categoryId = "nope")],
		[
			"a variant twice",
			(i: FixtureInput) => i.products.push({ ...structuredClone(i.products[0]), id: "p2" }),
		],
		[
			"a photo outside the fixture folder",
			(i: FixtureInput) => {
				i.publicProduct = (p) => ({
					...structuredClone(p),
					code: "A1",
					galleryByColor: { Đen: [{ url: "/media/fixture/../../x.jpg", alt: "" }] },
				});
			},
		],
		[
			"a missing photo file",
			(i: FixtureInput) => {
				i.publicProduct = (p) => ({
					...structuredClone(p),
					code: "A1",
					galleryByColor: { Đen: [{ url: "/media/fixture/khong-co.jpg", alt: "" }] },
				});
			},
		],
		[
			"an inactive coupon",
			(i: FixtureInput) =>
				i.coupons.push({
					code: "X",
					valueType: 1,
					value: 1,
					startsAt: "2026-01-01T00:00:00Z",
					endsAt: "2027-01-01T00:00:00Z",
					active: false,
					remainingUses: 1,
					productCodes: [],
					notWithSale: false,
				}),
		],
	])("%s", (_name, spoil) => {
		const i = base();
		spoil(i);
		expect(() => buildFixtureExport(i)).toThrow(/export-fixture-for-crm/);
	});
	it("fillers without a code get their key as the code, unique", () => {
		const i = base();
		i.publicProduct = (p) => ({ ...structuredClone(p), galleryByColor: {} });
		expect(buildFixtureExport(i).products[0].code).toBe("P1");
	});
});

describe("command line", () => {
	let dir: string;
	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), "fixture-export-"));
	});
	afterAll(() => rmSync(dir, { recursive: true, force: true }));
	it("--extra-products N adds the scale fillers; the file is the same JSON the builder makes", () => {
		const out = join(dir, "fixture.json");
		const jiti = join(root, "node_modules/jiti/lib/jiti-cli.mjs");
		execFileSync(
			process.execPath,
			[jiti, "scripts/export-fixture-for-crm.ts", "--out", out, "--extra-products", "3"],
			{ cwd: root, stdio: "pipe", env: { ...process.env, FIXTURE_EXTRA_PRODUCTS: "" } },
		);
		const file = JSON.parse(readFileSync(out, "utf8")) as FixtureExport;
		const extras = file.products.filter((p) => p.key.startsWith("test-extra-"));
		expect(extras.map((p) => [p.key, p.code])).toEqual([
			["test-extra-1", "TEST-EXTRA-1"],
			["test-extra-2", "TEST-EXTRA-2"],
			["test-extra-3", "TEST-EXTRA-3"],
		]);
		expect(file.products.length).toBe(fixture.products.length + 3);
		expect(file.version).toBe(1);
	}, 60_000);
	it("refuses an unknown argument", () => {
		const jiti = join(root, "node_modules/jiti/lib/jiti-cli.mjs");
		expect(() =>
			execFileSync(process.execPath, [jiti, "scripts/export-fixture-for-crm.ts", "--bogus"], {
				cwd: root,
				stdio: "pipe",
			}),
		).toThrow();
	}, 60_000);
});
