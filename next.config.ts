import type { NextConfig } from "next";

// Baseline security headers for every route; HSTS only when served over HTTPS (Caddy in production).
const https = (process.env.APP_ORIGIN ?? "").startsWith("https://");
const securityHeaders = [
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "X-Frame-Options", value: "DENY" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
	...(https ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];
const config: NextConfig = {
	// Self-contained server (only traced dependencies): a small Docker image built on GitHub Actions.
	output: "standalone",
	poweredByHeader: false,
	// Lower peak memory for production builds on the shared VPS.
	experimental: { webpackMemoryOptimizations: true },
	// Dev only: lets the Nhanh OAuth test run through an ngrok https tunnel (open.nhanh.vn rejects localhost).
	allowedDevOrigins: ["*.ngrok-free.app"],
	logging: { incomingRequests: { ignore: [/\/api\/auth\//, /\/tai-khoan\//, /\/api\/admin\//] } },
	// Product photos in live mode come from Nhanh's CDN (images.avatar/others in product/list).
	images: {
		// Product photos load straight from Nhanh's CDN (Cloudflare, close to Vietnamese shoppers) instead of being
		// fetched and re-encoded by our server, which timed out on the shared VPS.
		unoptimized: true,
		minimumCacheTTL: 2592000,
		remotePatterns: [
			{ protocol: "https", hostname: "pos.nvncdn.com" },
			{ protocol: "https", hostname: "**.nvncdn.com" },
		],
	},
	async headers() {
		return [{ source: "/:path*", headers: securityHeaders }];
	},
};
export default config;
