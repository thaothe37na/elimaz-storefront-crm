#!/usr/bin/env node
/**
 * Bật / tắt chương trình CTV trên CRM THỬ (crm.elimaz.com.vn) quanh lượt e2e trọn luồng (scripts/live-e2e-vps.sh).
 * Không bao giờ dùng cho CRM thật: chỉ đi qua cổng nội bộ của bản thử (CRM_GATEWAY, tài khoản thử của scripts/live-crm-login.mjs).
 *
 *   on  --state <tệp>: lưu cài đặt đang có vào tệp, rồi bật như bước setup của CI (scripts/crm-e2e-affiliate-setup.mjs):
 *       điều khoản phát hành + luật hoa hồng mặc định đã duyệt (chỉ tạo khi CRM chưa có, ghi rõ TEST-E2E), mode pilot,
 *       không chờ sau giao, không chờ đối soát COD, ngưỡng chi 0, một người lập và duyệt kỳ chi, xác nhận thuế.
 *   off --state <tệp>: trả các cài đặt đã lưu (mode off, 14 ngày chờ, …). Điều khoản, luật hoa hồng, xác nhận thuế để lại
 *       (CRM không có lệnh gỡ; chủ shop soạn bản thật sau sẽ thay).
 *
 *   CRM_GATEWAY=http://gateway:8080 node scripts/live-affiliate-switch.mjs on --state /shared/affiliate-settings.json
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { staffCookie } from "./live-crm-login.mjs";

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { state: { type: "string" } } });
const what = positionals[0];
if (!["on", "off"].includes(what ?? "") || !o.state) throw new Error("dùng: live-affiliate-switch.mjs on|off --state <tệp>");
const GW = (process.env.CRM_GATEWAY ?? "").replace(/\/+$/u, "");
if (!GW) throw new Error("CRM_GATEWAY chưa đặt");
const ORIGIN = "https://crm.elimaz.com.vn";

async function staff(method, path, body) {
	const headers = { Origin: ORIGIN, Accept: "application/json", Cookie: await staffCookie(GW) };
	if (method !== "GET") {
		headers["Idempotency-Key"] = randomUUID();
		headers["Content-Type"] = "application/json";
	}
	const res = await fetch(GW + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
	const text = await res.text();
	if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
	return text ? JSON.parse(text) : null;
}

const KEYS = ["mode", "approveWaitDays", "requireCodSettled", "payoutThreshold", "twoPersonPayout"];
const current = await staff("GET", "/api/v1/affiliate-settings");

if (what === "on") {
	if (!existsSync(o.state)) writeFileSync(o.state, JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, current[k]]))));
	const terms = (await staff("GET", "/api/v1/affiliate-terms")).items ?? [];
	if (!terms.some((t) => t.published)) {
		const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
		const t = await staff("POST", "/api/v1/affiliate-terms", {
			version: `${today}.1`,
			title: "Điều khoản cộng tác viên (bản thử TEST-E2E)",
			body: "Điều khoản thử của bản thử: hoa hồng tính trên đơn hợp lệ, ELIMAZ duyệt trước khi trả. Chủ shop thay bằng bản thật.",
		});
		await staff("POST", `/api/v1/affiliate-terms/${t.id}/publish`);
	}
	const rules = (await staff("GET", "/api/v1/affiliate-commission-rules")).items ?? [];
	if (!rules.some((r) => r.scope === "default" && r.status === "approved")) {
		const r = await staff("POST", "/api/v1/affiliate-commission-rules", { name: "Mặc định 10% (bản thử TEST-E2E)", scope: "default", rateBp: 1000 });
		await staff("POST", `/api/v1/affiliate-commission-rules/${r.id}/approve`);
	}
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
		note: "TEST-E2E: xác nhận chính sách thuế cho lượt chạy thử",
	}).catch((e) => console.log("xác nhận thuế:", e.message));
} else {
	if (!existsSync(o.state)) throw new Error(`không có tệp cài đặt đã lưu ${o.state}`);
	const before = JSON.parse(readFileSync(o.state, "utf8"));
	await staff("PUT", "/api/v1/affiliate-settings", { ...current, ...before });
}
const after = await staff("GET", "/api/v1/affiliate-settings");
console.log(`live-affiliate-switch ${what}: ${KEYS.map((k) => `${k}=${after[k]}`).join(" ")}`);
