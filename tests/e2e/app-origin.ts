import { test } from "@playwright/test";

// The dev server's own origin, read from the running Playwright project, so the suite works on whatever port the
// config uses (POSTs are refused unless they send the app's Origin). Call it inside a test.
export const appOrigin = () =>
	new URL(String(test.info().project.use.baseURL)).origin;
