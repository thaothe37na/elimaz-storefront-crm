import { z } from "zod";
import type { PublicProduct } from "../../features/commerce/contracts";
import { slugify, stripAccents } from "../../features/text";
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
	categories: { id: string; name: string }[];
	upcoming: { id: string; name: string }[];
};
export type NhanhSnapshot = ReturnType<NhanhStore["readCatalog"]>;
export type CatalogLookups = {
	tagNames: Map<number, string>;
	brandNames: Map<number, string>;
	/** Units sold per SKU id over 30 days. */
	sold: Record<string, number>;
};

/** Label names for a model's Nhanh tag ids; unknown ids (label deleted in Nhanh) are dropped. */
export function labelsOf(
	tagIds: number[] | null | undefined,
	names: Map<number, string>,
) {
	const labels = (tagIds ?? []).flatMap((id) => {
		const name = names.get(id);
		return name ? [name] : [];
	});
	return labels.length ? { labels } : {};
}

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

function descriptionOf(raw: string | undefined) {
	const paragraphs = raw
		? z.array(z.string()).catch([]).parse(JSON.parse(raw).paragraphs)
		: [];
	return paragraphs.length ? { description: paragraphs } : {};
}

export function projectCatalog(
	snapshot: NhanhSnapshot,
	lookups: CatalogLookups,
	options: { requireImages: boolean },
): BuiltCatalog {
	const { models, variants, categories, descriptions } = snapshot;
	const { tagNames, brandNames, sold } = lookups;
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
			...labelsOf(m.tagIds, tagNames),
			...originOf(m.origin, byModel.get(m.id) ?? []),
			...brandOf(m.brandId, byModel.get(m.id) ?? [], brandNames),
			...soldOf(byModel.get(m.id) ?? []),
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
	// Names and order come straight from Nhanh (CRM is the source of truth); a category that has no product on
	// sale yet is listed as upcoming ("Sắp ra mắt") until staff add one.
	const used = new Set(products.map((p) => p.categoryId));
	const all = categories.map((c) => ({
		id: `nhanh-cat-${c.id}`,
		name: c.name.trim(),
	}));
	return {
		products,
		categories: all.filter((c) => used.has(c.id)),
		upcoming: all.filter((c) => !used.has(c.id)),
	};
}
