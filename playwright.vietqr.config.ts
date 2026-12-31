import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { TEST_SERVICE_KEY } from "./tests/support/fake-crm";

// Bank transfer by QR, end to end against the fake CRM (port 4652; the website on 4651): placing the order, the QR
// screen until the money is there or the time is over, the order page, and staff's payment links.
//   npx playwright test -c playwright.vietqr.config.ts
// Against a build (PLAYWRIGHT_PRODUCTION=1), made with COMMERCE_SOURCE=crm CRM_FILES_ORIGIN=https://files.crm.test.
// Another port: a second run beside this one (its fake CRM takes the port after it).
const port = Number((process.env.E2E_VIETQR_PORT ??= "4651"));
const production = process.env.PLAYWRIGHT_PRODUCTION === "1";
process.env.E2E_VIETQR_DATA_DIR ??= resolve(
	".test-browser-data",
	`vietqr-${randomUUID()}`,
);
export default defineConfig({
	testDir: "./tests/e2e-vietqr",
	fullyParallel: false,
	workers: 1,
	// The first page of the run also waits for the website's first copy of the CRM.
	timeout: 90_000,
	use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
	projects: [
		{ name: "laptop", use: { ...devices["Desktop Chrome"] } },
		{ name: "phone", use: { ...devices["Pixel 7"] } },
		{ name: "iphone", use: { ...devices["iPhone 14"] } },
	],
	webServer: {
		stdout: "pipe",
		command: `npx next ${production ? "start" : "dev"} --hostname 127.0.0.1 --port ${port}`,
		url: `http://127.0.0.1:${port}/api/health?live`,
		reuseExistingServer: false,
		timeout: 120_000,
		env: {
			APP_ORIGIN: `http://127.0.0.1:${port}`,
			FIXTURE_DATA_DIR: process.env.E2E_VIETQR_DATA_DIR,
			AUTH_DATA_DIR: process.env.E2E_VIETQR_DATA_DIR,
			BIRTHDAY_SCHEDULER: "off",
			COMMERCE_SOURCE: "crm",
			// The sample photos' host (nothing answers there: the photos stay empty).
			CRM_FILES_ORIGIN: "https://files.crm.test",
			CRM_API_URL: `http://127.0.0.1:${port + 1}`,
			CRM_SERVICE_KEY: TEST_SERVICE_KEY,
		},
	},
});
