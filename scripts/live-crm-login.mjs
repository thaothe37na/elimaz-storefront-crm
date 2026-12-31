// Đăng nhập CRM THỬ cho test trọn luồng (tests/e2e-live, scripts/live-affiliate-switch.mjs). Từ 28/12/2026 cổng nhân viên của
// bản thử cần tài khoản: chủ shop tạo "[TEST] E2E web" và tự ghi mật khẩu vào tệp CRM_STAFF_PASS_FILE trên máy chủ thử.
// Không in mật khẩu hay cookie; đăng nhập một lần mỗi tiến trình (CRM chặn khi thử sai nhiều lần, nên sai là dừng hẳn).
import { readFileSync } from "node:fs";

const ORIGIN = "https://crm.elimaz.com.vn";
/** @type {Promise<string> | undefined} */
let session;

/** @param {string} gateway @returns {Promise<string>} giá trị header Cookie; rỗng khi không khai tệp mật khẩu */
export function staffCookie(gateway) {
	session ??= login(gateway);
	return session;
}

/** @param {string} gateway */
async function login(gateway) {
	const file = process.env.CRM_STAFF_PASS_FILE;
	if (!file) return "";
	const res = await fetch(`${gateway}/api/v1/auth/login`, {
		method: "POST",
		headers: { Origin: ORIGIN, "Content-Type": "application/json" },
		body: JSON.stringify({
			username: process.env.CRM_STAFF_USER ?? "test.e2eweb",
			password: readFileSync(file, "utf8"),
		}),
	});
	if (!res.ok) throw new Error(`đăng nhập CRM thử → ${res.status}`);
	return res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");
}
