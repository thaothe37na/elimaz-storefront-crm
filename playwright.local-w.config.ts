import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.local-a.config";

// Safari engine pass (WebKit + iPhone/iPad emulation). Not a substitute for real devices.
export default defineConfig({
	...base,
	projects: [
		{
			name: "webkit-iphone",
			use: { ...devices["iPhone 14"] },
			// These two drive the desktop header search button; on phones the approved design puts search in the page/menu.
			grepInvert: /search preview follows the query|search stays usable without overlapping/,
		},
		{ name: "webkit-desktop", use: { ...devices["Desktop Safari"] } },
	],
});
