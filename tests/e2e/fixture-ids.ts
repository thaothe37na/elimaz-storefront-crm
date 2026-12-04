// Ids and paths of the e2e fixture records, for whichever commerce source the suite runs on (Task 218, table "Test e2e
// phụ thuộc mã cứng" of docs/tasks/task-218.md). The fixture source serves the fixture keys as they are
// ("test-skirt-navy-xl", "/san-pham/chan-vay-chu-a-xoe", "categoryId=test-skirts"). playwright.crm.config.ts sets
// E2E_COMMERCE_SOURCE=crm, where the website shows the CRM's records the seed made from the same fixture: variant
// crm-<uuid>, model crm-model-<uuid>, category crm-cat-<uuid> (src/server/crm/mapping.ts), product path
// /san-pham/<name>-<code> (`storefrontSlug` of the exported file, E2E_CRM_FIXTURE_FILE). The uuids are UUID v5 of the
// fixture keys (scripts/fixture-uuid.ts), so only the product paths need the file.
//
// Node built-ins only and no import.meta: Playwright loads specs as CommonJS. Values are plain strings, so a spec passes
// them into page.evaluate / addInitScript as arguments (a browser function cannot call these helpers).
import { readFileSync } from "node:fs";

import { crmVariantId, fixtureUuid } from "../../scripts/fixture-uuid";

/** True when the suite runs against a CRM (playwright.crm.config.ts). */
export const onCrm = process.env.E2E_COMMERCE_SOURCE === "crm";

/** The website's id of fixture variant `key` (e.g. "test-skirt-navy-xl"). */
export const variantId = (key: string) => (onCrm ? crmVariantId(key) : key);

/** The website's id of fixture model `key` (e.g. "test-skirt"). */
export const productId = (key: string) =>
	onCrm ? `crm-model-${fixtureUuid("product", key)}` : key;

/** The website's id of fixture category `key` (e.g. "test-skirts"), as in `/san-pham?categoryId=…`. */
export const categoryId = (key: string) =>
	onCrm ? `crm-cat-${fixtureUuid("category", key)}` : key;

type ExportedProduct = {
	key: string;
	fixtureSlug: string;
	storefrontSlug: string;
};
let slugs: Map<string, string> | undefined;
function crmSlugs(): Map<string, string> {
	if (slugs) return slugs;
	const file = process.env.E2E_CRM_FIXTURE_FILE?.trim();
	if (!file)
		throw new Error(
			"E2E_CRM_FIXTURE_FILE is not set: the CRM suite needs the file the CRM was seeded from (playwright.crm.config.ts)",
		);
	const data = JSON.parse(readFileSync(file, "utf8")) as {
		products: ExportedProduct[];
	};
	slugs = new Map();
	for (const p of data.products) {
		slugs.set(p.key, p.storefrontSlug);
		slugs.set(p.fixtureSlug, p.storefrontSlug);
	}
	return slugs;
}

/** The product's slug on this source; `slugOrKey` is the fixture slug ("chan-vay-chu-a-xoe") or the model key. */
export function productSlug(slugOrKey: string): string {
	if (!onCrm) return slugOrKey;
	const slug = crmSlugs().get(slugOrKey);
	if (!slug)
		throw new Error(
			`${slugOrKey} is not a product of the exported fixture (E2E_CRM_FIXTURE_FILE)`,
		);
	return slug;
}

/** `/san-pham/<slug>` of a fixture product on this source. */
export const productPath = (slugOrKey: string) =>
	`/san-pham/${productSlug(slugOrKey)}`;

/** A cart line of fixture variant `key`, as the website stores it in localStorage elimaz-cart-v1. */
export const line = (key: string, quantity = 1) => ({
	variantId: variantId(key),
	quantity,
});

/** { key: website id } of fixture variants, for a browser function that gets it as its argument (`v["test-…"]`). */
export const variantIds = (...keys: string[]): Record<string, string> =>
	Object.fromEntries(keys.map((key) => [key, variantId(key)]));

/** Skip reason for a test that sets its data up through the website admin, where on the CRM source that data is the
 * CRM's (the admin answers 410 moved_to_crm, src/server/admin/http.ts; task-218 table "Chức năng admin đã dời về CRM"). */
export const movedToCrm = (what: string) =>
	`${what} is set in the CRM on this source (website admin: 410 moved_to_crm, task-218)`;

/** The fixture model "Bộ đồ ngủ cao cấp" (test-nightwear) has no variant and no photo. The CRM source never shows such
 * a model (src/server/crm/mapping.ts mapCrmCatalog: nothing on sale; no photo with CRM_REQUIRE_IMAGES, owner decision
 * 22/10), so its page does not exist there and its category is "Sắp ra mắt". */
export const NO_VARIANT_MODEL =
	"the nightwear model has no variant and no photo: the CRM source never shows such a model (crm/mapping.ts)";

/** The CRM tells the website "in stock" or not for the catalogue (and "low" only at checkout), never a count: the
 * product page and the cart show no "Chỉ còn N" on that source (src/server/crm/mapping.ts AVAILABLE_UNITS). */
export const NO_EXACT_STOCK =
	'the CRM source gives no stock count to the catalogue, so the product page and the cart never show "Chỉ còn N" (crm/mapping.ts)';

/** The CRM seed turns on one test carrier ("Hãng giao hàng A", `--web-carrier`); the fixture has two (A and B). */
export const ONE_CARRIER =
	"the CRM seed turns on one test carrier (Hãng giao hàng A); this test needs the fixture's second carrier B (task-218)";
