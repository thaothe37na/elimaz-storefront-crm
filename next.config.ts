import type { NextConfig } from "next";
import { deviceSizes, imageSizes } from "./src/server/media/photo-sizes";
import { BASELINE_CSP } from "./src/server/security/csp";
import { crmFilesOrigin } from "./src/server/crm/files-origin";

// Baseline security headers for every route; HSTS only when served over HTTPS (Caddy in production).
const https = (process.env.APP_ORIGIN ?? "").startsWith("https://");
const securityHeaders = [
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "X-Frame-Options", value: "DENY" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
	// Always enforced, even with CSP_MODE=report; the full nonce policy comes from src/proxy.ts on pages.
	{ key: "Content-Security-Policy", value: BASELINE_CSP },
	...(https ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];
// COMMERCE_SOURCE=crm (Task 464): photos and banner pictures come from the CRM's file server (set at build time).
const crmFiles = crmFilesOrigin();
const config: NextConfig = {
	// Self-contained server (only traced dependencies): a small Docker image built on GitHub Actions.
	output: "standalone",
	poweredByHeader: false,
	// Lower peak memory for production builds on the shared VPS.
	experimental: {
		webpackMemoryOptimizations: true,
		// Client cache: pages prefetched on intent (or visited) are reused instead of refetched, so back/forward and
		// repeat visits are instant. Stock shown may be up to this old; checkout always re-checks on the server.
		staleTimes: { dynamic: 30, static: 120 },
	},
	// Dev only: lets an OAuth test run through an ngrok https tunnel (providers reject localhost callbacks).
	allowedDevOrigins: ["*.ngrok-free.app"],
	logging: { incomingRequests: { ignore: [/\/thanh-toan\//, /\/api\/auth\//, /\/tai-khoan\//, /\/api\/admin\//] } },
	// Photos from before the CRM stay on the old POS CDN (nvncdn.com); the CRM's own file host is added below.
	images: {
		// PNG originals reach 2.4 MB: serve resized WebP. Each size is encoded once and kept 30 days on the data
		// volume (.next/cache → /data/next-cache), so a redeploy does not re-encode the catalog.
		formats: ["image/webp"],
		deviceSizes,
		imageSizes,
		minimumCacheTTL: 2592000,
		// E2E only (crm-integration-e2e: the CRM's file host is on the runner itself): next/image refuses upstreams on a
		// local address unless told. Only for a site that itself runs on this machine (APP_ORIGIN on 127.0.0.1 or
		// localhost), so the live site (APP_ORIGIN https://elimaz.com.vn) never gets it, whatever its environment says.
		...(process.env.E2E_IMAGES_ALLOW_LOCAL_IP === "1" &&
		/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(process.env.APP_ORIGIN ?? "")
			? { dangerouslyAllowLocalIP: true }
			: {}),
		remotePatterns: [
			{ protocol: "https", hostname: "pos.nvncdn.com" },
			{ protocol: "https", hostname: "**.nvncdn.com" },
			...(crmFiles
				? [
						{
							protocol: "https" as const,
							hostname: crmFiles.hostname,
							...(crmFiles.port ? { port: crmFiles.port } : {}),
							pathname: "/**",
						},
					]
				: []),
		],
	},
	// "Bộ sưu tập" and the label shelves were removed (owner 28/10): old links land on the product list, not a 404.
	async redirects() {
		return [
			{ source: "/bo-suu-tap", destination: "/san-pham", permanent: true },
			{ source: "/bo-suu-tap/:slug", destination: "/san-pham", permanent: true },
			// Label shelves were removed too (owner 28/10).
			{ source: "/goi-y/:slug", destination: "/san-pham", permanent: true },
		];
	},
	async rewrites() {
		return [{ source: "/.well-known/security.txt", destination: "/api/security-txt" }];
	},
	async headers() {
		return [
			{ source: "/:path*", headers: securityHeaders },
			// A payment link's address is a secret: it is not passed on, not even to our own files (access logs).
			{
				source: "/thanh-toan/:token",
				headers: [
					{ key: "Referrer-Policy", value: "no-referrer" },
					{ key: "X-Robots-Tag", value: "noindex, nofollow" },
					{ key: "Cache-Control", value: "private, no-store" },
				],
			},
		];
	},
};
export default config;
