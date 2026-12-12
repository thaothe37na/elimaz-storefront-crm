import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
// Promotions switched ON (spec 22) against fixture programmes; separate port and data so the default suite stays flag-off.
// Kept in the environment so the test workers (which load this file again) reach the same folder.
const dataDir = (process.env.E2E_PROMO_DATA_DIR ??= resolve(
	".test-browser-data",
	"promo-" + randomUUID(),
));
export default defineConfig({
	testDir: "./tests/e2e-promo",
	fullyParallel: false,
	workers: 1,
	use: { baseURL: "http://127.0.0.1:4177", trace: "retain-on-failure" },
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		stdout: "pipe",
		command:
			process.env.PLAYWRIGHT_PRODUCTION === "1"
				? "npx next start --hostname 127.0.0.1 --port 4177"
				: "npx next dev --hostname 127.0.0.1 --port 4177",
		url: "http://127.0.0.1:4177",
		reuseExistingServer: false,
		env: {
			APP_ORIGIN: "http://127.0.0.1:4177",
			COMMERCE_MODE: "fixture",
			FIXTURE_DATA_DIR: dataDir,
			SITE_FREE_SHIP_THRESHOLD: "500000",
			PROMO_VOUCHER_ENABLED: "1",
			PROMO_FLASH_ENABLED: "1",
			// Admin discount campaigns (their own links, campaign-link.spec); each spec removes the ones it makes.
			PROMO_CAMPAIGNS_ENABLED: "1",
			LOYALTY_ENABLED: "1",
			LOYALTY_POINT_VALUE: "1000",
			// The birthday flow test signs in as staff and runs the gift itself.
			ADMIN_ACCOUNTS:
				"e2e-admin@elimaz.test:0123456789abcdef0123456789abcdef:69b0d4717b204b86f4a4ec1919ac7aaaa1359ae90d527b7818c017033299db81a1e6e2b1f1182aa87fd081ff2ae33c300f0c17ea9c51a104ab084bcdd897c9ad",
			BIRTHDAY_SCHEDULER: "off",
		},
		timeout: 120000,
	},
});
