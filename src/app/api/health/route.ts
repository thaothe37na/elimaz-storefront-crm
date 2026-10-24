import { accessSync, constants, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { readCommerce } from "../../../server/commerce/read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Readiness for monitoring; "?live" is liveness for the container check. Reports states only, never secrets or data.
// Liveness leaves Nhanh out on purpose: during a Nhanh outage the site still serves the last catalog, the order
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
	const healthy = Object.values(checks).every((v) => v === "ok");
	return Response.json(
		{
			status: healthy ? "ok" : "degraded",
			mode: process.env.COMMERCE_MODE ?? "fixture",
			stage: process.env.DEPLOYMENT_STAGE ?? "staging",
			checks,
		},
		{
			status: healthy ? 200 : 503,
			headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
		},
	);
}
