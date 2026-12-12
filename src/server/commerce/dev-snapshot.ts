import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";

/**
 * Local development with the real shop (owner 29/10: "môi trường dev trên máy t"): `npm run dev:data` saves what
 * elimaz.com shows publicly (products, prices, stock, photos, categories) to a file, and fixture mode reads it instead
 * of the built-in test products when FIXTURE_CATALOG_FILE points at it. Fixture mode only runs on localhost and never
 * talks to the CRM, so orders placed this way stay on the developer's machine.
 */
export type DevSnapshot = {
	takenAt: string;
	products: PublicProduct[];
	categories: Category[];
	/** Categories with nothing on sale yet ("Sắp ra mắt"), when the snapshot has them. */
	upcoming?: Category[];
};
let cached: { file: string; mtime: number; data: DevSnapshot } | null = null;
export function devSnapshot(
	file = process.env.FIXTURE_CATALOG_FILE,
): DevSnapshot | null {
	if (!file) return null;
	const path = resolve(/*turbopackIgnore: true*/ file);
	const mtime = statSync(path).mtimeMs;
	if (cached?.file === path && cached.mtime === mtime) return cached.data;
	const data = JSON.parse(readFileSync(path, "utf8")) as DevSnapshot;
	if (!Array.isArray(data.products) || !Array.isArray(data.categories))
		throw new Error("FIXTURE_CATALOG_FILE is not a catalogue snapshot");
	cached = { file: path, mtime, data };
	return data;
}
/** The price the live site charged when the snapshot was taken (its sale price while that sale ran). */
export function snapshotPrice(
	v: { unitPrice: number; saleUnitPrice?: number; saleEndsAt?: string },
	now = Date.now(),
) {
	return v.saleUnitPrice !== undefined &&
		(!v.saleEndsAt || now < Date.parse(v.saleEndsAt))
		? v.saleUnitPrice
		: v.unitPrice;
}
