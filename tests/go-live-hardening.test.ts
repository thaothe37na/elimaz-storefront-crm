import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as clientError } from "../src/app/api/client-error/route";
import { GET as securityTxt } from "../src/app/api/security-txt/route";
import { proxy } from "../src/proxy";
import {
	cleanPath,
	createErrorReporter,
	errorKind,
	maskPersonal,
} from "../src/server/notify/errors";
import { BASELINE_CSP, buildCsp, cspMode } from "../src/server/security/csp";
import {
	createCspReporter,
	fileSeenStore,
	parseCspReports,
} from "../src/server/security/csp-report";
import { fromOwnSite, readSmallText } from "../src/server/security/small-body";

afterEach(() => vi.unstubAllEnvs());

describe("code error alerts", () => {
	it("masks phones, order ids and e-mails, and drops query strings", () => {
		expect(maskPersonal("khách 0912345678 đơn 1234567 a.b+c@gmail.com")).toBe(
			"khách … đơn … …@…",
		);
		expect(cleanPath("/don-hang/abc?phone=0912345678#x")).toBe("/don-hang/abc");
	});

	it("sends one message per kind per 10 minutes and says how many were held back", () => {
		let t = 0;
		const sent: string[] = [];
		const report = createErrorReporter(
			async (m) => sent.push(m),
			() => t,
		);
		const e = {
			source: "server" as const,
			kind: "CRM_UNAVAILABLE",
			path: "GET /san-pham/a",
			route: "render /san-pham/[slug]",
		};
		expect(report(e)).toBe(true);
		// Another product page, same route pattern: grouped, not a new message.
		expect(report({ ...e, path: "GET /san-pham/b" })).toBe(false);
		t += 10 * 60_000;
		expect(report(e)).toBe(true);
		expect(sent).toHaveLength(2);
		expect(sent[1]).toContain("1 lỗi lặp lại");
		expect(sent[0]).toContain("CRM_UNAVAILABLE");
	});

	it("caps the chat at 20 messages an hour across kinds", () => {
		let t = 0;
		const sent: string[] = [];
		const report = createErrorReporter(
			async (m) => sent.push(m),
			() => t,
		);
		for (let i = 0; i < 30; i++)
			report({ source: "server", kind: `K${i}`, path: "/x" });
		expect(sent).toHaveLength(20);
		t += 60 * 60_000;
		report({ source: "server", kind: "after", path: "/x" });
		expect(sent).toHaveLength(21);
		expect(sent[20]).toContain("10 lỗi lặp lại");
	});

	it("names errors by their code first", () => {
		expect(
			errorKind(Object.assign(new Error("x"), { code: "RATE_LIMITED" })),
		).toBe("RATE_LIMITED");
		expect(errorKind(new TypeError("x"))).toBe("TypeError");
		expect(errorKind("boom")).toBe("Error");
	});

	it("accepts browser reports only from the shop's own pages", async () => {
		vi.stubEnv("APP_ORIGIN", "https://elimaz.com.vn");
		const body = JSON.stringify({ kind: "TypeError", message: "x", path: "/" });
		const own = new Request("https://elimaz.com.vn/api/client-error", {
			method: "POST",
			body,
			headers: {
				origin: "https://elimaz.com.vn",
				"content-type": "application/json",
			},
		});
		expect((await clientError(own)).status).toBe(204);
		expect(
			fromOwnSite(
				new Request("https://elimaz.com.vn/x", {
					method: "POST",
					headers: { origin: "https://evil.example" },
				}),
			),
		).toBe(false);
		expect(
			fromOwnSite(new Request("https://elimaz.com.vn/x", { method: "POST" })),
		).toBe(false);
	});

	it("never buffers more than the limit", async () => {
		const big = new Request("https://x/", {
			method: "POST",
			body: "a".repeat(9000),
		});
		expect(await readSmallText(big, 8192)).toBeNull();
		const small = new Request("https://x/", { method: "POST", body: "ok" });
		expect(await readSmallText(small, 8192)).toBe("ok");
	});
});

describe("content security policy", () => {
	it("lets scripts run only with the nonce, never inline or eval in production", () => {
		const p = buildCsp("abc123");
		const script = p.split("; ").find((d) => d.startsWith("script-src")) ?? "";
		expect(script).toContain("'nonce-abc123'");
		expect(script).toContain("'strict-dynamic'");
		expect(script).not.toContain("unsafe-inline");
		expect(script).not.toContain("unsafe-eval");
		for (const d of [
			"object-src 'none'",
			"base-uri 'none'",
			"frame-ancestors 'none'",
			"form-action 'self' https://www.facebook.com",
		])
			expect(p).toContain(d);
		// The Meta Pixel's large-event fallback: a hidden iframe plus a POST form to www.facebook.com/tr.
		const frame = p.split("; ").find((d) => d.startsWith("frame-src")) ?? "";
		expect(frame).toContain("https://www.facebook.com");
		expect(p).toContain("upgrade-insecure-requests");
		expect(p).toContain("https://challenges.cloudflare.com");
		expect(buildCsp("n", { dev: true })).toContain("'unsafe-eval'");
	});

	it("reports by default, enforces or turns off only when asked", () => {
		expect(cspMode({})).toBe("report");
		expect(cspMode({ CSP_MODE: "enforce" })).toBe("enforce");
		expect(cspMode({ CSP_MODE: "OFF" })).toBe("off");
		expect(cspMode({ CSP_MODE: "nonsense" })).toBe("report");
		expect(BASELINE_CSP).toContain("frame-ancestors 'none'");
		expect(BASELINE_CSP).toContain(
			"form-action 'self' https://www.facebook.com",
		);
	});

	it("gives every page request a fresh nonce in the header Next reads and the one the browser gets", () => {
		vi.stubEnv("CSP_MODE", "enforce");
		const a = proxy(new NextRequest("https://elimaz.com.vn/"));
		const b = proxy(new NextRequest("https://elimaz.com.vn/"));
		const pa = a.headers.get("content-security-policy") ?? "";
		expect(pa).toMatch(/'nonce-[A-Za-z0-9+/=]{20,}'/);
		expect(pa).not.toBe(b.headers.get("content-security-policy"));
		expect(a.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
		expect(a.headers.get("reporting-endpoints")).toContain("/api/csp-report");
		vi.stubEnv("CSP_MODE", "report");
		const r = proxy(new NextRequest("https://elimaz.com.vn/"));
		expect(r.headers.get("content-security-policy")).toBeNull();
		expect(r.headers.get("content-security-policy-report-only")).toContain(
			"'strict-dynamic'",
		);
		vi.stubEnv("CSP_MODE", "off");
		const o = proxy(new NextRequest("https://elimaz.com.vn/"));
		expect(o.headers.get("content-security-policy-report-only")).toBeNull();
	});

	it("reads both report formats and keeps only origins and paths", () => {
		const legacy = JSON.stringify({
			"csp-report": {
				"document-uri": "https://elimaz.com.vn/gio-hang?phone=0912345678",
				"violated-directive": "script-src-elem",
				"blocked-uri": "https://evil.example/x.js?token=1",
			},
		});
		expect(parseCspReports(legacy)).toEqual([
			{
				directive: "script-src-elem",
				blocked: "https://evil.example",
				page: "/gio-hang",
			},
		]);
		const api = JSON.stringify([
			{
				type: "csp-violation",
				body: {
					documentURL: "https://elimaz.com.vn/",
					effectiveDirective: "connect-src",
					blockedURL: "https://new.analytics.example/collect",
				},
			},
			{ type: "deprecation", body: {} },
		]);
		expect(parseCspReports(api)).toEqual([
			{
				directive: "connect-src",
				blocked: "https://new.analytics.example",
				page: "/",
			},
		]);
		expect(parseCspReports("not json")).toEqual([]);
	});

	it("tells the staff chat once a day per directive and host, at most 10 an hour", () => {
		let t = 0;
		const sent: string[] = [];
		const report = createCspReporter(
			async (m) => sent.push(m),
			() => t,
		);
		const v = {
			directive: "img-src",
			blocked: "https://new.clarity.ms",
			page: "/",
		};
		expect(report({ ...v, directive: "script-src", blocked: "eval" })).toBe(
			false,
		);
		expect(report(v)).toBe(true);
		expect(report(v)).toBe(false);
		for (let i = 0; i < 20; i++)
			report({ ...v, blocked: `https://h${i}.google.com` });
		expect(sent).toHaveLength(10);
		t += 25 * 3600_000;
		expect(report(v)).toBe(true);
	});

	// Owner 09/11/2026 ("sao nhiều log này thế?"): what extensions and in-app browsers inject stays out of the chat.
	it("ignores injected code: unknown hosts, null frames, wasm-eval, inline attributes, extension schemes", () => {
		const sent: string[] = [];
		const report = createCspReporter(async (m) => sent.push(m));
		const page = "/san-pham/ea27-007-so-mi-dai-tay-soi-tre-nu-2920";
		for (const [directive, blocked] of [
			[
				"connect-src",
				"https://c0-6fa785b9720f4f63a070b585fe6b7723.ecs.us-east-2.on.aws",
			],
			["connect-src", "https://snofje0za8n8.cloud.run"],
			["frame-src", "null"],
			["script-src", "wasm-eval"],
			["script-src-attr", "inline"],
			["script-src-elem", "chrome-extension://abc"],
		])
			expect(report({ directive, blocked, page }), blocked).toBe(false);
		expect(sent).toEqual([]);
		// The shop's own code and its tools are still reported.
		expect(
			report({ directive: "script-src-elem", blocked: "inline", page }),
		).toBe(true);
		expect(
			report({
				directive: "script-src-elem",
				blocked: "https://elimaz.com.vn",
				page,
			}),
		).toBe(true);
		expect(
			report({
				directive: "connect-src",
				blocked: "https://new.facebook.com",
				page,
			}),
		).toBe(true);
		expect(sent).toHaveLength(3);
	});

	it("remembers what it told across a restart (a deploy), so the chat is not sent everything again", () => {
		let kept: Record<string, number> = {};
		const store = {
			load: () => kept,
			save: (s: Record<string, number>) => (kept = s),
		};
		const sent: string[] = [];
		const v = {
			directive: "img-src",
			blocked: "https://x.clarity.ms",
			page: "/",
		};
		expect(
			createCspReporter(
				async (m) => sent.push(m),
				() => 1000,
				store,
			)(v),
		).toBe(true);
		// A new process (after a deploy) reads the same list.
		expect(
			createCspReporter(
				async (m) => sent.push(m),
				() => 2000,
				store,
			)(v),
		).toBe(false);
		expect(sent).toHaveLength(1);
		const file = join(mkdtempSync(join(tmpdir(), "csp-")), "csp-seen.json");
		const a = createCspReporter(
			async () => 0,
			() => 5000,
			fileSeenStore(file),
		);
		const b = createCspReporter(
			async () => 0,
			() => 6000,
			fileSeenStore(file),
		);
		expect(a(v)).toBe(true);
		expect(b(v)).toBe(false);
	});
});

describe("security.txt", () => {
	it("lists the security contact with a future expiry, or is absent without one", async () => {
		vi.stubEnv("SITE_SECURITY_EMAIL", "baomat@elimaz.com.vn");
		vi.stubEnv("SITE_URL", "https://elimaz.com.vn");
		const text = await securityTxt().text();
		expect(text).toContain("Contact: mailto:baomat@elimaz.com.vn");
		expect(text).toContain(
			"Canonical: https://elimaz.com.vn/.well-known/security.txt",
		);
		const expires = Date.parse(text.match(/Expires: (\S+)/)?.[1] ?? "");
		expect(expires).toBeGreaterThan(Date.now() + 300 * 86400_000);
		vi.stubEnv("SITE_SECURITY_EMAIL", "");
		vi.stubEnv("SITE_EMAIL", "");
		expect(securityTxt().status).toBe(404);
	});
});
