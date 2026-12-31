// Test mua sắm thật trên web mới + CRM thử (tests/e2e-live). Không bao giờ chạy vào web đang bán (elimaz.com.vn …).
// Cần đường nối tới gateway của CRM thử: ssh -f -N -L 127.0.0.1:18080:<ip gateway>:8080 root@13.140.64.56
//   LIVE_WEB=https://web.elimaz.com.vn CRM_GATEWAY=http://127.0.0.1:18080 npx playwright test -c playwright.live.config.ts
import { defineConfig, devices } from "@playwright/test";

const web = process.env.LIVE_WEB ?? "https://web.elimaz.com.vn";
const host = new URL(web).hostname;
if (/^(www\.)?elimaz\.(com\.vn|com|vn)$/u.test(host)) throw new Error(`không chạy test mua sắm vào web đang bán: ${host}`);

export default defineConfig({
	testDir: "tests/e2e-live",
	workers: 1,
	retries: 0,
	timeout: 240_000,
	expect: { timeout: 15_000 },
	reporter: [["list"]],
	use: { baseURL: web, trace: "retain-on-failure", locale: "vi-VN", actionTimeout: 20_000 },
	projects: [
		{ name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1512, height: 900 } } },
		{ name: "iphone", use: { ...devices["iPhone 13"] } },
	],
});
