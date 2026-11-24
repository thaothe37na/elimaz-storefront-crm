import { resolve } from "node:path";
import type { CatalogFilter } from "../../features/catalog/filters";
import { commerceMode } from "../crm/settings";
import { type Config, createCommerce } from "./service";
// Server components use the same commerce boundary as HTTP; never import fixture DTOs into client code.
export function readCommerce() {
	return createCommerce({
		mode: commerceMode() as Config["mode"],
		deployment: (process.env.DEPLOYMENT_STAGE ??
			"staging") as Config["deployment"],
		origin: process.env.APP_ORIGIN ?? "http://127.0.0.1:4175",
		dataDir: resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data"),
	});
}
/** Every product the filter matches: catalog() returns at most 100 per page, so follow its cursor to the end. */
export function catalogAll(
	api: ReturnType<typeof readCommerce>,
	filter: CatalogFilter = {},
) {
	const items: ReturnType<typeof api.catalog>["items"] = [];
	let cursor: string | undefined;
	do {
		const page = api.catalog({ ...filter, size: 100, cursor });
		items.push(...page.items);
		cursor = page.next ?? undefined;
	} while (cursor);
	return items;
}
