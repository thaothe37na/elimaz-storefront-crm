import { expect, test } from "@playwright/test";
import { AFF_CRM_PORT } from "../support/affiliate-e2e";
import { type FakeCrm, startFakeCrm } from "../support/fake-crm";

// /r/CODE and ?ref=CODE against the fake CRM on 4198. Needs `-c playwright.affiliate.config.ts`.
let crm: FakeCrm;
test.beforeAll(async () => {
	crm = await startFakeCrm({ port: AFF_CRM_PORT });
	crm.state.affiliate.codes.add("NAM001");
});
test.afterAll(() => crm.close());
test.beforeEach(({}, info) =>
	test.skip(info.project.name !== "on", "programme on only"),
);

test("/r/CODE: 302, cookie set, the CRM got the click", async ({ request }) => {
	const before = crm.state.affiliate.clicks.length;
	const res = await request.get("/r/NAM001?to=/san-pham", { maxRedirects: 0 });
	expect(res.status()).toBe(302);
	expect(res.headers().location).toBe("/san-pham");
	const cookies = res
		.headersArray()
		.filter((h) => h.name.toLowerCase() === "set-cookie")
		.map((h) => h.value);
	const ref = cookies.find((c) => c.startsWith("elz_ref="));
	expect(ref).toMatch(/HttpOnly/);
	expect(ref).toMatch(/SameSite=Lax/);
	expect(ref).toMatch(/Max-Age=2592000/);
	expect(ref).not.toMatch(/Secure/); // plain http on 127.0.0.1
	expect(cookies.some((c) => c.startsWith("elz_sid="))).toBe(true);
	expect(crm.state.affiliate.clicks).toHaveLength(before + 1);
	expect(crm.state.affiliate.clicks.at(-1)).toMatchObject({
		code: "NAM001",
		landingPath: "/san-pham",
	});
});

for (const to of ["//evil.com", "https://evil.com", "/\\evil.com"])
	test(`/r/CODE?to=${to} lands on /`, async ({ request }) => {
		const res = await request.get(`/r/NAM001?to=${encodeURIComponent(to)}`, {
			maxRedirects: 0,
		});
		expect(res.status()).toBe(302);
		expect(res.headers().location).toBe("/");
	});

test("a wrong code and a code the CRM does not know set no cookie", async ({
	request,
}) => {
	for (const code of ["ab", "ZZZZ99"]) {
		const res = await request.get(`/r/${code}?to=/san-pham`, {
			maxRedirects: 0,
		});
		expect(res.status()).toBe(302);
		expect(
			res
				.headersArray()
				.some(
					(h) =>
						h.name.toLowerCase() === "set-cookie" &&
						h.value.startsWith("elz_ref="),
				),
		).toBe(false);
	}
});

test("?ref=CODE on a page: 302 and the address without ref", async ({
	request,
	page,
	context,
}) => {
	const first = await request.get("/san-pham?mau=den&ref=NAM001", {
		maxRedirects: 0,
	});
	expect(first.status()).toBe(302);
	expect(first.headers().location).toContain(
		"/r/NAM001?to=%2Fsan-pham%3Fmau%3Dden",
	);
	await page.goto("/san-pham?mau=den&ref=NAM001");
	await expect(page).toHaveURL(/\/san-pham\?mau=den$/);
	const cookie = (await context.cookies()).find((c) => c.name === "elz_ref");
	expect(cookie?.httpOnly).toBe(true);
	expect(cookie?.sameSite).toBe("Lax");
});
