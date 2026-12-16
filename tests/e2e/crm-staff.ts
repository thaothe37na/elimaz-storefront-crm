// Staff actions in the CRM console API, for e2e that set up data which the CRM owns once COMMERCE_SOURCE=crm (the
// website admin answers 410 moved_to_crm for it, src/server/admin/http.ts). Only in the CRM suite
// (playwright.crm.config.ts): the staff token comes from the CRM's dev Access token server (tools/devaccess of the CRM,
// never in production; CRM_DEVACCESS_TOKEN_URL), as the staff E2E_CRM_STAFF_EMAIL; writes carry the console origin
// (CRM_CONSOLE_ORIGIN) and an Idempotency-Key, as the console sends them. The token is never printed.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fixtureUuid } from "../../scripts/fixture-uuid";
import { onCrm, variantId } from "./fixture-ids";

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

/** Ask the token server again on the next call (a token made before the test machine's clock moved has expired). */
export const forgetCrmStaffToken = () => {
	token = undefined;
};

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
	test.beforeEach(async ({ request }) => {
		if (!onCrm) return;
		const cmd = process.env.CRM_RESEED_CMD?.trim();
		if (!cmd)
			throw new Error(
				"CRM_RESEED_CMD is not set: the CRM suite needs it to put the fixture stock back",
			);
		execFileSync(cmd, {
			stdio: "ignore",
			timeout: Number(process.env.E2E_RESEED_TIMEOUT_MS) || 60_000,
		});
		// The website shows stock from its copy of the CRM's catalogue (the CRM caches it 60 s, the copy follows the
		// change feed every 15 s): when an earlier test took stock, wait until the copy shows the fixture again, so this
		// test starts from what the fixture says ("Chỉ còn 3" for Xanh than XL, the rest plenty), not from a stale count.
		const want = fixtureStockAsShown();
		const ids = Object.keys(want);
		const shown = async () => {
			const r = await request.get(
				`/commerce/v1/cart-products?variantIds=${encodeURIComponent(JSON.stringify(ids))}`,
			);
			const body = (await r.json()) as {
				data?: { items?: { variants: { id: string; available: number }[] }[] };
			};
			const got = new Map(
				(body.data?.items ?? []).flatMap((p) =>
					p.variants.map((v) => [v.id, v.available] as const),
				),
			);
			return ids.every((id) => got.get(id) === want[id]);
		};
		if (await shown()) return;
		// Worst case about 150 s: the CRM caches the product 60 s and the reseed (a command-line process, so no event clears
		// that cache), then the copy follows every 15 s and asks the CRM again (cached 60 s once more).
		test.setTimeout(test.info().timeout + 250_000);
		await expect
			.poll(shown, { timeout: 240_000, intervals: [2_000] })
			.toBe(true);
	});
}

/** The stock the website shows for the fixture variants the e2e buy, as seeded: the count when 1–3 are left
 * (lowStockQuantity), the per-line maximum (20) above, 0 when none. */
function fixtureStockAsShown(): Record<string, number> {
	const keys = [
		"test-skirt-navy-xl",
		"test-skirt-black-m",
		"test-shirt-pink-m",
		"test-pants-brown-m",
	];
	const file = process.env.E2E_CRM_FIXTURE_FILE ?? "";
	const fixture = JSON.parse(readFileSync(file, "utf8")) as {
		products: { variants: { key: string; stock: number }[] }[];
	};
	const out: Record<string, number> = {};
	for (const p of fixture.products)
		for (const v of p.variants)
			if (keys.includes(v.key))
				out[variantId(v.key)] = v.stock <= 0 ? 0 : v.stock <= 3 ? v.stock : 20;
	return out;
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
	// 60 s of slack for the work around each wait: with only 13 s a save plus the page checks outran it (look-page).
	test.setTimeout(test.info().timeout + CONTENT_COPY_MS + 60_000);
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
	position: number;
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
	// One GET per fixture model before the first save, which runs under the base timeout.
	test.setTimeout(test.info().timeout + 60_000);
	const list = await crmStaff<{ revision: number; looks: unknown[] }>(
		"GET",
		"/api/v1/content/looks",
	);
	const file = process.env.E2E_CRM_FIXTURE_FILE ?? "";
	const fixture = JSON.parse(readFileSync(file, "utf8")) as {
		products: FixtureProduct[];
	};
	const products: LookAdminProduct[] = [];
	// Newest first, as the website admin lists the catalogue for looks (the seed dates models by their fixture
	// position: createdAt = base + position seconds).
	const newest = [...fixture.products].sort((a, b) => b.position - a.position);
	for (const p of newest) {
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

/**
 * PUT to a presigned storage URL. E2E_S3_CONNECT_TO="seaweedfs:8333=127.0.0.1:8733" (scripts/crm-e2e-local: the CRM runs in
 * docker, so its presigned URLs name the compose host): connect to the published port but keep that Host, which the
 * signature covers. Unset (GitHub workflow, CRM on the runner): a plain fetch.
 */
async function putToStorage(
	url: string,
	headers: Record<string, string>,
	bytes: Buffer,
): Promise<number> {
	const map = process.env.E2E_S3_CONNECT_TO?.trim();
	const u = new URL(url);
	const [from, to] = (map ?? "").split("=");
	if (!map || !to || u.host !== from)
		return (
			await fetch(url, { method: "PUT", headers, body: new Uint8Array(bytes) })
		).status;
	const { request } = await import("node:http");
	const [host, port] = to.split(":");
	return await new Promise<number>((resolve, reject) => {
		const req = request(
			{
				host,
				port: Number(port),
				path: u.pathname + u.search,
				method: "PUT",
				headers: { ...headers, Host: u.host, "Content-Length": bytes.length },
			},
			(res) => {
				res.resume();
				res.on("end", () => resolve(res.statusCode ?? 0));
			},
		);
		req.on("error", reject);
		req.end(bytes);
	});
}

/** Uploads an image to the CRM as staff (as the console does: upload URL, PUT, complete) and waits for the imager;
 * returns the file id and its final status (ready, or rejected for a file that is not a picture). */
export async function crmUploadImage(
	bytes: Buffer,
	purpose: "web_banner" | "product_image",
	contentType = "image/png",
): Promise<{ fileId: string; status: string }> {
	const up = await crmStaff<{
		fileId: string;
		putUrl: string;
		headers?: Record<string, string>;
	}>("POST", "/api/v1/files/uploads", {
		purpose,
		fileName: `e2e.${contentType.split("/")[1]}`,
		contentType,
		sizeBytes: bytes.length,
	});
	const putStatus = await putToStorage(up.putUrl, up.headers ?? {}, bytes);
	if (putStatus < 200 || putStatus > 299)
		throw new Error(`upload PUT → ${putStatus}`);
	await crmStaff("POST", `/api/v1/files/${up.fileId}/complete`);
	for (const deadline = Date.now() + 120_000; Date.now() < deadline; ) {
		const f = await crmStaff<{ status: string }>(
			"GET",
			`/api/v1/files/${up.fileId}`,
		);
		if (["ready", "rejected", "lost"].includes(f.status))
			return { fileId: up.fileId, status: f.status };
		await new Promise((r) => setTimeout(r, 1000));
	}
	throw new Error(`file ${up.fileId} not processed after 120 s`);
}

/** The website admin's home banner as the e2e write it (src/server/banners). */
type AdminBanner = {
	id: string;
	enabled: boolean;
	kind: string;
	kicker?: string;
	title?: string;
	cta?: string;
	theme?: string;
	alt?: string;
	image?: { desktop: string; mobile?: string };
	link?: { kind: string; id?: string };
};
const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The same banner as the CRM keeps it (contract HomeBanner); fixture category keys become their CRM ids. */
const crmBanner = (b: AdminBanner | Record<string, unknown>) => {
	// Already in the CRM's shape (read back from the CRM): as it is.
	if (
		"imageDesktop" in b ||
		"linkKind" in b ||
		!("kicker" in b || "image" in b || "link" in b)
	)
		return b;
	const a = b as AdminBanner;
	const linkId =
		a.link?.id && a.link.kind === "category" && !UUID_RE.test(a.link.id)
			? fixtureUuid("category", a.link.id)
			: a.link?.id;
	const extra = b as { campaignId?: string; categoryId?: string };
	return {
		id: a.id,
		enabled: a.enabled,
		kind: a.kind,
		...(extra.campaignId ? { campaignId: extra.campaignId } : {}),
		...(extra.categoryId
			? {
					categoryId: UUID_RE.test(extra.categoryId)
						? extra.categoryId
						: fixtureUuid("category", extra.categoryId),
				}
			: {}),
		...(a.kicker ? { kicker: a.kicker } : {}),
		...(a.title ? { title: a.title } : {}),
		...(a.cta ? { cta: a.cta } : {}),
		...(a.theme ? { theme: a.theme } : {}),
		...(a.alt ? { alt: a.alt } : {}),
		...(a.image ? { imageDesktop: a.image.desktop } : {}),
		...(a.image?.mobile ? { imageMobile: a.image.mobile } : {}),
		...(a.link ? { linkKind: a.link.kind } : {}),
		...(linkId ? { linkId } : {}),
	};
};

/**
 * The home banner list in the CRM console, for the specs that set banners up as staff (website admin: 410
 * moved_to_crm on the CRM source). `save` replaces the list when the revision still matches and, once saved, waits
 * for the website's copy (waitForCrmContentCopy). `imagePath` is the path part a picture's public URL keeps
 * (/img/<hash>/), to find which file the browser loaded.
 */
export async function crmBannersAdmin() {
	const read = () =>
		crmStaff<{
			revision: number;
			banners: unknown[];
			images: { fileId: string; desktop?: string; desktopSmall?: string }[];
		}>("GET", "/api/v1/content/banners");
	const list = await read();
	return {
		data: { revision: list.revision, banners: list.banners },
		async save(revision: number, banners: unknown[]) {
			try {
				const saved = await crmStaff<{ revision: number }>(
					"PUT",
					"/api/v1/content/banners",
					{
						revision,
						banners: banners.map((b) => crmBanner(b as AdminBanner)),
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
		async imagePath(fileId: string) {
			const img = (await read()).images.find((i) => i.fileId === fileId);
			const url = img?.desktopSmall ?? img?.desktop ?? "";
			return /\/img\/[^/]+\//.exec(url)?.[0] ?? `missing:${fileId}`;
		},
	};
}

/**
 * Delivers, in the CRM, every not-yet-shipped order to `phone`, the way it happens for real: staff confirm it and
 * send it with the test carrier; the carrier (the CRM's fakecarrier, CRM_FAKECARRIER_URL: its own admin page moves a
 * parcel on) reports it picked up and delivered, and staff ask the CRM to check the carrier now (shipments/{id}/sync).
 * Waits until the CRM has the order delivered.
 */
export async function crmDeliverOrders(phone: string) {
	const carrier = (process.env.CRM_FAKECARRIER_URL ?? "").replace(/\/+$/, "");
	if (!carrier)
		throw new Error("CRM_FAKECARRIER_URL is needed to deliver an order");
	test.setTimeout(test.info().timeout + 180_000);
	type Order = { id: string; status: string; version: number };
	const page = await crmStaff<{ items: { id: string }[] }>(
		"GET",
		`/api/v1/orders?q=${encodeURIComponent(phone)}`,
	);
	for (const { id } of page.items) {
		let order = await crmStaff<Order>("GET", `/api/v1/orders/${id}`);
		if (order.status === "new")
			order = await crmStaff<Order>("POST", `/api/v1/orders/${id}/confirm`, {
				version: order.version,
			});
		if (order.status !== "confirmed") continue;
		const accounts = await crmStaff<{ items: { id: string }[] }>(
			"GET",
			`/api/v1/orders/${id}/shipping-accounts`,
		);
		await crmStaff("POST", `/api/v1/orders/${id}/shipments`, {
			carrierAccountId: accounts.items[0].id,
		});
		let shipment: { id: string; trackingCode?: string } | undefined;
		for (const deadline = Date.now() + 60_000; Date.now() < deadline; ) {
			const list = await crmStaff<{
				items: { id: string; trackingCode?: string; status: string }[];
			}>("GET", `/api/v1/orders/${id}/shipments`);
			shipment = list.items.find((s) => s.status !== "cancelled");
			if (shipment?.trackingCode) break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		if (!shipment?.trackingCode)
			throw new Error(`order ${id}: the carrier gave no tracking code`);
		for (const to of ["picked_up", "in_transit", "delivered"]) {
			const r = await fetch(
				`${carrier}/admin/parcels/${encodeURIComponent(shipment.trackingCode)}/advance`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ to }),
				},
			);
			if (!r.ok) throw new Error(`fakecarrier advance ${to} → ${r.status}`);
		}
		for (const deadline = Date.now() + 90_000; ; ) {
			await crmStaff("POST", `/api/v1/shipments/${shipment.id}/sync`).catch(
				() => undefined,
			);
			await new Promise((r) => setTimeout(r, 3000));
			order = await crmStaff<Order>("GET", `/api/v1/orders/${id}`);
			if (order.status === "delivered") break;
			if (Date.now() > deadline)
				throw new Error(
					`order ${id} not delivered in the CRM (${order.status})`,
				);
		}
	}
}
