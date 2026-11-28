import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../src/app/api/health/route";

afterEach(() => vi.unstubAllEnvs());

it("keeps the container alive when the CRM is unreachable, while readiness reports it", async () => {
	vi.stubEnv(
		"FIXTURE_DATA_DIR",
		await mkdtemp(join(tmpdir(), "elimaz-health-")),
	);
	// crm mode with no CRM settings: the shop cannot read the CRM at all.
	vi.stubEnv("COMMERCE_SOURCE", "crm");
	vi.stubEnv("CRM_API_URL", "");
	vi.stubEnv("CRM_SERVICE_KEY", "");
	vi.spyOn(console, "error").mockImplementation(() => {});
	const live = await GET(new Request("http://x/api/health?live"));
	expect(live.status).toBe(200);
	expect((await live.json()).checks).toEqual({ storage: "ok" });
	const ready = await GET(new Request("http://x/api/health"));
	expect(ready.status).toBe(503);
	const body = await ready.json();
	expect(body.checks.storage).toBe("ok");
	expect(body.checks.commerce).not.toBe("ok");
	expect(JSON.stringify(body)).not.toMatch(/token|secret/i);
});
