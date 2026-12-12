import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
// ANALYTICS_CONSENT=off (no cookie bar) with fake GA4, Clarity and Meta Pixel ids; separate port and data.
const dataDir = resolve(".test-browser-data", "analytics-open-" + randomUUID());
export default defineConfig({
	testDir: "./tests/e2e-analytics-open",
	fullyParallel: false,
	workers: 1,
	use: { baseURL: "http://127.0.0.1:4179", trace: "retain-on-failure" },
	// The site does not measure automated browsers (navigator.webdriver, 17/11); these tests play a real shopper, so
	// the automation flag is off. tests/e2e-analytics-open/measuring-guard.spec.ts turns it back on where it checks it.
	projects: [
		{
			name: "chromium",
			use: {
				...devices["Desktop Chrome"],
				launchOptions: {
					args: ["--disable-blink-features=AutomationControlled"],
				},
			},
		},
	],
	webServer: {
		stdout: "pipe",
		command:
			process.env.PLAYWRIGHT_PRODUCTION === "1"
				? "npx next start --hostname 127.0.0.1 --port 4179"
				: "npx next dev --hostname 127.0.0.1 --port 4179",
		url: "http://127.0.0.1:4179",
		reuseExistingServer: false,
		env: {
			APP_ORIGIN: "http://127.0.0.1:4179",
			COMMERCE_MODE: "fixture",
			FIXTURE_DATA_DIR: dataDir,
			SITE_FREE_SHIP_THRESHOLD: "500000",
			GA_MEASUREMENT_ID: "G-TEST12345",
			CLARITY_PROJECT_ID: "testclarity1",
			META_PIXEL_ID: "1234567890123456",
			ANALYTICS_CONSENT: "off",
			// Strictest setting: the tools must still load when the nonce CSP blocks everything else (csp.spec.ts).
			CSP_MODE: "enforce",
		},
		timeout: 120000,
	},
});
