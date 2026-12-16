import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import chromium from "./playwright.config";
import promo from "./playwright.promo.config";
import webkit from "./playwright.webkit.config";

// Task 218 (M5-35): the website's own e2e suites against a local CRM (COMMERCE_SOURCE=crm), on a copy of the website
// at port 4185 so it never meets the owner's apps (4176 admin, 4180 dev). One config, three suites:
//
//   CRM_SERVICE_KEY=ek_… CRM_E2E_SUITE=chromium|promo|webkit npx playwright test -c playwright.crm.config.ts
//
// The CRM must already run (api on CRM_API_URL, default http://127.0.0.1:4197) with the website fixture seeded by
// `crm seed-web-fixture --file <scripts/export-fixture-for-crm.ts output>`; docs/tasks/task-218.md has the steps.
// Not the CRM's own default 4190: 4190 is on the Fetch standard's "bad ports" list, so Node's fetch (the website server
// and the specs) refuses it with "bad port" before connecting (measured on crm-integration-e2e 04/12/2026).
// E2E_CRM_FIXTURE_FILE: the file the CRM was seeded from; the specs read the product paths of the CRM mode from it
// (tests/e2e/fixture-ids.ts). Unset, this config writes it (same bytes as the seed's file: the export is stable).
// CRM_SERVICE_KEY comes from the environment only: never written in this file, never sent to the browser (the
// website reads it server side; the test workers use it only for API checks such as crm-outage.spec.ts).
// affiliate: the CTV programme end to end (tests/e2e-crm/affiliate-flow.spec.ts) on the chromium suite's browser, with
// the website's CTV flag on (AFFILIATE_ENABLED, a cookie secret made per run). Only this suite turns it on: the others
// test the website as it ships today, CTV off.
const affiliate: PlaywrightTestConfig = {
	...chromium,
	testDir: "./tests/e2e-crm",
	testMatch: "affiliate-*.spec.ts",
};
const suites = { chromium, promo, webkit, affiliate } as const;
const suiteName = (process.env.CRM_E2E_SUITE ?? "chromium").trim();
if (!(suiteName in suites))
	throw new Error(`CRM_E2E_SUITE must be one of ${Object.keys(suites).join(", ")}`);
const suite: PlaywrightTestConfig = suites[suiteName as keyof typeof suites];

const serviceKey = process.env.CRM_SERVICE_KEY?.trim() ?? "";
// Same shape the website checks (src/server/crm/settings.ts): a wrong key would only show as every page failing.
if (!/^ek_[a-z2-7]{12}_[a-z2-7]{52}$/.test(serviceKey))
	throw new Error("CRM_SERVICE_KEY is missing or not an ek_… key (crm service-key create)");
const crmApiUrl = (process.env.CRM_API_URL ?? "http://127.0.0.1:4197").trim().replace(/\/+$/, "");
const port = 4185;
const origin = `http://127.0.0.1:${port}`;
// Kept in the environment so the test workers (which load this file again) see the same values.
process.env.E2E_COMMERCE_SOURCE = "crm";
process.env.CRM_API_URL = crmApiUrl;
const dataDir = (process.env.E2E_CRM_DATA_DIR ??= resolve(
	".test-browser-data",
	`crm-${suiteName}-${randomUUID()}`,
));
if (!process.env.E2E_CRM_FIXTURE_FILE) {
	const file = resolve(".test-browser-data", `crm-fixture-${randomUUID()}.json`);
	mkdirSync(resolve(".test-browser-data"), { recursive: true });
	execFileSync("npx", ["jiti", "scripts/export-fixture-for-crm.ts", "--out", file], {
		stdio: "ignore",
	});
	process.env.E2E_CRM_FIXTURE_FILE = file;
}
if (!existsSync(process.env.E2E_CRM_FIXTURE_FILE))
	throw new Error(`E2E_CRM_FIXTURE_FILE ${process.env.E2E_CRM_FIXTURE_FILE} does not exist`);
// Specs read the website's data folder under the name their own suite uses.
process.env.E2E_DATA_DIR = dataDir;
process.env.E2E_PROMO_DATA_DIR = dataDir;

const server = Array.isArray(suite.webServer) ? suite.webServer[0] : suite.webServer;
if (!server) throw new Error(`suite ${suiteName} has no webServer`);
const { COMMERCE_MODE: _legacyMode, ...suiteEnv } = server.env ?? {};
const nextCommand = process.env.PLAYWRIGHT_PRODUCTION === "1" ? "start" : "dev";
// Kept in the environment so the test workers sign the same cookies (tests/e2e-crm/affiliate-flow.spec.ts).
if (suiteName === "affiliate")
	process.env.E2E_AFFILIATE_SECRET ??= `e2e-${randomUUID()}`;
const affiliateEnv: Record<string, string> =
	suiteName === "affiliate"
		? {
				AFFILIATE_ENABLED: "1",
				AFFILIATE_COOKIE_SECRET: process.env.E2E_AFFILIATE_SECRET ?? "",
			}
		: {};

process.env.E2E_CRM_ORIGIN = origin;

export default defineConfig({
	...suite,
	// Compile the main routes of the fresh `next dev` once before the first test (tests/e2e/crm-warmup.ts).
	globalSetup: "./tests/e2e/crm-warmup.ts",
	// ignoreHTTPSErrors: the CRM's photos and banner pictures come from the HTTPS file host the CI runner makes with
	// its own certificate (crm-integration-e2e.yml, scripts/crm-e2e-files-proxy.mjs); banner pictures load straight in
	// the browser. The website itself is served over http on 127.0.0.1, so nothing else is affected.
	use: { ...suite.use, baseURL: origin, ignoreHTTPSErrors: true },
	// A slow runner (GitHub, WebKit on a phone profile) needs more than the default 5 s for a page change or a client
	// navigation; every failure seen there was a 5000 ms wait running out, not a wrong result.
	expect: { ...suite.expect, timeout: 15_000 },
	webServer: {
		...server,
		command: `npx next ${nextCommand} --hostname 127.0.0.1 --port ${port}`,
		url: origin,
		reuseExistingServer: false,
		env: {
			...suiteEnv,
			APP_ORIGIN: origin,
			FIXTURE_DATA_DIR: dataDir,
			COMMERCE_SOURCE: "crm",
			CRM_API_URL: crmApiUrl,
			CRM_SERVICE_KEY: serviceKey,
			// Flash sale is the second round (owner's decision pending): off, so the suites test what ships first;
			// E2E_FLASH=1 turns it on for tests/e2e/flash-sale.spec.ts (Task 217).
			FLASH_SALE_ENABLED: process.env.E2E_FLASH === "1" ? "1" : "0",
			...affiliateEnv,
		},
	},
});
