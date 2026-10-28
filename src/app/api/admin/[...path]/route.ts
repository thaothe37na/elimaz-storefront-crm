import { resolve } from "node:path";
import { createAdminHandler } from "../../../../server/admin/http";
import { readCommerce } from "../../../../server/commerce/read";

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
		homeProducts: () => readCommerce().catalog({ size: 100 }).items,
		specProducts: () => readCommerce().campaignCatalog(),
		// Operators see every listed model; hidden ones come from the override table.
		products: () => {
			try {
				return readCommerce().catalog({ size: 100 }).items;
			} catch {
				return [];
			}
		},
	})(request, path);
}

export { handler as GET, handler as POST };
