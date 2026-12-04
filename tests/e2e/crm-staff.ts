// Staff actions in the CRM console API, for e2e that set up data which the CRM owns once COMMERCE_SOURCE=crm (the
// website admin answers 410 moved_to_crm for it, src/server/admin/http.ts). Only in the CRM suite
// (playwright.crm.config.ts): the staff token comes from the CRM's dev Access token server (tools/devaccess of the CRM,
// never in production; CRM_DEVACCESS_TOKEN_URL), as the staff E2E_CRM_STAFF_EMAIL; writes carry the console origin
// (CRM_CONSOLE_ORIGIN) and an Idempotency-Key, as the console sends them. The token is never printed.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "@playwright/test";
import { onCrm } from "./fixture-ids";

let token: string | undefined;
async function staffToken() {
	if (token) return token;
	const url = process.env.CRM_DEVACCESS_TOKEN_URL?.trim();
	const email = process.env.E2E_CRM_STAFF_EMAIL?.trim();
	if (!url || !email)
		throw new Error(
			"CRM_DEVACCESS_TOKEN_URL and E2E_CRM_STAFF_EMAIL are needed to act as CRM staff",
		);
	const res = await fetch(`${url}?email=${encodeURIComponent(email)}`);
	if (!res.ok) throw new Error(`CRM token server answered ${res.status}`);
	token = (await res.text()).trim();
	return token;
}

/** One console API call as staff; throws with the CRM's answer when it is not 2xx. */
export async function crmStaff<T = unknown>(
	method: "GET" | "POST" | "PUT",
	path: string,
	body?: unknown,
): Promise<T> {
	const api = (process.env.CRM_API_URL ?? "").replace(/\/+$/, "");
	const headers: Record<string, string> = {
		"Cf-Access-Jwt-Assertion": await staffToken(),
		Accept: "application/json",
	};
	if (method !== "GET") {
		headers.Origin = process.env.CRM_CONSOLE_ORIGIN ?? "http://localhost:4192";
		headers["Idempotency-Key"] = randomUUID().replaceAll("-", "");
		// The CRM's CSRF guard wants a JSON content type on every write, with or without a body.
		headers["Content-Type"] = "application/json";
	}
	const res = await fetch(api + path, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await res.text();
	if (!res.ok)
		throw new Error(
			`CRM ${method} ${path} → ${res.status} ${text.slice(0, 300)}`,
		);
	return (text ? JSON.parse(text) : null) as T;
}

/**
 * On the CRM, orders really take stock (the fixture source never runs out): "Chân váy chữ A xòe" Xanh than XL has 3, and
 * a few orders later every spec that buys it would meet "Tạm hết hàng". Before each test of a spec that calls this, the
 * CRM's stock and coupon uses are set back to the fixture by running `crm seed-web-fixture` again (CRM_RESEED_CMD,
 * written by the workflow; the seed sets stock absolutely and keeps old holds). Nothing happens on the fixture source.
 */
export function restoreFixtureStockOnCrm() {
	test.beforeEach(() => {
		if (!onCrm) return;
		const cmd = process.env.CRM_RESEED_CMD?.trim();
		if (!cmd)
			throw new Error(
				"CRM_RESEED_CMD is not set: the CRM suite needs it to put the fixture stock back",
			);
		execFileSync(cmd, { stdio: "ignore", timeout: 60_000 });
	});
}

type GiftSettings = {
	enabled: boolean;
	amount: number;
	daysBefore: number;
	validDays: number;
	minLeadDays: number;
	minOrder: number;
};
/**
 * Sets the birthday gift in the CRM as staff (the website admin answers 410 on the CRM source). The website reads the
 * CRM's settings at most once a minute (src/server/crm/birthday-settings.ts BIRTHDAY_SETTINGS_TTL_MS), as a shop sees
 * a change made in the console: when the settings change, the test waits that minute out (and gets the time for it).
 */
export async function setCrmBirthdayGift(gift: GiftSettings) {
	const current = await crmStaff<GiftSettings & { version: number }>(
		"GET",
		"/api/v1/birthday-settings",
	);
	const same = (Object.keys(gift) as (keyof GiftSettings)[]).every(
		(k) => current[k] === gift[k],
	);
	if (same) return;
	await crmStaff("PUT", "/api/v1/birthday-settings", {
		...gift,
		version: current.version,
	});
	test.setTimeout(test.info().timeout + 75_000);
	await new Promise((r) => setTimeout(r, 62_000));
}
