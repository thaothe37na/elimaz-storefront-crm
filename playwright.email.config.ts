import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { TEST_SERVICE_KEY } from "./tests/support/fake-crm";

// Customer accounts and the CTV pages as on the real server: https address, Resend key, AUTH_SECRET (no loopback
// shortcut). Nothing leaves the machine: mail goes to MAIL_LOG, the CRM is the fake one on 4698. Needs a build made for
// this address:
//   APP_ORIGIN=https://web.localhost:4644 COMMERCE_SOURCE=crm npm run build
//   npx playwright test -c playwright.email.config.ts
const data = resolve(".test-browser-data", `email-${randomUUID()}`);
process.env.MAIL_LOG ??= resolve(".test-browser-data", `mail-${randomUUID()}.jsonl`);
export default defineConfig({
	testDir: "./tests/e2e-email",
	workers: 1,
	use: {
		baseURL: "https://web.localhost:4644",
		ignoreHTTPSErrors: true,
		trace: "retain-on-failure",
	},
	projects: [
		{ name: "phone", use: { ...devices["Pixel 7"] } },
		{ name: "laptop", use: { ...devices["Desktop Chrome"] } },
	],
	webServer: [
		{
			command: "npx next start --hostname 127.0.0.1 --port 4643",
			url: "http://127.0.0.1:4643/api/health?live",
			timeout: 60_000,
			env: {
				APP_ORIGIN: "https://web.localhost:4644",
				FIXTURE_DATA_DIR: data,
				AUTH_DATA_DIR: data,
				NODE_OPTIONS: `--require "${resolve("tests/e2e-email/resend-gia.cjs")}"`,
				MAIL_LOG: process.env.MAIL_LOG,
				MAIL_PROVIDER: "resend",
				MAIL_API_KEY: "re_TestOnly_0123456789abcdef",
				MAIL_FROM: "ELIMAZ <no-reply@mail.elimaz.com.vn>",
				AUTH_SECRET: "thu".repeat(14),
				BIRTHDAY_SCHEDULER: "off",
				AFFILIATE_ENABLED: "1",
				AFFILIATE_COOKIE_SECRET: "thu".repeat(10),
				COMMERCE_SOURCE: "crm",
				CRM_API_URL: "http://127.0.0.1:4698",
				CRM_SERVICE_KEY: TEST_SERVICE_KEY,
				SITE_FREE_SHIP_THRESHOLD: "500000",
			},
		},
		{
			command: "node tests/e2e-email/https-gia.mjs 4644 4643",
			port: 4644,
		},
	],
});
