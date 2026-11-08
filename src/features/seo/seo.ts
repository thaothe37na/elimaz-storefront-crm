import type { CatalogFilter } from "../catalog/filters";
import { colorLabel } from "../catalog/swatch";
import type { Category, PublicProduct } from "../commerce/contracts";
import { money } from "../format/money";

/**
 * Search-engine data (owner 08/11: "làm sao mà elimaz.com.vn được SEO tốt nhất"). Nothing here is shown on the page:
 * canonical links, meta descriptions and schema.org JSON-LD. Prices, stock and names come from the same catalogue the
 * page shows, so Google never reads a price or a stock state the shopper does not see.
 */

/** The public origin ("https://elimaz.com.vn"), the same one the layout gives Next as metadataBase. */
export const siteOrigin = (
	env: Record<string, string | undefined> = process.env,
) =>
	(env.SITE_URL || env.APP_ORIGIN || "https://elimaz.com").replace(/\/+$/, "");

/** Google shows about 155–160 characters of a description; cut at a word, never mid-word. */
export function clip(text: string, max = 158) {
	const flat = text.replace(/\s+/g, " ").trim();
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max - 1);
	const space = cut.lastIndexOf(" ");
	const kept = (space > max * 0.6 ? cut.slice(0, space) : cut).replace(
		/[\s,;:–-]+$/,
		"",
	);
	// A cut right after a full sentence needs no "…" ("size S–XXL.…").
	return /[.!?]$/.test(kept) ? kept : kept + "…";
}

/** The price a shopper pays now for a variant: the running sale price, else the list price. A price of 0 (not yet
 * priced in Nhanh) is never stated: Google would show the model as free. */
const currentPrice = (v: PublicProduct["variants"][number]) =>
	v.saleUnitPrice ?? v.unitPrice;

const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

/** The variants a shopper can buy today; when every one is sold out, all of them (the page still lists their prices). */
function sellable(product: PublicProduct) {
	const inStock = product.variants.filter((v) => v.available > 0);
	return inStock.length ? inStock : product.variants;
}

/**
 * "Sơ mi dài tay sợi tre nữ ELIMAZ (mã EA27.007): giá 349.000 ₫, màu Hồng, Trắng, size S–L. <first line of the Nhanh
 * description>". Facts first, so the clipped end only ever loses description text. The brand is the one the product
 * page and the Product data show (Nhanh "Thương hiệu", else ELIMAZ).
 *
 * A sale price is left out: Google keeps a description for weeks, so "giá 244.300 ₫" would outlive an 11.11 sale.
 * The Product data carries the sale price with its end date instead.
 */
export function productDescription(product: PublicProduct) {
	const variants = sellable(product);
	const onSale = variants.some((v) => v.saleUnitPrice !== undefined);
	const prices = onSale ? [] : variants.map(currentPrice).filter((p) => p > 0);
	const low = Math.min(...prices),
		high = Math.max(...prices);
	const colors = unique(variants.map((v) => colorLabel(v.color)));
	const sizes = unique(variants.map((v) => v.size));
	const facts = [
		prices.length
			? low === high
				? `giá ${money(low)}`
				: `giá từ ${money(low)}`
			: "",
		colors.length ? `màu ${colors.join(", ")}` : "",
		sizes.length
			? `size ${sizes.length > 3 ? `${sizes[0]}–${sizes.at(-1)}` : sizes.join(", ")}`
			: "",
	].filter(Boolean);
	const head = `${product.name} ${product.brand || "ELIMAZ"}${product.code ? ` (mã ${product.code})` : ""}${facts.length ? ": " + facts.join(", ") : ""}.`;
	const body = (product.description ?? []).find((p) => p.trim().length > 20);
	// A long model name leaves no room for a useful piece of the description: the facts alone end with a full stop.
	if (head.length > 120) return clip(head);
	return clip(
		body ? `${head} ${body}` : `${head} Thời trang công sở nữ, giao toàn quốc.`,
	);
}

/**
 * The one URL a product list is indexed under. Colour, size, price, attribute, sort and paging filters only narrow
 * the same list, so they point back to their category (or collection); a search (?q=) is not a landing page at all.
 */
export function listingCanonical(filters: Partial<CatalogFilter>) {
	const query = new URLSearchParams();
	// Order as the page heading reads them: a list ("Sản phẩm mới") narrowed to a category is its own page.
	if (filters.collection) query.set("collection", filters.collection);
	if (filters.categoryId) query.set("categoryId", filters.categoryId);
	const search = query.toString();
	return "/san-pham" + (search ? "?" + search : "");
}

/** Categories that are not office wear: their search title and snippet do not say "công sở". */
const offDuty = /ngủ|mặc nhà|ở nhà|nội y|đồ lót|phụ kiện|giày|dép/i;

/**
 * Search title and snippet of a product list (/san-pham, a category, a list), from the same count and price the page
 * shows: "Sơ mi nữ – Thời trang công sở nữ · ELIMAZ" / "Sơ mi nữ ELIMAZ: 80 mẫu, giá từ 279.000 ₫. …". The price is
 * the lowest list price: a sale price would stay in Google after the sale.
 */
export function listingMeta(input: {
	/** Category or list name; absent for the whole catalogue. */
	name?: string;
	count: number;
	lowestListPrice?: number;
	/** Top-level category names, for the whole-catalogue snippet. */
	kinds: string[];
}) {
	const from =
		input.lowestListPrice !== undefined && input.count
			? `, giá từ ${money(input.lowestListPrice)}`
			: "";
	if (!input.name)
		return {
			title: "Tất cả sản phẩm – Thời trang công sở nữ · ELIMAZ",
			description: clip(
				`Thời trang công sở nữ ELIMAZ: ${input.count} mẫu ${input.kinds.map((k) => k.toLocaleLowerCase("vi")).join(", ")}${from}. Mẫu mới mỗi tuần, giao toàn quốc.`,
			),
		};
	const office = !offDuty.test(input.name);
	return {
		title: office
			? `${input.name} – Thời trang công sở nữ · ELIMAZ`
			: `${input.name} – Thời trang nữ · ELIMAZ`,
		description: clip(
			office
				? `${input.name} ELIMAZ: ${input.count} mẫu${from}. Thời trang công sở nữ cho dân văn phòng và giáo viên, mẫu mới mỗi tuần, giao toàn quốc.`
				: `${input.name} ELIMAZ: ${input.count} mẫu${from}. Giao toàn quốc.`,
		),
	};
}

/** schema.org Product: name, photos, code, brand and one offer with the price and stock the page shows. */
export function productJsonLd(
	product: PublicProduct,
	options: { origin: string; categoryName?: string },
) {
	const url = `${options.origin}/san-pham/${product.slug}`;
	const images = unique(
		Object.values(product.galleryByColor).flatMap((photos) =>
			photos.slice(0, 2).map((p) => new URL(p.url, options.origin).href),
		),
	).slice(0, 10);
	const variants = sellable(product);
	const prices = variants.map(currentPrice).filter((p) => p > 0);
	const inStock = product.variants.some((v) => v.available > 0);
	const availability = `https://schema.org/${inStock ? "InStock" : "OutOfStock"}`;
	const saleEnds = variants
		.filter((v) => v.saleUnitPrice !== undefined && v.saleEndsAt)
		.map((v) => v.saleEndsAt!)
		.sort()[0];
	const low = Math.min(...prices),
		high = Math.max(...prices);
	const offers = !prices.length
		? undefined
		: low === high
			? {
					"@type": "Offer",
					url,
					price: low,
					priceCurrency: "VND",
					availability,
					itemCondition: "https://schema.org/NewCondition",
					...(saleEnds ? { priceValidUntil: saleEnds.slice(0, 10) } : {}),
					seller: { "@type": "Organization", name: "ELIMAZ" },
				}
			: {
					"@type": "AggregateOffer",
					url,
					lowPrice: low,
					highPrice: high,
					offerCount: variants.length,
					priceCurrency: "VND",
					availability,
				};
	const colors = unique(product.variants.map((v) => colorLabel(v.color)));
	const material = product.specs
		?.find((s) => /chất liệu/i.test(s.name))
		?.values.join(", ");
	return {
		"@context": "https://schema.org",
		"@type": "Product",
		name: product.name,
		url,
		...(images.length ? { image: images } : {}),
		description: productDescription(product),
		...(product.code ? { sku: product.code, mpn: product.code } : {}),
		brand: { "@type": "Brand", name: product.brand || "ELIMAZ" },
		...(options.categoryName ? { category: options.categoryName } : {}),
		...(material ? { material } : {}),
		...(colors.length ? { color: colors.join(", ") } : {}),
		...(offers ? { offers } : {}),
	};
}

/** schema.org BreadcrumbList: Trang chủ › (parent category) › category › page, as absolute URLs. */
export function breadcrumbJsonLd(
	origin: string,
	trail: { name: string; path: string }[],
) {
	return {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: [{ name: "Trang chủ", path: "/" }, ...trail].map(
			(item, i) => ({
				"@type": "ListItem",
				position: i + 1,
				name: item.name,
				item: origin + (item.path === "/" ? "" : item.path),
			}),
		),
	};
}

/** The product's category trail for breadcrumbs: Nhanh's parent category (if any), then its own category. */
export function categoryTrail(product: PublicProduct, categories: Category[]) {
	const own = categories.find((c) => c.id === product.categoryId);
	const parent = own?.parentId
		? categories.find((c) => c.id === own.parentId)
		: undefined;
	return [parent, own]
		.filter((c): c is Category => Boolean(c))
		.map((c) => ({
			name: c.name,
			path: listingCanonical({ categoryId: c.id }),
		}));
}

/** schema.org Organization + WebSite (with the site search) for every page. */
export function siteJsonLd(options: {
	origin: string;
	sameAs: string[];
	email?: string;
	hotline?: string;
}) {
	const { origin } = options;
	return [
		{
			"@context": "https://schema.org",
			"@type": "Organization",
			"@id": `${origin}/#organization`,
			name: "ELIMAZ",
			url: origin,
			logo: `${origin}/icon.png`,
			slogan: "Feel free to buy · Thoải mái mua sắm",
			...(options.sameAs.length ? { sameAs: options.sameAs } : {}),
			...(options.email || options.hotline
				? {
						contactPoint: {
							"@type": "ContactPoint",
							contactType: "customer service",
							areaServed: "VN",
							availableLanguage: "vi",
							...(options.hotline ? { telephone: options.hotline } : {}),
							...(options.email ? { email: options.email } : {}),
						},
					}
				: {}),
		},
		{
			"@context": "https://schema.org",
			"@type": "WebSite",
			"@id": `${origin}/#website`,
			name: "ELIMAZ",
			alternateName: "ELIMAZ thời trang công sở nữ",
			url: origin,
			inLanguage: "vi-VN",
			publisher: { "@id": `${origin}/#organization` },
			potentialAction: {
				"@type": "SearchAction",
				target: {
					"@type": "EntryPoint",
					urlTemplate: `${origin}/tim-kiem?q={search_term_string}`,
				},
				"query-input": "required name=search_term_string",
			},
		},
	];
}

/** JSON for a <script type="application/ld+json">: "<" escaped so a product name can never close the tag. */
export const jsonLdText = (data: unknown) =>
	JSON.stringify(data).replace(/</g, "\\u003c");
