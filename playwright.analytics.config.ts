import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
// Measuring tools configured (fake GA4, Clarity and Meta Pixel ids): cookie bar, consent and events; separate port and data.
const dataDir = resolve(".test-browser-data", "analytics-" + randomUUID());
export default defineConfig({
	testDir: "./tests/e2e-analytics",
	fullyParallel: false,
	workers: 1,
	use: { baseURL: "http://127.0.0.1:4178", trace: "retain-on-failure" },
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
				? "npx next start --hostname 127.0.0.1 --port 4178"
				: "npx next dev --hostname 127.0.0.1 --port 4178",
		url: "http://127.0.0.1:4178",
		reuseExistingServer: false,
		env: {
			APP_ORIGIN: "http://127.0.0.1:4178",
			COMMERCE_MODE: "fixture",
			FIXTURE_DATA_DIR: dataDir,
			SITE_FREE_SHIP_THRESHOLD: "500000",
			GA_MEASUREMENT_ID: "G-TEST12345",
			CLARITY_PROJECT_ID: "testclarity1",
			META_PIXEL_ID: "1234567890123456",
		},
		timeout: 120000,
	},
});
