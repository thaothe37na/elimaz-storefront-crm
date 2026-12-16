import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import {
	AFF_CRM_PORT,
	AFF_OFF_PORT,
	AFF_ON_PORT,
	AFF_SECRET,
} from "./tests/support/affiliate-e2e";
import { TEST_SERVICE_KEY } from "./tests/support/fake-crm";

// CTV (affiliate) e2e on its own ports, so the owner's apps (4176 admin, 4180 dev) are never touched. The CRM is the
// fake CRM the specs start on 4198. Two runs (one dev server per folder, so not both at once):
//   npx playwright test -c playwright.affiliate.config.ts                  flag on  (4186)
//   AFF_FLAG=off npx playwright test -c playwright.affiliate.config.ts     flag off (4187)
const dir = (name: string) =>
	resolve(".test-browser-data", `${name}-${randomUUID()}`);
const server = (port: number, on: boolean) => ({
	command: `npx next dev --hostname 127.0.0.1 --port ${port}`,
	url: `http://127.0.0.1:${port}`,
	reuseExistingServer: false,
	timeout: 120_000,
	env: {
		APP_ORIGIN: `http://127.0.0.1:${port}`,
		FIXTURE_DATA_DIR: dir(on ? "aff-on" : "aff-off"),
		SITE_FREE_SHIP_THRESHOLD: "500000",
		PROMO_VOUCHER_ENABLED: "0",
		PROMO_FLASH_ENABLED: "0",
		LOYALTY_ENABLED: "0",
		CRM_API_URL: `http://127.0.0.1:${AFF_CRM_PORT}`,
		CRM_SERVICE_KEY: TEST_SERVICE_KEY,
		...(on
			? { AFFILIATE_ENABLED: "1", AFFILIATE_COOKIE_SECRET: AFF_SECRET }
			: {}),
	},
});
const off = process.env.AFF_FLAG === "off";
export default defineConfig({
	testDir: "./tests/e2e",
	testMatch: "affiliate-*.spec.ts",
	fullyParallel: false,
	workers: 1,
	use: { trace: "retain-on-failure" },
	projects: [
		{
			name: off ? "off" : "on",
			use: {
				...devices["Desktop Chrome"],
				baseURL: `http://127.0.0.1:${off ? AFF_OFF_PORT : AFF_ON_PORT}`,
			},
		},
	],
	webServer: server(off ? AFF_OFF_PORT : AFF_ON_PORT, !off),
});
