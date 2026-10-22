import { resolve } from "node:path";
import { getVerifiedCustomer } from "../../../../server/auth/access";
import { createHandler } from "../../../../server/commerce/http";
import type { Config } from "../../../../server/commerce/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function handler(
	request: Request,
	context: { params: Promise<{ path: string[] }> },
) {
	const mode = process.env.COMMERCE_MODE ?? "fixture";
	const deployment = process.env.DEPLOYMENT_STAGE ?? "staging";
	const config: Config = {
		mode: mode as Config["mode"],
		deployment: deployment as Config["deployment"],
		origin: process.env.APP_ORIGIN ?? "http://127.0.0.1:4175",
		dataDir: resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data"),
	};
	return context.params.then(({ path }) =>
		createHandler(config, {
			customerId: async (request) =>
				(await getVerifiedCustomer(request.headers))?.id,
		})(request, path),
	);
}

export {
	handler as GET,
	handler as POST,
	handler as PUT,
	handler as PATCH,
	handler as DELETE,
};
