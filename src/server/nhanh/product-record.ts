import { z } from "zod";

/**
 * The Nhanh product fields the website keeps, beyond what checkout needs (mapping.ts: price, stock, colour/size,
 * images, status). One registry, read the same way from product/list, product/detail and webhook payloads:
 *
 * - A full product/list row describes the product completely: a field it lacks is stored as `empty` ("not set").
 * - A webhook payload may omit fields: those come back `null` ("unknown") and the snapshot keeps what it had.
 *
 * Adding a field = one entry here. The snapshot merge and the rescan after an upgrade follow from this list.
 * Whitelist only: costs, suppliers and import prices are never read.
 */
const int = z.coerce.number().int();
const text = z.string().trim().max(500);
/** The live API may send arrays as JSON strings ("[12,15]") or plain lists ("12,15"), like depotIds. */
const idList = z.preprocess((v) => {
	if (typeof v !== "string") return v;
	try {
		return v.trim().startsWith("[")
			? JSON.parse(v)
			: v.split(",").filter((x) => x.trim());
	} catch {
		return null;
	}
}, z.array(int.positive()));
const attribute = z.object({
	name: z.string().trim().min(1).max(100),
	value: z.string().trim().max(200),
	/** Display order of the attribute and of its value in Nhanh (product/list and detail; not in webhooks). */
	order: int.optional().nullable(),
	orderValue: int.optional().nullable(),
});
export type NhanhAttribute = {
	name: string;
	value: string;
	order?: number;
	orderValue?: number;
};

/** Each reader returns undefined when the payload does not carry the field. Unreadable values count as absent. */
const fields = {
	/** Nhanh createdAt (unix seconds): "Mới nhất". Product scans only. */
	createdAt: {
		scope: "model",
		empty: null as number | null,
		read: (r: Raw) =>
			z.coerce.number().int().positive().catch(0).parse(r.createdAt) ||
			undefined,
	},
	/** Nhanh label ids ("Nhãn"); names from product/tags. Homepage shelves. */
	tagIds: {
		scope: "model",
		empty: [] as number[],
		read: (r: Raw) =>
			idList.optional().nullable().catch(null).parse(r.tagIds) ?? undefined,
	},
	/** "Xuất xứ" as staff typed it (cleaned when shown). Set on the parent or only on SKUs. */
	origin: {
		scope: "both",
		empty: "",
		read: (r: Raw) =>
			z
				.string()
				.trim()
				.max(100)
				.optional()
				.nullable()
				.catch(null)
				.parse(r.countryName) || undefined,
	},
	/** "Thương hiệu" id; product/list sends brandId, webhooks brand {id, name}. Names from product/brand. */
	brandId: {
		scope: "both",
		empty: 0,
		read: (r: Raw) =>
			int.nonnegative().optional().nullable().catch(null).parse(r.brandId) ||
			int
				.positive()
				.optional()
				.nullable()
				.catch(null)
				.parse((r.brand as { id?: unknown } | null)?.id) ||
			undefined,
	},
	/** Every Nhanh attribute (Màu sắc, Kích thước and any staff add: Chất liệu, Kiểu cổ…), in Nhanh's order. */
	attributes: {
		scope: "both",
		empty: [] as NhanhAttribute[],
		read: (r: Raw): NhanhAttribute[] | undefined => {
			if (!Array.isArray(r.attributes)) return undefined;
			return r.attributes.flatMap((a) => {
				const p = attribute.safeParse(a);
				if (!p.success || !p.data.value) return [];
				return [
					{
						name: p.data.name,
						value: p.data.value,
						...(p.data.order != null ? { order: p.data.order } : {}),
						...(p.data.orderValue != null
							? { orderValue: p.data.orderValue }
							: {}),
					},
				];
			});
		},
	},
	/** "Giá cũ" (Website tab), before VAT like the retail price. 0 = none. */
	oldPrice: {
		scope: "both",
		empty: 0,
		read: (r: Raw) => {
			const prices = r.prices as { old?: unknown } | null | undefined;
			if (!prices || !("old" in prices)) return undefined;
			return z.coerce.number().nonnegative().catch(0).parse(prices.old);
		},
	},
	barcode: {
		scope: "both",
		empty: "",
		read: (r: Raw) =>
			typeof r.barcode === "string"
				? r.barcode.trim().slice(0, 100)
				: undefined,
	},
	/** "Bảo hành": months and the service contact. Nhanh sends [] when none. */
	warranty: {
		scope: "both",
		empty: null as null | { months: number; phone: string; address: string },
		read: (r: Raw) => {
			if (!("warranty" in r)) return undefined;
			const w = z
				.object({
					month: int.nonnegative().catch(0),
					phone: text.catch(""),
					address: text.catch(""),
				})
				.partial()
				.safeParse(r.warranty);
			if (!w.success || !w.data.month) return null;
			return {
				months: w.data.month,
				phone: w.data.phone ?? "",
				address: w.data.address ?? "",
			};
		},
	},
	/** Package size in cm (Chiều dài/rộng/cao); 0 = not entered. Weight stays in mapping.ts (shipping fee). */
	dimensions: {
		scope: "both",
		empty: null as null | { length: number; width: number; height: number },
		read: (r: Raw) => {
			const s = r.shipping as Record<string, unknown> | null | undefined;
			if (!s || typeof s !== "object") return undefined;
			const n = (v: unknown) =>
				z.coerce
					.number()
					.nonnegative()
					.catch(0)
					.parse(v ?? 0);
			const d = { length: n(s.length), width: n(s.width), height: n(s.height) };
			return d.length && d.width && d.height ? d : null;
		},
	},
} as const;
type Raw = Record<string, unknown>;
type Fields = typeof fields;
type Value<K extends keyof Fields> =
	| Fields[K]["empty"]
	| NonNullable<ReturnType<Fields[K]["read"]>>;
export type RecordField = keyof Fields;
type Scoped<S extends string> = {
	[K in RecordField as Fields[K]["scope"] extends S
		? K
		: never]?: Value<K> | null;
};
/** Registry fields on a model row; null/absent = unknown (a webhook that did not carry it). */
export type ModelFields = Scoped<"model" | "both">;
/** Registry fields on a SKU row. */
export type VariantFields = Scoped<"variant" | "both">;

const keys = Object.keys(fields) as RecordField[];
const scopeOf = (k: RecordField): "model" | "variant" | "both" =>
	fields[k].scope;
export const MODEL_FIELDS = keys.filter((k) => scopeOf(k) !== "variant");
export const VARIANT_FIELDS = keys.filter((k) => scopeOf(k) !== "model");

function pick(raw: Raw, list: RecordField[], full: boolean) {
	const out: Record<string, unknown> = {};
	for (const k of list) {
		const v = fields[k].read(raw);
		out[k] = v !== undefined ? v : full ? fields[k].empty : null;
	}
	return out;
}
/** Registry values of one Nhanh row for its model (parent or standalone product). */
export const modelFields = (raw: Raw, full: boolean) =>
	pick(raw, MODEL_FIELDS, full) as ModelFields;
/** Registry values of one Nhanh row for a SKU. */
export const variantFields = (raw: Raw, full: boolean) =>
	pick(raw, VARIANT_FIELDS, full) as VariantFields;

/**
 * A stored row updated by a newer one: registry fields the newer row does not know (null/absent) keep their
 * stored value. Everything else comes from the newer row.
 */
export function mergeRecord<T extends Record<string, unknown>>(
	stored: Record<string, unknown> | null,
	next: T,
	list: RecordField[],
): T {
	if (!stored) return next;
	const out: Record<string, unknown> = { ...next };
	for (const k of list)
		if (out[k] == null && stored[k] != null) out[k] = stored[k];
	return out as T;
}

/** A Nhanh product category (product/category). Icon, SEO and "show on home" are not in the API. */
export type CategoryRow = {
	id: number;
	name: string;
	parentId: number | null;
	/** "Thứ tự" in Nhanh; 0 = not set. */
	order: number;
	/** "Ảnh" (absolute URL) or "". */
	image: string;
	/** "Mô tả chi tiết" (HTML as staff wrote it) or "". */
	content: string;
	/** 1 active, 2 paused. */
	status: number;
};
const categorySchema = z.object({
	id: int.positive(),
	name: z.string().trim().min(1),
	parentId: int.optional().nullable().catch(null),
	order: int.optional().nullable().catch(null),
	image: z.string().trim().optional().nullable().catch(null),
	content: z.string().max(50_000).optional().nullable().catch(null),
	status: int.optional().nullable().catch(null),
});
export function readCategory(raw: unknown): CategoryRow | null {
	const r = categorySchema.safeParse(raw);
	if (!r.success) return null;
	const c = r.data;
	return {
		id: c.id,
		name: c.name,
		parentId: c.parentId || null,
		order: c.order && c.order > 0 ? c.order : 0,
		// Only Nhanh's CDN, the image host the website allows (next.config remotePatterns).
		image:
			c.image && /^https:\/\/([a-z0-9-]+\.)*nvncdn\.com\//i.test(c.image)
				? c.image
				: "",
		content: c.content?.trim() ?? "",
		status: c.status ?? 1,
	};
}

/**
 * Snapshot version. It changes whenever the registry does, which forces one full product rescan after an
 * upgrade (a new field is then filled for every product). Bump the number for a change the key list cannot show.
 */
export const CATALOG_SCHEMA = `7:${keys.join(",")}`;
