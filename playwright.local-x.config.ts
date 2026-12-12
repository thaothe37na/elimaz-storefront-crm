import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.local-a.config";

// Cross-browser pass for the 05/11 release (owner's goal): desktop Firefox and an Android phone (Chrome, Pixel 7),
// on the isolated port of local-a. Same suite and data as the Chromium and WebKit passes.
export default defineConfig({
	...base,
	projects: [
		{ name: "firefox-desktop", use: { ...devices["Desktop Firefox"] } },
		{
			name: "android-chrome",
			use: { ...devices["Pixel 7"] },
			// As on the iPhone pass: these two drive the desktop header search button.
			grepInvert: /search preview follows the query|search stays usable without overlapping/,
		},
	],
});
