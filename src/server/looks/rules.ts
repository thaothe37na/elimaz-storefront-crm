import { z } from "zod";
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";

/**
 * "Hôm nay mặc gì?" (owner 29/10): staff build a few occasions in the admin. Each one is a model photo plus the
 * pieces she wears (1–3 products, with the colour in the photo and where each piece sits on it). Prices, sale prices,
 * sizes and stock are never stored here: they come from the live catalogue when the home renders, so a look can never
 * show a price or a size that is not real, and it hides itself when a piece stops selling.
 */
/**
 * Owner 13/11 ("cho thêm không giới hạn"): staff keep a library of looks, each with its own link to send to customers;
 * only the ones switched on show on the home, at most MAX_HOME_LOOKS so the occasion row stays one short row. MAX_LOOKS
 * is only a safety stop against runaway saves.
 */
export const MAX_LOOKS = 500;
export const MAX_HOME_LOOKS = 6;
export const MAX_LOOK_ITEMS = 3;
const text = (max: number) => z.string().trim().max(max).default("");
const percent = z.number().min(0).max(100);
export const lookItemSchema = z.strictObject({
	productId: z.string().trim().min(1).max(80),
	/** The colour worn in the photo; blank = the first colour in stock. */
	color: text(60),
	/** Where the piece sits on the photo, in % of its width and height (the dot shoppers tap). */
	x: percent,
	y: percent,
});
export const lookSchema = z
	.strictObject({
		id: z.string().uuid(),
		enabled: z.boolean(),
		/** The occasion, e.g. "Đi làm ngày thường". */
		name: z.string().trim().min(1).max(28),
		/** Headline under it; blank = the pieces' names. */
		title: text(60),
		/** Owner 04/11 (option A): the occasion as a moment, "Sáng thứ Hai, họp quan trọng — mặc gì để tự tin?";
		 * blank = "Mặc gì cho <occasion>?". Written by staff, never generated. */
		headline: text(90),
		/** One or two sentences on why this look suits the moment; blank = not shown. Written by staff. */
		story: text(220),
		items: z.array(lookItemSchema).min(1).max(MAX_LOOK_ITEMS),
		/** One of the pieces' catalogue photos (its URL as the catalogue gives it). */
		photo: z.string().trim().min(1).max(500),
		/** Categories for "Thêm lựa chọn cho dịp này"; empty = the pieces' own categories. */
		categoryIds: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
		/** Optional line on the photo, "Mẫu 1m62 · size S"; typed by staff, the catalogue has no such field. */
		modelHeight: z.number().int().min(130).max(200).optional(),
		modelSize: text(6),
		startsAt: z.iso.datetime().optional(),
		endsAt: z.iso.datetime().optional(),
	})
	.refine(
		(l) => new Set(l.items.map((i) => i.productId)).size === l.items.length,
	)
	.refine(
		(l) =>
			!l.startsAt || !l.endsAt || Date.parse(l.startsAt) < Date.parse(l.endsAt),
	);
export type Look = z.infer<typeof lookSchema>;
export const lookListSchema = z.strictObject({
	revision: z.number().int().safe().nonnegative(),
	looks: z
		.array(lookSchema)
		.max(MAX_LOOKS)
		.refine((list) => new Set(list.map((l) => l.id)).size === list.length)
		.refine((list) => list.filter((l) => l.enabled).length <= MAX_HOME_LOOKS, {
			message: `At most ${MAX_HOME_LOOKS} looks on the home`,
		}),
});

export type ResolvedLookItem = {
	product: PublicProduct;
	color: string;
	x: number;
	y: number;
};
export type ResolvedLook = {
	id: string;
	name: string;
	title: string;
	headline?: string;
	story?: string;
	photo: { url: string; alt: string };
	model?: string;
	items: ResolvedLookItem[];
	/**
	 * The occasion's best sellers (last 30 days), most sold first: "Bán chạy cho dịp này" under the look. Empty when
	 * fewer than PICKS of them sold.
	 */
	more: PublicProduct[];
};
/** Why a look is not on the home right now (shown to staff next to it). */
export type LookHidden =
	| "disabled"
	| "scheduled"
	| "expired"
	| "product-missing"
	| "sold-out"
	| "photo-missing";
export type LookExplained = {
	id: string;
	shown?: ResolvedLook;
	hidden?: LookHidden;
	/** The product that caused product-missing / sold-out, for the admin message. */
	productId?: string;
	/** The automatic headline, so the admin can show what a blank field becomes. */
	autoTitle?: string;
};

const colorsOf = (p: PublicProduct) => [
	...new Set(p.variants.map((v) => v.color)),
];
/** The colour staff picked when the product still has it, else its first colour with stock. */
function colorFor(p: PublicProduct, wanted: string) {
	if (wanted && colorsOf(p).includes(wanted)) return wanted;
	return p.variants.find((v) => v.available > 0)?.color ?? colorsOf(p)[0] ?? "";
}
/** "Sơ mi dài tay nhún vai, quần suông": the pieces' names, as one line. */
export function autoTitle(products: PublicProduct[]) {
	return products
		.map((p, i) =>
			i === 0
				? p.name
				: p.name.charAt(0).toLocaleLowerCase("vi") + p.name.slice(1),
		)
		.join(", ");
}
/** "Mẫu 1m62 · size S", "Mẫu 1m62", "Mẫu mặc size S" or nothing. */
export function modelLine(height?: number, size?: string) {
	const h = height
		? `${Math.floor(height / 100)}m${String(height % 100).padStart(2, "0")}`
		: "";
	if (h && size) return `Mẫu ${h} · size ${size}`;
	if (h) return `Mẫu ${h}`;
	if (size) return `Mẫu mặc size ${size}`;
	return undefined;
}
const MORE = 7;
/** "Cùng dịp này" in the look panel: one full row on a laptop, two rows of two on a phone. */
export const PICKS = 4;

type Context = {
	/** Products on sale now, with today's prices (the home's catalogue). */
	products: PublicProduct[];
	categories: Category[];
	now: number;
};
/** Every look with what it would show now, or why it is hidden. The home and the admin preview both use it. */
export function explainLooks(
	looks: Look[],
	ctx: Context,
	/** A look's own page (/bo-phoi/…): a look not on the home still shows by its link (owner 13/11). */
	opts: { ignoreEnabled?: boolean } = {},
): LookExplained[] {
	const { products, categories, now } = ctx;
	return looks.map((l): LookExplained => {
		const pieces = l.items.map((i) => ({
			item: i,
			product: products.find((p) => p.id === i.productId),
		}));
		const found = pieces.flatMap((x) => x.product ?? []);
		const auto = autoTitle(found);
		const hide = (hidden: LookHidden, productId?: string): LookExplained => ({
			id: l.id,
			hidden,
			...(productId ? { productId } : {}),
			...(auto ? { autoTitle: auto } : {}),
		});
		if (!l.enabled && !opts.ignoreEnabled) return hide("disabled");
		if (l.startsAt && now < Date.parse(l.startsAt)) return hide("scheduled");
		if (l.endsAt && now >= Date.parse(l.endsAt)) return hide("expired");
		const missing = pieces.find((x) => !x.product);
		if (missing) return hide("product-missing", missing.item.productId);
		const items = pieces.map(({ item, product }) => {
			const p = product as PublicProduct;
			return {
				product: p,
				color: colorFor(p, item.color),
				x: item.x,
				y: item.y,
			};
		});
		// A piece with nothing left to buy (no size of any colour) would leave a look shoppers cannot complete.
		const soldOut = items.find(
			(i) => !i.product.variants.some((v) => v.available > 0),
		);
		if (soldOut) return hide("sold-out", soldOut.product.id);
		const photo = found
			.flatMap((p) => Object.values(p.galleryByColor).flat())
			.find((img) => img.url === l.photo);
		if (!photo) return hide("photo-missing");
		const known = new Set(categories.map((c) => c.id));
		const wanted = (
			l.categoryIds.length
				? l.categoryIds
				: [...new Set(found.map((p) => p.categoryId))]
		).filter((id) => known.has(id) || found.some((p) => p.categoryId === id));
		// Only what can be bought: photos, a size in stock and a price (0 ₫ is not for sale, owner 04/11).
		const buyable = (p: PublicProduct) =>
			!found.some((f) => f.id === p.id) &&
			p.mediaStatus === "AVAILABLE" &&
			p.variants.some((v) => v.available > 0 && v.unitPrice > 0);
		const matched = products.filter(
			(p) => wanted.includes(p.categoryId) && buyable(p),
		);
		// "Bán chạy cho dịp này" (owner 04/11, replaces "Cùng dịp này"): the occasion's best sellers of the last 30 days,
		// newest first on a tie; no filling with other products, and nothing when fewer than PICKS sell.
		const ranked = matched
			.filter((p) => (p.soldRecently ?? 0) > 0)
			.sort((x, y) => (y.soldRecently ?? 0) - (x.soldRecently ?? 0));
		const more = ranked.length >= PICKS ? ranked.slice(0, MORE) : [];
		const model = modelLine(l.modelHeight, l.modelSize || undefined);
		return {
			id: l.id,
			...(auto ? { autoTitle: auto } : {}),
			shown: {
				id: l.id,
				name: l.name,
				title: l.title || auto,
				...(l.headline ? { headline: l.headline } : {}),
				...(l.story ? { story: l.story } : {}),
				photo: { url: photo.url, alt: `${l.name}: ${l.title || auto}` },
				...(model ? { model } : {}),
				items,
				more,
			},
		};
	});
}
export function resolveLooks(looks: Look[], ctx: Context): ResolvedLook[] {
	return explainLooks(looks, ctx).flatMap((e) => e.shown ?? []);
}
