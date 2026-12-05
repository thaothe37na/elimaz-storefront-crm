// Staff actions in the CRM console API, for e2e that set up data which the CRM owns once COMMERCE_SOURCE=crm (the
// website admin answers 410 moved_to_crm for it, src/server/admin/http.ts). Only in the CRM suite
// (playwright.crm.config.ts): the staff token comes from the CRM's dev Access token server (tools/devaccess of the CRM,
// never in production; CRM_DEVACCESS_TOKEN_URL), as the staff E2E_CRM_STAFF_EMAIL; writes carry the console origin
// (CRM_CONSOLE_ORIGIN) and an Idempotency-Key, as the console sends them. The token is never printed.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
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
	method: "GET" | "POST" | "PUT" | "PATCH",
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

/** How long the website keeps its copy of the CRM's banners, looks and campaigns (src/server/crm/content.ts
 * CONTENT_EVERY_MS, campaigns.ts CAMPAIGNS_EVERY_MS; a look's own page LOOK_PAGE_TTL_MS is shorter). */
const CONTENT_COPY_MS = 60_000;
/** After a change in the CRM, wait until the website's copy has certainly been refreshed (as a shop sees a change
 * made in the console), and give the test that time. */
export async function waitForCrmContentCopy() {
	test.setTimeout(test.info().timeout + CONTENT_COPY_MS + 15_000);
	await new Promise((r) => setTimeout(r, CONTENT_COPY_MS + 2_000));
}

/** A model as the website admin lists it for looks, built from the fixture file and the CRM's photos of the model:
 * a photo's `url` is its CRM file id (what a CRM look stores as photoFileId). */
export type LookAdminProduct = {
	id: string;
	name: string;
	categoryId: string;
	inStock: boolean;
	colors: { name: string; photos: { url: string; src: string }[] }[];
};
type FixtureProduct = {
	id: string;
	name: string;
	categoryIds: string[];
	variants: { stock: number }[];
	images: { color: string }[];
};
/** The website admin's look as the e2e write it (src/server/looks/rules.ts). */
type AdminLook = {
	id: string;
	enabled: boolean;
	name: string;
	title?: string;
	headline?: string;
	story?: string;
	items: { productId: string; color?: string; x: number; y: number }[];
	photo: string;
	categoryIds?: string[];
	modelHeight?: number;
	modelSize?: string;
	startsAt?: string;
	endsAt?: string;
};
/** The same look as the CRM keeps it (contract Look). A look already in the CRM's shape passes as it is. */
const crmLook = (l: AdminLook | Record<string, unknown>) =>
	"onHome" in l
		? l
		: {
				id: (l as AdminLook).id,
				onHome: (l as AdminLook).enabled,
				name: (l as AdminLook).name,
				...((l as AdminLook).title ? { title: (l as AdminLook).title } : {}),
				...((l as AdminLook).headline
					? { headline: (l as AdminLook).headline }
					: {}),
				...((l as AdminLook).story ? { story: (l as AdminLook).story } : {}),
				photoFileId: (l as AdminLook).photo,
				categoryIds: (l as AdminLook).categoryIds ?? [],
				...((l as AdminLook).modelHeight
					? { modelHeightCm: (l as AdminLook).modelHeight }
					: {}),
				...((l as AdminLook).modelSize
					? { modelSize: (l as AdminLook).modelSize }
					: {}),
				...((l as AdminLook).startsAt
					? { startsAt: (l as AdminLook).startsAt }
					: {}),
				...((l as AdminLook).endsAt ? { endsAt: (l as AdminLook).endsAt } : {}),
				items: (l as AdminLook).items.map((i) => ({
					productId: i.productId,
					...(i.color ? { color: i.color } : {}),
					x: i.x,
					y: i.y,
				})),
			};

/**
 * The looks list in the CRM console, for the specs that set looks up as staff (website admin: 410 moved_to_crm on the
 * CRM source). `data` has the shape the website admin gave those specs; `save` replaces the list when the revision
 * still matches and, once saved, waits for the website's copy (waitForCrmContentCopy).
 */
export async function crmLooksAdmin() {
	const list = await crmStaff<{ revision: number; looks: unknown[] }>(
		"GET",
		"/api/v1/content/looks",
	);
	const file = process.env.E2E_CRM_FIXTURE_FILE ?? "";
	const fixture = JSON.parse(readFileSync(file, "utf8")) as {
		products: FixtureProduct[];
	};
	const products: LookAdminProduct[] = [];
	for (const p of fixture.products) {
		if (!p.variants.length || !p.images.length) continue;
		const crm = await crmStaff<{
			images: { fileId: string; color?: string; status: string }[];
		}>("GET", `/api/v1/catalog/products/${p.id}`);
		const colors = new Map<string, { url: string; src: string }[]>();
		for (const img of crm.images)
			if (img.status === "ready" && img.color) {
				const photos = colors.get(img.color) ?? [];
				photos.push({ url: img.fileId, src: img.fileId });
				colors.set(img.color, photos);
			}
		products.push({
			id: p.id,
			name: p.name,
			categoryId: p.categoryIds[0] ?? "",
			inStock: p.variants.some((v) => v.stock > 0),
			colors: [...colors].map(([name, photos]) => ({ name, photos })),
		});
	}
	return {
		data: { revision: list.revision, looks: list.looks, products },
		/** status 200 (saved, copy refreshed), 409 (stale revision) or 422 (refused). */
		async save(revision: number, looks: unknown[]) {
			try {
				const saved = await crmStaff<{ revision: number }>(
					"PUT",
					"/api/v1/content/looks",
					{
						revision,
						looks: looks.map((l) => crmLook(l as AdminLook)),
					},
				);
				await waitForCrmContentCopy();
				return { status: 200, revision: saved.revision };
			} catch (e) {
				const status = Number(/→ (\d{3})/.exec(String(e))?.[1] ?? 0);
				if (!status) throw e;
				return { status, revision };
			}
		},
	};
}
