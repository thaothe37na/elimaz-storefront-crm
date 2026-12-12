import { accessSync, constants, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { readCommerce } from "../../../server/commerce/read";
import { commerceMode } from "../../../server/crm/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Readiness for monitoring; "?live" is liveness for the container check. Reports states only, never secrets or data.
// Liveness leaves the CRM out on purpose: during a CRM outage the site still serves the last catalog, the order
// pages and admin, so an unhealthy container (which the proxy stops routing to) would take all of that down too.
export async function GET(request: Request) {
	const live = new URL(request.url).searchParams.has("live");
	const checks: Record<string, "ok" | string> = {};
	const dataDir = resolve(
		/*turbopackIgnore: true*/ process.env.FIXTURE_DATA_DIR ?? ".fixture-data",
	);
	try {
		mkdirSync(dataDir, { recursive: true, mode: 0o700 });
		accessSync(dataDir, constants.W_OK);
		checks.storage = "ok";
	} catch {
		checks.storage = "NOT_WRITABLE";
	}
	if (!live)
		try {
			readCommerce().categories();
			checks.commerce = "ok";
		} catch (e) {
			checks.commerce = (e as { code?: string }).code ?? "UNAVAILABLE";
		}
	// The container check calls this every 30 s, so it doubles as the heartbeat for background work that must not
	// wait for shoppers: catalog/stock sync and token alerts (started by a read), and settling lost orders.
	// Never awaited and never part of the answer.
	if (live)
		void (async () => {
			const api = readCommerce();
			api.categories();
			await api.recoverStuck();
		})().catch(() => {});
	const healthy = Object.values(checks).every((v) => v === "ok");
	return Response.json(
		{
			status: healthy ? "ok" : "degraded",
			mode: commerceMode(),
			stage: process.env.DEPLOYMENT_STAGE ?? "staging",
			checks,
		},
		{
			status: healthy ? 200 : 503,
			headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
		},
	);
}
