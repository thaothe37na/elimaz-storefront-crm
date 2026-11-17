import { z } from "zod";
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";
import { type ProductSpec, specKey } from "../../features/catalog/specs";
import { lowerVi, slugify, stripAccents } from "../../features/text";
import { variantAxes } from "../nhanh/mapping";
import type { NhanhAttribute } from "../nhanh/product-record";
import { productCode, productDisplayName } from "../nhanh/naming";
import type { NhanhStore } from "../nhanh/store";

/**
 * Nhanh snapshot → the website catalogue (products, categories). Pure: no I/O, so the same rules serve every page,
 * the API and the tests. Display rules that depend on Nhanh data (brand, origin, labels…) live here, once.
 */
export const VARIANT_PREFIX = "nhanh-";
export type WebProduct = PublicProduct;
export type WebVariant = PublicProduct["variants"][number];
export type BuiltCatalog = {
	products: (WebProduct & { sourceModelId: number })[];
	categories: Category[];
	upcoming: Category[];
};
export type NhanhSnapshot = ReturnType<NhanhStore["readCatalog"]>;
export type CatalogLookups = {
	brandNames: Map<number, string>;
	/** Units sold per SKU id over 30 days. */
	sold: Record<string, number>;
	/** Nhanh "Thứ tự" of each attribute by lower-case name (state attributeOrder). */
	attributeOrder?: Record<string, number>;
};

const foldName = (s: string) => stripAccents(s).replace(/\s+/g, "");
/**
 * The live API has sent countryName as the plain and accented names run together ("Viet NamViệt Nam", seen
 * 2026-10-27): keep the accented one. Any other value is shown as staff entered it.
 */
export function cleanOrigin(value: string) {
	const v = value.replace(/\s+/g, " ").trim();
	for (let i = 1; i < v.length; i++) {
		const a = v.slice(0, i).trim(),
			b = v.slice(i).trim();
		if (a && b && foldName(a) === foldName(b))
			return b.normalize("NFD").length > a.normalize("NFD").length ? b : a;
	}
	return v;
}
/** Brand name for a model: the parent's brand wins, else the first SKU's; none (or unknown id) = no brand. */
export function brandOf(
	model: number | null | undefined,
	variants: { variant: { brandId?: number | null } }[],
	names: Map<number, string>,
) {
	const id = model || variants.find((v) => v.variant.brandId)?.variant.brandId;
	const brand = id ? names.get(id) : undefined;
	return brand ? { brand } : {};
}
// The parent's "Xuất xứ" wins; otherwise the first SKU that has one (staff may fill it per SKU only).
export function originOf(
	model: string | null | undefined,
	variants: { variant: { origin?: string | null } }[],
) {
	const origin = cleanOrigin(
		model || variants.find((v) => v.variant.origin)?.variant.origin || "",
	);
	return origin ? { origin } : {};
}

/** "Khối lượng" of the SKUs (owner 29/10: what staff enter shows): one weight, or the lightest and heaviest. */
export function weightOf(
	variants: { variant: { weightGrams?: number | null } }[],
) {
	const all = variants.flatMap((v) =>
		v.variant.weightGrams ? [v.variant.weightGrams] : [],
	);
	if (!all.length) return {};
	const [min, max] = [Math.min(...all), Math.max(...all)];
	return { weightGrams: min === max ? [min] : [min, max] };
}
type Box = { length: number; width: number; height: number } | null | undefined;
/** Product measurements: the parent's when staff entered any, else the first SKU's; only the figures entered (0 = empty). */
export function measureOf(
	model: Box,
	variants: { variant: { dimensions?: Box } }[],
) {
	const any = (d: Box) => !!d && (d.length > 0 || d.width > 0 || d.height > 0);
	const box = any(model)
		? model
		: variants.find((v) => any(v.variant.dimensions))?.variant.dimensions;
	if (!box || !any(box)) return {};
	const measureCm: { length?: number; width?: number; height?: number } = {};
	for (const k of ["length", "width", "height"] as const)
		if (box[k] > 0) measureCm[k] = box[k];
	return { measureCm };
}

function descriptionOf(raw: string | undefined) {
	const paragraphs = raw
		? z.array(z.string()).catch([]).parse(JSON.parse(raw).paragraphs)
		: [];
	return paragraphs.length ? { description: paragraphs } : {};
}

const axisNames = new Set([...variantAxes.color, ...variantAxes.size]);
/**
 * Specifications of a model from its Nhanh attributes, colour/size excluded: the parent's when staff set them
 * there, else the values its SKUs carry (several when they differ). Attributes follow their "Thứ tự" in Nhanh
 * (`order`, by lower-case name, from product/detail: product/list always sends 0); values keep Nhanh's order.
 */
export function specsOf(
	model: { attributes?: NhanhAttribute[] | null },
	skus: { attributes?: NhanhAttribute[] | null }[],
	order: Record<string, number> = {},
): ProductSpec[] {
	const own = (model.attributes ?? []).filter(
		(a) => !axisNames.has(lowerVi(a.name)),
	);
	const source = own.length
		? own
		: skus
				.flatMap((s) => s.attributes ?? [])
				.filter((a) => !axisNames.has(lowerVi(a.name)));
	const rank = (n?: number) => (n && n > 0 ? n : Number.MAX_SAFE_INTEGER);
	const attributeRank = (a: NhanhAttribute) =>
		rank(a.order || order[lowerVi(a.name)]);
	const sorted = source
		.map((a, i) => ({ a, i }))
		.sort(
			(x, y) =>
				attributeRank(x.a) - attributeRank(y.a) ||
				rank(x.a.orderValue) - rank(y.a.orderValue) ||
				x.i - y.i,
		)
		.map((x) => x.a);
	const specs = new Map<string, ProductSpec>();
	for (const a of sorted) {
		const key = specKey(a.name);
		const spec = specs.get(key) ?? { key, name: a.name, values: [] };
		specs.set(key, spec);
		if (!spec.values.some((v) => lowerVi(v) === lowerVi(a.value)))
			spec.values.push(a.value);
	}
	return [...specs.values()];
}
const specsField = (specs: ProductSpec[]) =>
	specs.length
		? {
				specs: specs
					.slice(0, 30)
					.map((s) => ({ ...s, values: s.values.slice(0, 20) })),
			}
		: {};

export function projectCatalog(
	snapshot: NhanhSnapshot,
	lookups: CatalogLookups,
	options: { requireImages: boolean },
): BuiltCatalog {
	const { models, variants, categories, descriptions } = snapshot;
	const { brandNames, sold } = lookups;
	const soldOf = (rows: typeof variants) => {
		const n = rows.reduce(
			(sum, x) => sum + (sold[x.variant.sourceVariantId] ?? 0),
			0,
		);
		return n > 0 ? { soldRecently: n } : {};
	};
	const byModel = new Map<number, typeof variants>();
	for (const v of variants) {
		const list = byModel.get(v.modelId);
		if (list) list.push(v);
		else byModel.set(v.modelId, [v]);
	}
	const products: (WebProduct & { sourceModelId: number })[] = [];
	for (const m of models) {
		const visible = (byModel.get(m.id) ?? [])
			.map((x) => x.variant)
			.filter((v) => v.publication !== "HIDDEN" && v.color && v.size);
		if (!visible.length) continue;
		const galleryByColor: WebProduct["galleryByColor"] = {};
		for (const v of visible) {
			const color = v.color as string;
			if (galleryByColor[color]) continue;
			const urls = v.images.length ? v.images : m.images;
			if (urls.length)
				galleryByColor[color] = urls.map((url) => ({
					url,
					alt: `${productDisplayName(m.name)} · ${color}`,
				}));
		}
		// Only models with at least one photo are sold on the web (owner decision 22/10); NHANH_REQUIRE_IMAGES=0 lists all.
		if (options.requireImages && !Object.keys(galleryByColor).length) continue;
		products.push({
			sourceModelId: m.id,
			id: `nhanh-model-${m.id}`,
			slug: `${slugify(m.name) || "san-pham"}-${m.id}`,
			name: productDisplayName(m.name),
			...(productCode(m.name, m.code)
				? { code: productCode(m.name, m.code) }
				: {}),
			categoryId: m.categoryId ? `nhanh-cat-${m.categoryId}` : "nhanh-cat-0",
			mediaStatus: Object.keys(galleryByColor).length ? "AVAILABLE" : "MISSING",
			...descriptionOf(descriptions.get(m.id)),
			...(m.createdAt
				? { listedAt: new Date(m.createdAt * 1000).toISOString() }
				: {}),
			...originOf(m.origin, byModel.get(m.id) ?? []),
			...brandOf(m.brandId, byModel.get(m.id) ?? [], brandNames),
			...soldOf(byModel.get(m.id) ?? []),
			...weightOf(visible.map((variant) => ({ variant }))),
			...measureOf(m.dimensions, byModel.get(m.id) ?? []),
			...specsField(
				specsOf(
					m,
					(byModel.get(m.id) ?? []).map((x) => x.variant),
					lookups.attributeOrder,
				),
			),
			galleryByColor,
			variants: visible.map((v) => ({
				id: VARIANT_PREFIX + v.sourceVariantId,
				color: v.color as string,
				size: v.size as string,
				unitPrice: v.unitPrice,
				available: v.publication === "SELLABLE" ? v.available : 0,
				...(v.code ? { sku: v.code } : {}),
			})),
		});
	}
	// Names, order ("Thứ tự", unset ones after in Nhanh's id order), image and parent ("Danh mục cha") come straight
	// from Nhanh; a category that has no product on sale yet, itself or in a sub-category, is listed as upcoming
	// ("Sắp ra mắt") until staff add one. A parent Nhanh does not list (deleted) leaves its children at the top.
	const known = new Set(categories.map((c) => c.id));
	const parentOf = (c: (typeof categories)[number]) =>
		c.parentId && c.parentId !== c.id && known.has(c.parentId)
			? c.parentId
			: null;
	const used = new Set(products.map((p) => p.categoryId));
	for (const c of categories) {
		const parent = parentOf(c);
		if (parent && used.has(`nhanh-cat-${c.id}`))
			used.add(`nhanh-cat-${parent}`);
	}
	const rank = (order: number) => (order > 0 ? order : Number.MAX_SAFE_INTEGER);
	const all = [...categories]
		.sort((a, b) => rank(a.order) - rank(b.order) || a.id - b.id)
		.map((c) => {
			const parent = parentOf(c);
			return {
				id: `nhanh-cat-${c.id}`,
				name: c.name.trim(),
				...(c.image ? { image: c.image } : {}),
				...(parent ? { parentId: `nhanh-cat-${parent}` } : {}),
			};
		});
	return {
		products,
		categories: all.filter((c) => used.has(c.id)),
		upcoming: all.filter((c) => !used.has(c.id)),
	};
}
