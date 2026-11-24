import { resolve } from "node:path";
import { createAdminHandler } from "../../../../server/admin/http";
import { catalogAll, readCommerce } from "../../../../server/commerce/read";
import { commerceMode } from "../../../../server/crm/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handler(
	request: Request,
	context: { params: Promise<{ path: string[] }> },
) {
	const { path } = await context.params;
	return createAdminHandler({
		dataDir: resolve(
			/*turbopackIgnore: true*/ process.env.FIXTURE_DATA_DIR ?? ".fixture-data",
		),
		origin: process.env.APP_ORIGIN ?? "http://127.0.0.1:4175",
		mode:
			(process.env.COMMERCE_MODE ?? "fixture") === "nhanh"
				? "nhanh"
				: "fixture",
		campaignCatalog: () => readCommerce().campaignCatalog(),
		categories: () => readCommerce().categories(),
		// Every product, all pages: the looks and banner pickers search the whole catalogue (09/11: EQ27.008, the 158th
		// model, could not be found while only the newest 100 were read).
		homeProducts: () => catalogAll(readCommerce()),
		carrierCatalog: () => readCommerce().carrierCatalog(),
		commerceSource: commerceMode(),
	})(request, path);
}

export { handler as GET, handler as POST };
