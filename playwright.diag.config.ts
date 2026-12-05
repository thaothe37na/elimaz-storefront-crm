import { defineConfig } from "@playwright/test";
import webkit from "./playwright.webkit.config";

// Task 218 diagnostic only (.github/workflows/webkit-page-change-diag.yml): the webkit suite's server and projects,
// pointed at tests/e2e-diag (never part of the e2e suites).
export default defineConfig({ ...webkit, testDir: "./tests/e2e-diag" });
