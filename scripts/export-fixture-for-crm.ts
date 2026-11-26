// Task 218 (M5-35): the website's e2e fixture catalogue (src/server/commerce/fixture.ts and the fixture coupon in
// src/server/promotions/source.ts) as one JSON file for the CRM's `crm seed-web-fixture --file <json>`, so the e2e
// suites can run against a local CRM (COMMERCE_SOURCE=crm, playwright.crm.config.ts). Format: docs/tasks/task-218.md,
// "Định dạng tệp fixture cho CRM". Reads fixture code and the fixture photos only; calls nothing, writes only --out.
//
//   npx jiti scripts/export-fixture-for-crm.ts [--out <file.json>] [--extra-products N]
//
// jiti, not plain node: fixture.ts imports without file extensions. Ids are UUID v5 of the fixture keys under a fixed
// namespace, so the same fixture gives the same CRM ids on every machine and an e2e spec can compute the CRM id of
// "test-skirt-navy-xl" itself (fixtureUuid). No real shop data: names, prices and stock are the fixture's test values.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { FIXTURE_NAMESPACE, fixtureUuid } from "./fixture-uuid";

export const FIXTURE_EXPORT_VERSION = 1;
export {
	crmVariantId,
	FIXTURE_NAMESPACE,
	type FixtureKind,
	fixtureUuid,
	uuidV5,
} from "./fixture-uuid";

export type FixtureExport = {
	version: 1;
	namespace: string;
	seller: { id: string; key: string; name: string };
	categories: {
		id: string;
		key: string;
		name: string;
		slug: string;
		parentId: null;
		position: number;
		/** false: in the CRM but nothing on sale yet (fixture upcomingCategories). */
		hasProducts: boolean;
	}[];
	products: {
		id: string;
		key: string;
		sellerId: string;
		code: string;
		name: string;
		status: "active";
		/** Order of the fixture list; the seed gives createdAt = base + position seconds. */
		position: number;
		categoryIds: string[];
		/** Where the fixture serves it (FIXTURE mode) and where crm/mapping.ts will (name + code). */
		fixtureSlug: string;
		storefrontSlug: string;
		attributes: { name: string; value: string; position: number }[];
		measureCm?: { length?: number; width?: number; height?: number };
		images: {
			position: number;
			color: string;
			/** Path from apps/storefront-crm (the website checkout); the seed uploads it through the CRM's file module. */
			file: string;
			sha256: string;
		}[];
		variants: {
			id: string;
			key: string;
			sku: string;
			barcode: string;
			color: string;
			size: string;
			/** int VND, > 0. */
			price: number;
			/** On hand at the CRM's default warehouse; 0 = out of stock but still on sale. */
			stock: number;
		}[];
	}[];
	coupons: {
		code: string;
		kind: "percent" | "amount";
		value: number;
		maxDiscount: number | null;
		minSubtotal: number | null;
		startsAt: string;
		endsAt: string;
		usageLimit: number | null;
		combinableWithSale: boolean;
		channel: "web";
		/** Empty = every product. */
		productIds: string[];
	}[];
	locations: { code: string; name: string; wards: { code: string; name: string }[] }[];
};

type FixtureVariant = {
	id: string;
	color: string;
	size: string;
	unitPrice: number;
	available: number;
};
type FixtureProduct = {
	id: string;
	slug: string;
	name: string;
	categoryId: string;
	variants: FixtureVariant[];
	mediaStatus: "AVAILABLE" | "MISSING";
	origin?: string;
	measureCm?: { length?: number; width?: number; height?: number };
};
type PublicFixtureProduct = FixtureProduct & {
	code?: string;
	galleryByColor: Record<string, { url: string; alt: string }[]>;
	specs?: { name: string; values: string[] }[];
};
type FixtureCoupon = {
	code: string;
	valueType: 1 | 2;
	value: number;
	valueMax?: number;
	minOrder?: number;
	startsAt: string;
	endsAt: string;
	active: boolean;
	remainingUses: number;
	productCodes: string[];
	notWithSale: boolean;
};
export type FixtureInput = {
	categories: { id: string; name: string }[];
	upcomingCategories: { id: string; name: string }[];
	products: FixtureProduct[];
	publicProduct: (p: FixtureProduct) => PublicFixtureProduct;
	coupons: FixtureCoupon[];
	locations: { id: number; parentId: number | null; name: string }[];
	/** Text slug of the website (src/features/text.ts), passed in so this file needs no extensionless import. */
	slugify: (text: string) => string;
	/** Folder that holds public/ (the website checkout). */
	root: string;
};

export const SELLER_KEY = "elimaz-e2e";
const MEDIA_PREFIX = "/media/fixture/";

function fail(message: string): never {
	throw new Error(`export-fixture-for-crm: ${message}`);
}
const vnd = (n: number, what: string) =>
	Number.isSafeInteger(n) && n > 0 ? n : fail(`${what}: price ${n} is not a positive whole VND amount`);

/** The fixture as the CRM seed reads it. Pure apart from reading the photo files under `root/public`. */
export function buildFixtureExport(input: FixtureInput): FixtureExport {
	const sellerId = fixtureUuid("seller", SELLER_KEY);
	const onSale = new Set(input.products.map((p) => p.categoryId));
	const allCategories = [...input.categories, ...input.upcomingCategories];
	const categoryIds = new Map<string, string>();
	const categories = allCategories.map((c, position) => {
		if (categoryIds.has(c.id)) fail(`category ${c.id} twice`);
		const id = fixtureUuid("category", c.id);
		categoryIds.set(c.id, id);
		return {
			id,
			key: c.id,
			name: c.name,
			slug: input.slugify(c.name) || c.id,
			parentId: null,
			position,
			hasProducts: onSale.has(c.id),
		};
	});
	const productKeys = new Set<string>();
	const variantKeys = new Set<string>();
	const codes = new Map<string, string>();
	const products = input.products.map((raw, position) => {
		if (productKeys.has(raw.id)) fail(`product ${raw.id} twice`);
		productKeys.add(raw.id);
		const p = input.publicProduct(raw);
		const categoryId =
			categoryIds.get(p.categoryId) ?? fail(`product ${p.id}: unknown category ${p.categoryId}`);
		// The CRM needs a code; only the FIXTURE_EXTRA_PRODUCTS fillers have none in the fixture.
		const code = p.code ?? p.id.toUpperCase();
		if (codes.has(code)) fail(`code ${code} on ${codes.get(code)} and ${p.id}`);
		codes.set(code, p.id);
		const attributes: FixtureExport["products"][number]["attributes"] = [];
		if (p.origin) attributes.push({ name: "Xuất xứ", value: p.origin, position: 1 });
		for (const s of p.specs ?? [])
			for (const value of s.values)
				attributes.push({ name: s.name, value, position: attributes.length + 1 });
		const images: FixtureExport["products"][number]["images"] = [];
		for (const [color, photos] of Object.entries(p.galleryByColor))
			for (const photo of photos) {
				if (!photo.url.startsWith(MEDIA_PREFIX) || photo.url.includes(".."))
					fail(`product ${p.id}: photo ${photo.url} is not a fixture photo`);
				const file = `public${photo.url}`;
				let bytes: Buffer;
				try {
					bytes = readFileSync(join(input.root, file));
				} catch {
					fail(`product ${p.id}: photo file ${file} is missing`);
				}
				images.push({
					position: images.length,
					color,
					file,
					sha256: createHash("sha256").update(bytes).digest("hex"),
				});
			}
		const variants = p.variants.map((v) => {
			if (variantKeys.has(v.id)) fail(`variant ${v.id} twice`);
			variantKeys.add(v.id);
			if (!Number.isSafeInteger(v.available) || v.available < 0)
				fail(`variant ${v.id}: stock ${v.available}`);
			return {
				id: fixtureUuid("variant", v.id),
				key: v.id,
				sku: v.id,
				barcode: "",
				color: v.color,
				size: v.size,
				price: vnd(v.unitPrice, `variant ${v.id}`),
				stock: v.available,
			};
		});
		const nameSlug = input.slugify(p.name) || "san-pham";
		const id = fixtureUuid("product", p.id);
		return {
			id,
			key: p.id,
			sellerId,
			code,
			name: p.name,
			status: "active" as const,
			position,
			categoryIds: [categoryId],
			fixtureSlug: p.slug,
			// Same rule as src/server/crm/mapping.ts (mapCrmCatalog), checked by the test.
			storefrontSlug: `${nameSlug}-${input.slugify(code) || id.slice(0, 8)}`,
			attributes,
			...(p.measureCm ? { measureCm: { ...p.measureCm } } : {}),
			images,
			variants,
		};
	});
	const byCode = new Map(products.map((p) => [p.code, p.id]));
	const coupons = input.coupons.map((c) => {
		if (!c.active) fail(`coupon ${c.code} is not active`);
		return {
			code: c.code.toUpperCase(),
			kind: c.valueType === 2 ? ("percent" as const) : ("amount" as const),
			value: c.value,
			maxDiscount: c.valueMax ?? null,
			minSubtotal: c.minOrder ?? null,
			startsAt: new Date(c.startsAt).toISOString(),
			endsAt: new Date(c.endsAt).toISOString(),
			usageLimit: Number.isFinite(c.remainingUses) ? c.remainingUses : null,
			combinableWithSale: !c.notWithSale,
			channel: "web" as const,
			productIds: c.productCodes.map(
				(code) => byCode.get(code) ?? fail(`coupon ${c.code}: unknown product code ${code}`),
			),
		};
	});
	const provinces = input.locations.filter((l) => l.parentId === null);
	const locations = provinces.map((p) => ({
		code: String(p.id),
		name: p.name,
		wards: input.locations
			.filter((l) => l.parentId === p.id)
			.map((w) => ({ code: String(w.id), name: w.name })),
	}));
	return {
		version: FIXTURE_EXPORT_VERSION,
		namespace: FIXTURE_NAMESPACE,
		seller: { id: sellerId, key: SELLER_KEY, name: "ELIMAZ (dữ liệu thử nghiệm)" },
		categories,
		products,
		coupons,
		locations,
	};
}

/** Coupon codes the fixture promotion source answers for (birthday codes are made at run time, not seeded). */
export const FIXTURE_COUPON_CODES = ["ELIMAZTHU10"];

/** Loads the fixture modules (they read FIXTURE_EXTRA_PRODUCTS once, at import). */
export async function loadFixtureInput(root: string): Promise<FixtureInput> {
	const fixture = await import("../src/server/commerce/fixture");
	const { fixturePromotions } = await import("../src/server/promotions/source");
	const { slugify } = await import("../src/features/text");
	const promotions = fixturePromotions();
	const coupons: FixtureCoupon[] = [];
	for (const code of FIXTURE_COUPON_CODES) {
		const c = await promotions.coupon(code);
		if (!c) fail(`fixture coupon ${code} not found`);
		coupons.push(c as FixtureCoupon);
	}
	return {
		categories: fixture.categories,
		upcomingCategories: fixture.upcomingCategories,
		products: fixture.products,
		publicProduct: fixture.publicProduct,
		coupons,
		locations: fixture.locations,
		slugify: (text) => slugify(text),
		root,
	};
}

export function exportJson(data: FixtureExport): string {
	return `${JSON.stringify(data, null, "\t")}\n`;
}

async function main(argv: string[]) {
	let out: string | undefined;
	let extra = "0";
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--out") out = argv[++i];
		else if (argv[i] === "--extra-products") extra = argv[++i] ?? "";
		else fail(`unknown argument ${argv[i]}`);
	}
	if (!/^\d{1,3}$/.test(extra)) fail("--extra-products must be 0–400");
	// Before the fixture module is imported: it reads this once.
	process.env.FIXTURE_EXTRA_PRODUCTS = extra;
	const root = resolve(import.meta.dirname, "..");
	const data = buildFixtureExport(await loadFixtureInput(root));
	const json = exportJson(data);
	if (out) {
		writeFileSync(resolve(out), json, { mode: 0o644 });
		const variants = data.products.reduce((n, p) => n + p.variants.length, 0);
		console.log(
			`export-fixture-for-crm: ${data.categories.length} categories, ${data.products.length} products, ${variants} variants, ${data.coupons.length} coupons → ${resolve(out)}`,
		);
	} else process.stdout.write(json);
}

const entry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entry)
	main(process.argv.slice(2)).catch((e) => {
		console.error(e instanceof Error ? e.message : e);
		process.exit(1);
	});
