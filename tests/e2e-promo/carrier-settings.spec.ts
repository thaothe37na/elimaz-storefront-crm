import { expect, type Page, test } from "@playwright/test";
import { crmStaff, waitForCrmContentCopy } from "../e2e/crm-staff";
import { onCrm, variantId, variantIds } from "../e2e/fixture-ids";

// Owner 11/11/2026 (mockup "Hãng giao hàng trên web", chốt): staff turn carriers on or off in the admin and choose the
// one ticked first; checkout follows at once. Fixture carriers: A (9001, 30.000 ₫) and B (9002, 45.000 ₫).
const origin = () =>
	new URL(String(test.info().project.use.baseURL ?? "http://127.0.0.1:4177"))
		.origin;
const A = 9001,
	B = 9002;

async function staff(page: Page) {
	const post = (url: string, data: unknown) =>
		page.request.post(url, { data, headers: { Origin: origin() } });
	expect(
		(
			await post("/api/admin/login", {
				email: "e2e-admin@elimaz.test",
				password: "e2e-admin-password-1",
			})
		).status(),
	).toBe(200);
	const read = async () =>
		(await (await page.request.get("/api/admin/carriers")).json()).data as {
			revision: number;
			enabled: number[] | null;
			preferred: number | null;
			carriers: { carrierId: number; name: string }[];
		};
	const save = async (enabled: number[], preferred: number | null) =>
		post("/api/admin/carriers/save", {
			revision: (await read()).revision,
			enabled,
			preferred,
		});
	return { read, save };
}

async function toShipping(page: Page) {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-shirt-pink-m"], quantity: 1 }],
				}),
			),
		variantIds("test-shirt-pink-m"),
	);
	await page.goto("/dat-hang");
	await page
		.getByRole("button", { name: "Tỉnh / thành phố", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	await page
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
}
const radios = (page: Page) =>
	page.getByRole("radio", { name: /Hãng giao hàng/ });

test("checkout offers only the carriers turned on, the chosen one ticked first; the admin refuses none", async ({
	page,
}) => {
	if (onCrm) return crmCarriers(page);
	const { read, save } = await staff(page);
	const list = await read();
	expect(list.carriers.map((c) => c.carrierId)).toEqual([A, B]);

	// Before any choice: both carriers, the cheaper one ticked (as before).
	await toShipping(page);
	await expect(radios(page)).toHaveCount(2);
	await expect(
		page.getByRole("radio", { name: /Hãng giao hàng A/ }),
	).toBeChecked();

	// Only B: one carrier, already ticked.
	expect((await save([B], B)).status()).toBe(200);
	await toShipping(page);
	await expect(radios(page)).toHaveCount(1);
	await expect(
		page.getByRole("radio", { name: /Hãng giao hàng B/ }),
	).toBeChecked();

	// Both on, B chosen first although A is cheaper.
	expect((await save([A, B], B)).status()).toBe(200);
	await toShipping(page);
	await expect(radios(page)).toHaveCount(2);
	await expect(
		page.getByRole("radio", { name: /Hãng giao hàng B/ }),
	).toBeChecked();

	// None on, or a first choice that is off: refused, nothing changes.
	expect((await save([], null)).status()).toBe(400);
	expect((await save([A], B)).status()).toBe(400);
	expect((await read()).enabled).toEqual([A, B]);

	// The audit log records who changed it.
	const audit = await page.request.get(
		"/api/admin/audit-list?action=carriers.save",
	);
	expect(JSON.stringify(await audit.json())).toContain("e2e-admin@elimaz.test");

	// Back to both carriers, cheapest first, for the other specs.
	expect((await save([A, B], null)).status()).toBe(200);
});

// On the CRM source the carriers on the web are the CRM's (website admin: 410 moved_to_crm): each carrier account's
// "hiện trên web" switch (showOnWeb, PATCH /api/v1/carrier-accounts/{id}) and the preferred account (PUT
// /api/v1/web-carrier-settings). The seed turns on "Hãng giao hàng A" (preferred) and "Hãng giao hàng B", both
// 30.000 ₫ (the CRM's test carrier quotes one fee). The website reads the CRM's carriers at most once a minute, so
// each change waits for that copy. Differences from the website admin, as the CRM decides them: the ids are the CRM's
// account uuids (not 9001/9002); hiding every carrier is allowed (checkout then offers the shop's fallback fee), so
// only "a preferred carrier that is off" is refused; who changed it is in the CRM's own audit log.
type CrmCarrier = { accountId: string; name: string };
type CrmCarrierSettings = {
	version: number;
	preferredAccountId?: string;
	carriers: CrmCarrier[];
	hiddenCarriers: CrmCarrier[];
};
async function crmCarriers(page: Page) {
	const read = () =>
		crmStaff<CrmCarrierSettings>("GET", "/api/v1/web-carrier-settings");
	const first = await read();
	const all = [...first.carriers, ...first.hiddenCarriers];
	const idOf = (name: string) => {
		const c = all.find((x) => x.name === name);
		expect(c, `the CRM has ${name}`).toBeTruthy();
		return c!.accountId;
	};
	const A = idOf("Hãng giao hàng A"),
		B = idOf("Hãng giao hàng B");
	const showOnWeb = async (id: string, on: boolean) => {
		const accounts = await crmStaff<{
			items: { id: string; version: number }[];
		}>("GET", "/api/v1/carrier-accounts");
		const version = accounts.items.find((a) => a.id === id)?.version;
		await crmStaff("PATCH", `/api/v1/carrier-accounts/${id}`, {
			version,
			showOnWeb: on,
		});
	};
	const prefer = async (id: string) =>
		crmStaff("PUT", "/api/v1/web-carrier-settings", {
			version: (await read()).version,
			preferredAccountId: id,
			fallbackFee: 30000,
		});
	const set = async (on: string[], preferred: string) => {
		// Order matters as in the console: a carrier is on before it is preferred, preferred before the other goes off.
		for (const id of on) await showOnWeb(id, true);
		await prefer(preferred);
		for (const id of [A, B].filter((x) => !on.includes(x)))
			await showOnWeb(id, false);
		await waitForCrmContentCopy();
	};
	try {
		expect(first.carriers.map((c) => c.accountId).sort()).toEqual(
			[A, B].sort(),
		);

		// As seeded: both carriers, A ticked first.
		await toShipping(page);
		await expect(radios(page)).toHaveCount(2);
		await expect(
			page.getByRole("radio", { name: /Hãng giao hàng A/ }),
		).toBeChecked();

		// Only B: one carrier, already ticked.
		await set([B], B);
		await toShipping(page);
		await expect(radios(page)).toHaveCount(1);
		await expect(
			page.getByRole("radio", { name: /Hãng giao hàng B/ }),
		).toBeChecked();

		// Both on, B chosen first.
		await set([A, B], B);
		await toShipping(page);
		await expect(radios(page)).toHaveCount(2);
		await expect(
			page.getByRole("radio", { name: /Hãng giao hàng B/ }),
		).toBeChecked();

		// A preferred carrier that is off is refused (422 carrier_not_on_web); nothing changes.
		await showOnWeb(A, false);
		await expect(prefer(A)).rejects.toThrow(/→ 422/);
		expect((await read()).preferredAccountId).toBe(B);
		await showOnWeb(A, true);

		// The CRM's audit log records who changed the carriers on the web.
		const audit = await crmStaff<{
			items: { actorType: string; action: string }[];
		}>(
			"GET",
			"/api/v1/identity/audit-logs?action=fulfillment.web_carrier_settings.update",
		);
		expect(audit.items[0]).toMatchObject({
			actorType: "staff",
			action: "fulfillment.web_carrier_settings.update",
		});
	} finally {
		// Back as seeded, for the other specs: both on, A first.
		await set([A, B], A);
	}
}
