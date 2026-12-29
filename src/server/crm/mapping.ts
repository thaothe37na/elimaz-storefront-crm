// CRM web catalogue (WebProduct, Task 190/191 of the CRM) → the website catalogue (Task 211, M5-28). Pure: no I/O.
// Display rules kept from the website's earlier catalogue, so shoppers see the same kind of page: only active
// products with at least one sellable colour/size and (by default) a photo; sold-out sizes stay listed.
// Prices are the CRM's own (website campaigns are applied later by the commerce service, never by the CRM copy).

import { type ProductSpec, specKey } from "../../features/catalog/specs";
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";
import { lowerVi, slugify } from "../../features/text";
import { variantAxes } from "../catalog/variant-axes";
import type {
	LocationRow,
	SourceCatalog,
	SourceVariantView,
} from "../commerce/source";
import type { CrmSchemas } from "./client";

type WebProduct = CrmSchemas["WebProduct"];
type WebVariant = CrmSchemas["WebVariant"];
type WebImage = CrmSchemas["WebImage"];

export const CRM_VARIANT_PREFIX = "crm-";
export const CRM_MODEL_PREFIX = "crm-model-";
export const CRM_CATEGORY_PREFIX = "crm-cat-";
/**
 * The CRM says in stock or not, and the count only when few are left (lowStockQuantity, 1–3, CRM Task 676). In stock
 * without a count reads as the most one cart line may hold (20), so the website never invents a "Chỉ còn N"; the CRM
 * checks the real stock when the order is placed.
 */
export const AVAILABLE_UNITS = 20;
/** Units assumed when the CRM says low (1–3) without the count (a copy from before Task 676): the upper bound. */
export const LOW_UNITS = 3;
/** The count the CRM gives when 1–3 are left; anything else (absent, null, out of range) is no count. */
export const lowStockOf = (n: number | null | undefined) =>
	typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= LOW_UNITS
		? n
		: undefined;
/** Units a sellable CRM variant shows: the low-stock count when the CRM gives one, else AVAILABLE_UNITS. */
const unitsOf = (v: WebVariant) =>
	v.available ? (lowStockOf(v.lowStockQuantity) ?? AVAILABLE_UNITS) : 0;

export type CrmCatalog = SourceCatalog & {
	products: (PublicProduct & { sourceModelId: string })[];
	/** Article HTML by public product id, only the ones shown as an article (textOf). */
	articles: Map<string, string>;
	/** Product codes whose article was refused by safeArticleHtml (logged by the caller). */
	refusedArticles: string[];
};

const httpsUrl = (url: string) => {
	try {
		return new URL(url).protocol === "https:";
	} catch {
		return false;
	}
};
/** The widest https rendition of a photo (WebP preferred at equal width); next/image resizes it for each screen. */
function photoUrl(image: WebImage): string | null {
	return bestPhotoUrl(image.variants);
}
/** The same choice for any list of renditions (a look's photo, Task 464): equal to the product gallery's URL of that
 * file, so a look photo is found among its pieces' photos. */
export function bestPhotoUrl(variants: WebImage["variants"]): string | null {
	const best = variants
		.filter((v) => httpsUrl(v.url) && v.width > 0)
		.sort(
			(a, b) =>
				b.width - a.width ||
				Number(b.format === "webp") - Number(a.format === "webp"),
		)[0];
	return best?.url ?? null;
}

// The CRM builds the article with catalog.ArticleHTML (allow-listed tags, text escaped, R7/R12); the website shows it
// as is, or as points (textOf). Anything a correct CRM never produces (scripts, frames, inline handlers or styles,
// javascript: links) means something upstream is wrong: show no article rather than run it.
const REFUSED_TAG =
	/<\s*\/?\s*(script|iframe|frame|object|embed|style|link|meta|base|form|input|button|svg|math|template)\b/i;
// An attribute starting right after a space, slash or quote: <img onerror=…>, <img/onerror=…>, <p a=""onclick=…>.
const REFUSED_ATTR = /[\s/"'`](on[a-z]+|style|srcdoc)\s*=/i;
const REFUSED_SCHEME = /(javascript|vbscript|livescript):|data:text/;
const NAMED: Record<string, string> = {
	tab: "\t",
	newline: "\n",
	colon: ":",
	lpar: "(",
	rpar: ")",
};
// Browsers decode character references and drop tabs/newlines inside URLs: "jav&#x61;script:", "java\tscript:".
function urlText(html: string) {
	return html
		.replace(/&#x([0-9a-f]+);?/gi, (_, h: string) =>
			String.fromCodePoint(Math.min(Number.parseInt(h, 16), 0x10ffff)),
		)
		.replace(/&#(\d+);?/g, (_, d: string) =>
			String.fromCodePoint(Math.min(Number(d), 0x10ffff)),
		)
		.replace(/&([a-z]+);/gi, (m, n: string) => NAMED[n.toLowerCase()] ?? m)
		.replace(/[\u0000-\u0020]+/g, "")
		.toLowerCase();
}
export function safeArticleHtml(html: string): string {
	if (REFUSED_TAG.test(html) || REFUSED_ATTR.test(html)) return "";
	return REFUSED_SCHEME.test(urlText(html)) ? "" : html;
}

const visibleVariant = (p: WebProduct, v: WebVariant) =>
	p.status === "active" &&
	v.status === "active" &&
	v.sellable &&
	!!v.color.trim() &&
	!!v.size.trim();

/** One SKU as checkout reads it; null = hidden, discontinued or not for sale (cannot be ordered) [WB09]. */
export function crmVariantView(
	p: WebProduct,
	v: WebVariant,
): SourceVariantView | null {
	if (!visibleVariant(p, v)) return null;
	return {
		color: v.color.trim(),
		size: v.size.trim(),
		unitPrice: v.price,
		available: unitsOf(v),
		publication: "SELLABLE",
		weightGrams: v.weightGrams ?? null,
	};
}

const axisNames = new Set([...variantAxes.color, ...variantAxes.size]);
const ORIGIN = lowerVi("Xuất xứ");
const BRAND = lowerVi("Thương hiệu");
const rank = (n: number) => (n > 0 ? n : Number.MAX_SAFE_INTEGER);

function attributesOf(p: WebProduct) {
	const sorted = p.attributes
		.map((a, i) => ({ a, i }))
		.sort((x, y) => rank(x.a.position) - rank(y.a.position) || x.i - y.i)
		.map((x) => x.a);
	let origin: string | undefined;
	let brand: string | undefined;
	const specs = new Map<string, ProductSpec>();
	for (const a of sorted) {
		const name = lowerVi(a.name);
		const value = a.value.trim();
		if (!value || axisNames.has(name)) continue;
		if (name === ORIGIN) {
			origin ??= value.slice(0, 100);
			continue;
		}
		if (name === BRAND) {
			brand ??= value.slice(0, 100);
			continue;
		}
		const key = specKey(a.name);
		const spec = specs.get(key) ?? {
			key,
			name: a.name.trim().slice(0, 100),
			values: [],
		};
		specs.set(key, spec);
		if (!spec.values.some((x) => lowerVi(x) === lowerVi(value)))
			spec.values.push(value.slice(0, 200));
	}
	const list = [...specs.values()]
		.slice(0, 30)
		.map((s) => ({ ...s, values: s.values.slice(0, 20) }));
	return {
		...(origin ? { origin } : {}),
		...(brand ? { brand } : {}),
		...(list.length ? { specs: list } : {}),
	};
}

const linesOf = (text: string) =>
	text
		.split(/\r?\n/)
		.map((l) => l.replace(/\s+/g, " ").trim())
		.filter(Boolean)
		.map((l) => l.slice(0, 1000));
const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
};
/** The article's text, one line per paragraph, heading or list item. Photos and their captions are left out. */
export function articleLines(html: string) {
	return linesOf(
		html
			.replace(/<figure\b[\s\S]*?<\/figure>/gi, "\n")
			.replace(/<br\s*\/?>|<\/(p|li|h[1-6])>/gi, "\n")
			.replace(/<[^>]+>/g, " ")
			.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
				if (name) return ENTITIES[name.toLowerCase()] ?? m;
				const n = Number.parseInt(dec ?? hex, dec ? 10 : 16);
				return n > 31 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
			}),
	);
}
const MAX_POINTS = 20; // productSchema.description
const POINT_LENGTH = 200;
/**
 * The product page text (owner 29/12, chốt). "Mô tả ngắn" is a list of points. An article that is only a few plain
 * short lines joins that list, without the lines it repeats (as on the website before the CRM); one with headings,
 * photos or longer text keeps its form and shows under the facts (`article`, ProductArticle.tsx).
 */
function textOf(short: string, article: string) {
	const points = linesOf(short).slice(0, MAX_POINTS);
	const seen = new Set(points.map((l) => l.toLocaleLowerCase("vi")));
	const lines = articleLines(article).filter(
		(l) => !seen.has(l.toLocaleLowerCase("vi")),
	);
	const joins =
		!/<(h[1-6]|figure)\b/i.test(article) &&
		lines.every((l) => l.length <= POINT_LENGTH) &&
		points.length + lines.length <= MAX_POINTS;
	return {
		points: joins ? [...points, ...lines] : points,
		article: joins ? "" : article,
	};
}

function galleryOf(p: WebProduct, name: string, colors: string[]) {
	const byPosition = [...p.images].sort((a, b) => a.position - b.position);
	const photos = (list: WebImage[]) =>
		list.flatMap((img) => {
			const url = photoUrl(img);
			return url ? [url] : [];
		});
	const shared = photos(byPosition.filter((img) => !img.color?.trim()));
	const gallery: PublicProduct["galleryByColor"] = {};
	for (const color of colors) {
		if (gallery[color]) continue;
		const own = photos(
			byPosition.filter(
				(img) => !!img.color && lowerVi(img.color) === lowerVi(color),
			),
		);
		const urls = own.length ? own : shared;
		if (urls.length)
			gallery[color] = urls.map((url) => ({ url, alt: `${name} · ${color}` }));
	}
	return gallery;
}

function weightOf(variants: WebVariant[]) {
	const all = variants.flatMap((v) =>
		v.weightGrams && v.weightGrams > 0 ? [v.weightGrams] : [],
	);
	if (!all.length) return {};
	const [min, max] = [Math.min(...all), Math.max(...all)];
	return { weightGrams: min === max ? [min] : [min, max] };
}

/**
 * CRM measureCm (Task 516: Dài/Rộng/Cao in cm, whole numbers 1–1000, only the figures staff entered) → the same
 * measureCm the website showed before the CRM, so the "Số đo sản phẩm" row reads alike. A figure that is not a positive
 * finite number is dropped (a correct CRM never sends one); none left → no measureCm, no row.
 */
function measureOf(p: WebProduct) {
	const measureCm: { length?: number; width?: number; height?: number } = {};
	for (const k of ["length", "width", "height"] as const) {
		const n = p.measureCm?.[k];
		if (typeof n === "number" && Number.isFinite(n) && n > 0) measureCm[k] = n;
	}
	return Object.keys(measureCm).length ? { measureCm } : {};
}

export function mapCrmCatalog(
	items: WebProduct[],
	lookups: {
		taxonomy: CrmSchemas["WebTaxonomy"] | null;
		sold: CrmSchemas["WebSoldItem"][];
	},
	options: { requireImages: boolean },
): CrmCatalog {
	const taxonomy = lookups.taxonomy ?? {
		categories: [],
		attributes: [],
		tags: [],
	};
	const categoriesById = new Map(taxonomy.categories.map((c) => [c.id, c]));
	const soldByProduct = new Map<string, number>();
	for (const s of lookups.sold)
		if (s.sold > 0)
			soldByProduct.set(
				s.productId,
				(soldByProduct.get(s.productId) ?? 0) + s.sold,
			);

	const products: CrmCatalog["products"] = [];
	const articles = new Map<string, string>();
	const refusedArticles: string[] = [];
	const slugs = new Set<string>();
	for (const p of items) {
		const visible = p.variants.filter((v) => visibleVariant(p, v));
		if (!visible.length) continue;
		const name = p.name.replace(/\s+/g, " ").trim();
		const colors = visible.map((v) => v.color.trim());
		const galleryByColor = galleryOf(p, name, colors);
		// Only models with at least one photo are sold on the web (owner decision 22/10).
		if (options.requireImages && !Object.keys(galleryByColor).length) continue;
		const code = p.code.trim().slice(0, 100);
		let slug = `${slugify(name) || "san-pham"}-${code ? slugify(code) || p.id.slice(0, 8) : p.id.slice(0, 8)}`;
		if (slugs.has(slug)) slug = `${slug}-${p.id.slice(0, 8)}`;
		slugs.add(slug);
		const category = p.categoryIds
			.map((id) => categoriesById.get(id))
			.filter((c) => !!c)
			.sort((a, b) => b.depth - a.depth)[0];
		const id = CRM_MODEL_PREFIX + p.id;
		const sold = soldByProduct.get(p.id) ?? 0;
		const article = safeArticleHtml(p.articleHtml);
		if (!article && p.articleHtml) refusedArticles.push(p.code);
		const text = textOf(p.shortDescription, article);
		if (text.article) articles.set(id, text.article);
		products.push({
			sourceModelId: p.id,
			id,
			slug,
			name,
			...(code ? { code } : {}),
			categoryId: category
				? CRM_CATEGORY_PREFIX + category.id
				: `${CRM_CATEGORY_PREFIX}0`,
			mediaStatus: Object.keys(galleryByColor).length ? "AVAILABLE" : "MISSING",
			...(text.points.length ? { description: text.points } : {}),
			...attributesOf(p),
			...(sold > 0 ? { soldRecently: sold } : {}),
			...weightOf(visible),
			...measureOf(p),
			galleryByColor,
			variants: visible.map((v) => ({
				id: CRM_VARIANT_PREFIX + v.id,
				color: v.color.trim(),
				size: v.size.trim(),
				unitPrice: v.price,
				available: unitsOf(v),
				...(v.sku.trim() ? { sku: v.sku.trim().slice(0, 100) } : {}),
			})),
		});
	}

	// Category tree from the CRM taxonomy: a category with no product on sale, itself or below, is "upcoming".
	const parentOf = (c: CrmSchemas["WebCategory"]) =>
		c.parentId && c.parentId !== c.id && categoriesById.has(c.parentId)
			? c.parentId
			: null;
	const used = new Set<string>();
	for (const p of products) {
		let id: string | null = p.categoryId.slice(CRM_CATEGORY_PREFIX.length);
		for (let depth = 0; id && depth < 20 && !used.has(id); depth++) {
			used.add(id);
			const c = categoriesById.get(id);
			id = c ? parentOf(c) : null;
		}
	}
	const all = [...taxonomy.categories]
		.sort(
			(a, b) =>
				rank(a.position) - rank(b.position) ||
				a.depth - b.depth ||
				a.name.localeCompare(b.name, "vi"),
		)
		.map((c) => {
			const parent = parentOf(c);
			const category: Category & { crmId: string } = {
				crmId: c.id,
				id: CRM_CATEGORY_PREFIX + c.id,
				name: c.name.trim(),
				...(parent ? { parentId: CRM_CATEGORY_PREFIX + parent } : {}),
			};
			return category;
		});
	const strip = ({ crmId: _, ...c }: Category & { crmId: string }) => c;
	return {
		products,
		categories: all.filter((c) => used.has(c.crmId)).map(strip),
		upcoming: all.filter((c) => !used.has(c.crmId)).map(strip),
		articles,
		refusedArticles,
	};
}

/**
 * CRM administrative units (province and ward codes, strings) → the numeric ids the checkout form already sends.
 * Vietnamese unit codes are digits ("01", "00004"), so Number(code) is unique within each level; `code()` maps back.
 */
export function mapCrmLocations(locations: CrmSchemas["WebLocations"]) {
	const numeric = (code: string) => {
		if (!/^\d{1,9}$/.test(code)) return null;
		const n = Number(code);
		return n > 0 ? n : null;
	};
	const provinces: LocationRow[] = [];
	const wards = new Map<number, LocationRow[]>();
	const codes = new Map<string, { provinceCode: string; wardCode: string }>();
	const provinceCodes = new Map<number, string>();
	for (const p of locations.provinces) {
		const id = numeric(p.code);
		if (id === null || wards.has(id)) continue;
		provinces.push({ id, parentId: null, name: p.name });
		provinceCodes.set(id, p.code);
		const list: LocationRow[] = [];
		for (const w of p.wards) {
			const wardId = numeric(w.code);
			if (wardId === null || codes.has(`${id}:${wardId}`)) continue;
			list.push({ id: wardId, parentId: id, name: w.name });
			codes.set(`${id}:${wardId}`, { provinceCode: p.code, wardCode: w.code });
		}
		wards.set(id, list);
	}
	return {
		provinces,
		wards,
		code: (cityId: number, wardId: number) =>
			codes.get(`${cityId}:${wardId}`) ?? null,
		provinceCode: (cityId: number) => provinceCodes.get(cityId) ?? null,
	};
}
