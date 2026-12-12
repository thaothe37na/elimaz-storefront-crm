import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
// Owner 09/11/2026: a catalogue larger than one page (live has 199 models). FIXTURE_EXTRA_PRODUCTS adds 150 newer
// filler models so the regular fixture models sit past the first 100, where the home looks, the admin pickers and the
// cart suggestions used to lose them.
const dataDir = (process.env.E2E_SCALE_DATA_DIR ??= resolve(
	".test-browser-data",
	"scale-" + randomUUID(),
));
export default defineConfig({
	testDir: "./tests/e2e-scale",
	fullyParallel: false,
	workers: 1,
	use: { baseURL: "http://127.0.0.1:4181", trace: "retain-on-failure" },
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
	webServer: {
		stdout: "pipe",
		command:
			process.env.PLAYWRIGHT_PRODUCTION === "1"
				? "npx next start --hostname 127.0.0.1 --port 4181"
				: "npx next dev --hostname 127.0.0.1 --port 4181",
		url: "http://127.0.0.1:4181",
		reuseExistingServer: false,
		env: {
			APP_ORIGIN: "http://127.0.0.1:4181",
			COMMERCE_MODE: "fixture",
			FIXTURE_DATA_DIR: dataDir,
			FIXTURE_EXTRA_PRODUCTS: "150",
			SITE_FREE_SHIP_THRESHOLD: "500000",
			ADMIN_ACCOUNTS:
				"e2e-admin@elimaz.test:0123456789abcdef0123456789abcdef:69b0d4717b204b86f4a4ec1919ac7aaaa1359ae90d527b7818c017033299db81a1e6e2b1f1182aa87fd081ff2ae33c300f0c17ea9c51a104ab084bcdd897c9ad",
			BIRTHDAY_SCHEDULER: "off",
		},
		timeout: 120000,
	},
});
