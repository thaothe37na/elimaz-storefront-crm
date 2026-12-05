import { expect, type Page, test } from "@playwright/test";
import { ONE_CARRIER, onCrm, variantId, variantIds } from "../e2e/fixture-ids";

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
	// Needs the fixture's two carriers; on the CRM the seed turns on one until CRM Task 669 (a second test carrier).
	test.skip(onCrm, ONE_CARRIER);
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
