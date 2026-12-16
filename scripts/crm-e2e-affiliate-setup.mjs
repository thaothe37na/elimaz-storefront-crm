#!/usr/bin/env node
/**
 * Test data of the CRM suite "affiliate" (crm-integration-e2e.yml): switches the CTV programme on in the test CRM, as
 * staff do in the console. Never run against a real CRM: the programme is off by default and stays off in every other
 * suite. Steps (the CRM's own preconditions for leaving "off", internal/modules/affiliate/settings.go checkMode):
 *   1. terms version of today, published;
 *   2. the default commission rule (10 %), approved;
 *   3. settings: mode pilot (the website's `enabled`), no wait after delivery (approveWaitDays 0), no COD settlement
 *      wait, payout threshold 0, one person may prepare and approve a payout run (one staff in the test CRM);
 *   4. tax policy confirmed (approving a real payout run needs it).
 *
 *   node scripts/crm-e2e-affiliate-setup.mjs --api http://127.0.0.1:4197 --token-url http://127.0.0.1:4195/token \
 *     --email e2e-owner@elimaz.test --origin http://localhost:4192
 *
 * The staff token comes from the CRM's dev Access token server (tools/devaccess); it is never printed.
 */
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

const { values: o } = parseArgs({
	options: {
		api: { type: "string" },
		"token-url": { type: "string" },
		email: { type: "string" },
		origin: { type: "string" },
	},
});
for (const k of ["api", "token-url", "email", "origin"])
	if (!o[k]) throw new Error(`--${k} is required`);

const tokenRes = await fetch(
	`${o["token-url"]}?email=${encodeURIComponent(o.email)}`,
);
if (!tokenRes.ok) throw new Error(`token server answered ${tokenRes.status}`);
const token = (await tokenRes.text()).trim();

async function staff(method, path, body) {
	const headers = {
		"Cf-Access-Jwt-Assertion": token,
		Accept: "application/json",
	};
	if (method !== "GET") {
		headers.Origin = o.origin;
		headers["Idempotency-Key"] = randomUUID().replaceAll("-", "");
		headers["Content-Type"] = "application/json";
	}
	const res = await fetch(o.api.replace(/\/+$/, "") + path, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await res.text();
	if (!res.ok)
		throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
	return text ? JSON.parse(text) : null;
}

const today = new Date().toLocaleDateString("sv-SE", {
	timeZone: "Asia/Ho_Chi_Minh",
});
const terms = await staff("POST", "/api/v1/affiliate-terms", {
	version: `${today}.1`,
	title: "Điều khoản cộng tác viên (thử)",
	body: "Điều khoản thử nghiệm của bộ e2e: hoa hồng tính trên đơn hợp lệ, ELIMAZ duyệt trước khi trả.",
});
await staff("POST", `/api/v1/affiliate-terms/${terms.id}/publish`);

const rule = await staff("POST", "/api/v1/affiliate-commission-rules", {
	name: "Mặc định (thử)",
	scope: "default",
	rateBp: 1000,
});
await staff("POST", `/api/v1/affiliate-commission-rules/${rule.id}/approve`);

const current = await staff("GET", "/api/v1/affiliate-settings");
const saved = await staff("PUT", "/api/v1/affiliate-settings", {
	...current,
	mode: "pilot",
	approveWaitDays: 0,
	requireCodSettled: false,
	payoutThreshold: 0,
	twoPersonPayout: false,
});
await staff("POST", "/api/v1/affiliate-settings/tax-confirmation", {
	version: saved.version,
	note: "Kế toán xác nhận chính sách thuế (dữ liệu thử e2e)",
});
const after = await staff("GET", "/api/v1/affiliate-settings");
console.log(
	`crm-e2e-affiliate-setup: mode=${after.mode} approveWaitDays=${after.approveWaitDays} terms=${terms.version}`,
);
