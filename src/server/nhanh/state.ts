import { z } from "zod";
import type { NhanhStore } from "./store";

/**
 * Typed entries of nhanh_state (JSON values). Each key has one schema, so every reader gets the same checked
 * shape and a value written by an older version (or damaged) reads as the fallback instead of breaking a page.
 */
export function stateKey<T>(key: string, schema: z.ZodType<T>, fallback: T) {
	return {
		key,
		get(store: Pick<NhanhStore, "getState">): T {
			const raw = store.getState(key);
			if (!raw) return fallback;
			try {
				const r = schema.safeParse(JSON.parse(raw));
				return r.success ? r.data : fallback;
			} catch {
				return fallback;
			}
		},
		set(store: Pick<NhanhStore, "setState">, value: T) {
			store.setState(key, JSON.stringify(value));
		},
	};
}

const named = z.array(z.object({ id: z.number(), name: z.string() }));
/** Label names ("Nhãn sản phẩm") by id, from product/tags. */
export const productTags = stateKey("productTags", named, []);
/** Active brand names ("Thương hiệu") by id, from product/brand. */
export const productBrands = stateKey("productBrands", named, []);
/**
 * "Thứ tự" of each attribute in Nhanh (Sản phẩm → Thuộc tính), keyed by name in lower case. product/list always
 * sends 0; product/detail sends the real order, so the description pass collects it.
 */
export const attributeOrder = stateKey(
	"attributeOrder",
	z.record(z.string(), z.number()),
	{},
);
/** Units sold per SKU over the last 30 days, every channel; `at` = when counted. */
export const sales30 = stateKey(
	"sales30",
	z.object({
		at: z.number().catch(0),
		byVariant: z.record(z.string(), z.number()).catch({}),
	}),
	{ at: 0, byVariant: {} },
);
