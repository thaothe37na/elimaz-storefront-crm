// CTV (affiliate) on the website: cookie, link rules, /r, referralRef on an order. The CRM decides who is credited;
// these tests only check what the website records and sends. Fake CRM = a real HTTP server (tests/support/fake-crm.ts).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as routeGet } from "../src/app/r/[code]/route";
import {
	dayOf,
	linkPath,
	orderStateLabel,
	ownHosts,
	payoutLabel,
	periodLabel,
	shareLinks,
	statusLabel,
} from "../src/features/affiliate/portal";
import {
	clickStore,
	flushClicks,
	handleReferral,
} from "../src/server/affiliate/click";
import {
	REF_COOKIE,
	affiliateSecret,
	readRef,
	refFresh,
	safeTo,
	sessionKeyHash,
	signRef,
} from "../src/server/affiliate/cookie";
import { runPortalOp } from "../src/server/affiliate/portal-api";
import { buildReferralRef } from "../src/server/affiliate/referral";
import {
	affiliateClient,
	forgetAffiliateCache,
	webAffiliateResolveCode,
} from "../src/server/crm/affiliate";
import {
	createCommerce,
	stopCrmOrderTimers,
} from "../src/server/commerce/service";
import { createCatalogSync } from "../src/server/crm/catalog-sync";
import { createCrmClient } from "../src/server/crm/client";
import { CRM_VARIANT_PREFIX } from "../src/server/crm/mapping";
import { resetCrmRuntimes } from "../src/server/crm/source";
import { closeCrmStores, createCrmStore } from "../src/server/crm/store";
import {
	crmProduct,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "./support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "./support/fake-crm";

const SECRET = "test-secret-0123456789abcdef";
const CLICK = "11111111-1111-4111-8111-111111111111";

describe("cookie elz_ref", () => {
	const p = { c: "NAM001", k: CLICK, t: 1_700_000_000_000 };
	it("signs and reads back", () => {
		expect(readRef(signRef(p, SECRET), SECRET)).toEqual(p);
	});
	it("a changed body, a changed signature or another secret reads as no cookie", () => {
		const good = signRef(p, SECRET);
		const [body, sig] = good.split(".");
		const forged = Buffer.from(JSON.stringify({ ...p, c: "EVIL99" })).toString(
			"base64url",
		);
		expect(readRef(`${forged}.${sig}`, SECRET)).toBeNull();
		expect(readRef(`${body}.${sig.slice(0, -2)}AA`, SECRET)).toBeNull();
		expect(readRef(good, `${SECRET}x`)).toBeNull();
		expect(readRef(`${good}.extra`, SECRET)).toBeNull();
		expect(readRef("", SECRET)).toBeNull();
		expect(readRef(undefined, SECRET)).toBeNull();
	});
	it("a signed body of the wrong shape is refused", () => {
		const bad = signRef({ c: "x", k: "nope", t: 1 }, SECRET);
		expect(readRef(bad, SECRET)).toBeNull();
	});
	it("freshness follows the window", () => {
		expect(refFresh(p, 30, p.t + 29 * 86_400_000)).toBe(true);
		expect(refFresh(p, 30, p.t + 31 * 86_400_000)).toBe(false);
	});
	it("the session hash is 64 hex and depends on the secret", () => {
		const h = sessionKeyHash(SECRET, "sid-1");
		expect(h).toMatch(/^[0-9a-f]{64}$/);
		expect(sessionKeyHash("another-secret-0123456789", "sid-1")).not.toBe(h);
	});
	it("off unless the flag is on and the secret is long enough", () => {
		expect(affiliateSecret({})).toBeNull();
		expect(affiliateSecret({ AFFILIATE_ENABLED: "1" })).toBeNull();
		expect(
			affiliateSecret({
				AFFILIATE_ENABLED: "1",
				AFFILIATE_COOKIE_SECRET: "short",
			}),
		).toBeNull();
		expect(affiliateSecret({ AFFILIATE_COOKIE_SECRET: SECRET })).toBeNull();
		expect(
			affiliateSecret({
				AFFILIATE_ENABLED: "true",
				AFFILIATE_COOKIE_SECRET: SECRET,
			}),
		).toBe(SECRET);
	});
});

describe("landing path (to=)", () => {
	it.each([
		["//evil.com", "/"],
		["https://evil.com", "/"],
		["/\\evil.com", "/"],
		["javascript:alert(1)", "/"],
		["evil", "/"],
		["", "/"],
		[null, "/"],
		["/\t/evil.com", "/"],
		["/san-pham/dam-suong?mau=den", "/san-pham/dam-suong?mau=den"],
		["/", "/"],
	])("%j → %s", (to, want) => {
		expect(safeTo(to)).toBe(want);
	});
});

describe("link tool", () => {
	const hosts = ownHosts("https://elimaz.com.vn");
	it.each([
		[
			"https://elimaz.com.vn/san-pham/dam-suong?ref=OLD123&mau=den#top",
			"/san-pham/dam-suong?mau=den",
		],
		["https://www.elimaz.com.vn/", "/"],
		["/danh-muc/vay", "/danh-muc/vay"],
		["  /uu-dai/he  ", "/uu-dai/he"],
		["https://evil.com/san-pham", null],
		["https://elimaz.com.vn.evil.com/", null],
		["https://user:pw@elimaz.com.vn/", null],
		["//evil.com/x", null],
		["/\\evil.com", null],
		["ftp://elimaz.com.vn/", null],
		["javascript:alert(1)", null],
		["", null],
	])("%j → %j", (input, want) => {
		expect(linkPath(input, hosts)).toBe(want);
	});
	it("builds the two share links", () => {
		const s = shareLinks(
			"https://elimaz.com.vn/",
			"NAM001",
			"/san-pham/a?mau=den",
		);
		expect(s.redirect).toBe(
			"https://elimaz.com.vn/r/NAM001?to=%2Fsan-pham%2Fa%3Fmau%3Dden",
		);
		expect(s.direct).toBe(
			"https://elimaz.com.vn/san-pham/a?mau=den&ref=NAM001",
		);
		expect(shareLinks("https://x.vn", "NAM001", "/").direct).toBe(
			"https://x.vn/?ref=NAM001",
		);
	});
	it("states in words", () => {
		expect(orderStateLabel({ state: "estimated" })).toBe("Dự kiến");
		expect(
			orderStateLabel({
				state: "pending",
				approveAfter: "2026-12-20T00:00:00Z",
			}),
		).toBe(`Chờ duyệt (duyệt sau ngày ${dayOf("2026-12-20T00:00:00Z")})`);
		expect(orderStateLabel({ state: "held" })).toBe("Đang xem xét");
		expect(orderStateLabel({ state: "paid" })).toBe("Đã trả");
	});
	it.each([
		["approved", "Chờ chuyển khoản"],
		["paid", "Đã trả"],
		["failed", "Chuyển khoản lỗi, dồn sang kỳ sau"],
		["a_code_added_later", "Đang xử lý"],
		["constructor", "Đang xử lý"],
		["", "Đang xử lý"],
	])("a payout, state %s → %s", (status, words) => {
		expect(payoutLabel(status)).toBe(words);
	});
	it.each([
		["pending", "Đang chờ duyệt"],
		["active", "Đang hoạt động"],
		["suspended", "Tạm dừng"],
		["closed", "Đã đóng"],
		["rejected", "Bị từ chối"],
		["a_code_added_later", "Đang xử lý"],
	])("a CTV account, state %s → %s", (status, words) => {
		expect(statusLabel(status)).toBe(words);
	});
	it("a payout period reads month/year", () => {
		expect(periodLabel("2026-11")).toBe("11/2026");
		expect(periodLabel("2027-01")).toBe("01/2027");
	});
	it.each([
		["not_counted", "Không tính"],
		["order_cancelled", "Không tính (đơn đã hủy)"],
		["returned_before_delivery", "Không tính (khách không nhận hàng)"],
		["fully_returned", "Không tính (khách trả hết hàng)"],
		["line_removed", "Không tính (sản phẩm đã bỏ khỏi đơn)"],
		["attribution_rejected", "Không tính"],
		["attribution_changed", "Không tính"],
		["a_code_added_later", "Không tính"],
		["constructor", "Không tính"],
		["", "Không tính"],
		[undefined, "Không tính"],
	])("an order that earns nothing, reason %s → %s", (reason, words) => {
		for (const state of ["cancelled", "not_counted"])
			expect(orderStateLabel({ state, reason })).toBe(words);
	});
});

describe("referralRef", () => {
	const cookie = `${REF_COOKIE}=${signRef({ c: "NAM001", k: CLICK, t: Date.now() }, SECRET)}`;
	it("nothing → no field", () => {
		expect(buildReferralRef({ secret: SECRET })).toBeUndefined();
		// A signed-in buyer alone is not a referral.
		expect(
			buildReferralRef({ secret: SECRET, accountId: "u1" }),
		).toBeUndefined();
		expect(
			buildReferralRef({ secret: SECRET, typedCode: "  " }),
		).toBeUndefined();
	});
	it("programme off → no field even with a cookie", () => {
		expect(
			buildReferralRef({
				secret: null,
				cookieHeader: cookie,
				typedCode: "NAM001",
			}),
		).toBeUndefined();
	});
	it("cookie, typed code and buyer; empty parts left out", () => {
		expect(
			buildReferralRef({
				secret: SECRET,
				cookieHeader: `a=b; ${cookie}`,
				typedCode: "ab12cd",
				accountId: "u1",
			}),
		).toEqual({
			linkCode: "NAM001",
			clickId: CLICK,
			typedCode: "AB12CD",
			placedByWebAccount: "u1",
		});
		expect(buildReferralRef({ secret: SECRET, cookieHeader: cookie })).toEqual({
			linkCode: "NAM001",
			clickId: CLICK,
		});
		expect(buildReferralRef({ secret: SECRET, typedCode: "ab12cd" })).toEqual({
			typedCode: "AB12CD",
		});
	});
	it("a forged cookie and a wrong-looking typed code are dropped", () => {
		expect(
			buildReferralRef({
				secret: SECRET,
				cookieHeader: `${REF_COOKIE}=abc.def`,
				typedCode: "!!",
			}),
		).toBeUndefined();
	});
});

describe("/r/CODE and the CRM", () => {
	let crm: FakeCrm;
	let dir: string;
	const saved = { ...process.env };
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "aff-"));
		Object.assign(process.env, {
			AFFILIATE_ENABLED: "1",
			AFFILIATE_COOKIE_SECRET: SECRET,
			CRM_API_URL: crm.url,
			CRM_SERVICE_KEY: crm.serviceKey,
			FIXTURE_DATA_DIR: dir,
			APP_ORIGIN: "https://elimaz.com.vn",
		});
		forgetAffiliateCache();
		crm.handle("webAffiliateConfig", () => ({
			status: 200,
			body: {
				enabled: true,
				mode: "live",
				model: "last_click",
				windowDays: 30,
				cookieName: "elz_ref",
			},
		}));
		crm.handle("webAffiliateRecordClick", (req) => ({
			status: 201,
			body: {
				valid: (req.body as { code: string }).code !== "ZZZZ99",
				counted: true,
				code: (req.body as { code: string }).code,
				windowDays: 30,
			},
		}));
	});
	afterEach(async () => {
		closeCrmStores();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
		for (const k of Object.keys(process.env))
			if (!(k in saved)) delete process.env[k];
		Object.assign(process.env, saved);
	});
	const hit = (code: string, to: string | null, cookie?: string) =>
		handleReferral(
			new Request(`https://elimaz.com.vn/r/${code}`, {
				headers: { "user-agent": "vitest", ...(cookie ? { cookie } : {}) },
			}),
			code,
			to,
		);
	const cookiesOf = (r: Response) => r.headers.getSetCookie();
	const clicks = () =>
		crm.requests.filter((r) => r.operation === "webAffiliateRecordClick");

	it("records the click, sets elz_ref and elz_sid, 302 to the path", async () => {
		const r = await hit("nam001", "/san-pham/a");
		expect(r.status).toBe(302);
		expect(r.headers.get("location")).toBe("/san-pham/a");
		const set = cookiesOf(r);
		const ref = set.find((c) => c.startsWith("elz_ref="))!;
		expect(ref).toMatch(/HttpOnly/);
		expect(ref).toMatch(/Secure/);
		expect(ref).toMatch(/SameSite=Lax/);
		expect(ref).toMatch(/Max-Age=2592000/);
		expect(set.find((c) => c.startsWith("elz_sid="))).toMatch(
			/Max-Age=31536000/,
		);
		expect(clicks()).toHaveLength(1);
		const body = clicks()[0].body as Record<string, string>;
		expect(body).toMatchObject({
			code: "NAM001",
			landingPath: "/san-pham/a",
			userAgent: "vitest",
		});
		expect(body.sessionKeyHash).toMatch(/^[0-9a-f]{64}$/);
		expect(clicks()[0].headers["idempotency-key"]).toBe(body.clickId);
		const payload = readRef(
			ref.split(";")[0].slice("elz_ref=".length),
			SECRET,
		)!;
		expect(payload).toMatchObject({ c: "NAM001", k: body.clickId });
	});

	it("over 30 clicks a minute from one IP: the redirect only, no click, no cookie", async () => {
		const from = (ip: string) =>
			handleReferral(
				new Request("https://elimaz.com.vn/r/NAM001", {
					headers: { "cf-connecting-ip": ip },
				}),
				"NAM001",
				"/san-pham",
			);
		for (let i = 0; i < 30; i++) await from("203.0.113.77");
		expect(clicks()).toHaveLength(30);
		const over = await from("203.0.113.77");
		expect(over.status).toBe(302);
		expect(over.headers.get("location")).toBe("/san-pham");
		expect(cookiesOf(over)).toEqual([]);
		expect(clicks()).toHaveLength(30);
		// Another shopper is not affected.
		expect(
			cookiesOf(await from("203.0.113.78")).some((c) =>
				c.startsWith("elz_ref="),
			),
		).toBe(true);
	});

	it.each([["//evil.com"], ["https://evil.com"], ["/\\evil.com"]])(
		"to=%s lands on /",
		async (to) => {
			const r = await hit("NAM001", to);
			expect(r.headers.get("location")).toBe("/");
			expect(clicks()[0].body).toMatchObject({ landingPath: "/" });
		},
	);

	it("a code of the wrong shape: 302 /, no call, no cookie", async () => {
		for (const code of ["ab", "toolongcode123", "bad-code", "NAM 01"]) {
			const r = await hit(code, "/x");
			expect(r.status).toBe(302);
			expect(r.headers.get("location")).toBe("/");
			expect(cookiesOf(r)).toEqual([]);
		}
		expect(crm.requests).toHaveLength(0);
	});

	it("valid=false → no elz_ref", async () => {
		const r = await hit("ZZZZ99", "/x");
		expect(r.status).toBe(302);
		expect(cookiesOf(r).some((c) => c.startsWith("elz_ref="))).toBe(false);
	});

	it("programme off → 302 to a safe path, no cookie, no CRM call", async () => {
		process.env.AFFILIATE_ENABLED = "0";
		const r = await hit("NAM001", "/san-pham");
		expect(r.headers.get("location")).toBe("/san-pham");
		expect(cookiesOf(r)).toEqual([]);
		expect((await hit("NAM001", "//evil.com")).headers.get("location")).toBe(
			"/",
		);
		expect(crm.requests).toHaveLength(0);
	});

	it("the CRM switched the programme off → no cookie", async () => {
		crm.handle("webAffiliateConfig", () => ({
			status: 200,
			body: {
				enabled: false,
				mode: "off",
				model: "last_click",
				windowDays: 30,
				cookieName: "elz_ref",
			},
		}));
		const r = await hit("NAM001", "/x");
		expect(cookiesOf(r)).toEqual([]);
		expect(clicks()).toHaveLength(0);
	});

	it("first_click with a live cookie keeps the old cookie (the click is still sent)", async () => {
		crm.handle("webAffiliateConfig", () => ({
			status: 200,
			body: {
				enabled: true,
				mode: "live",
				model: "first_click",
				windowDays: 30,
				cookieName: "elz_ref",
			},
		}));
		const old = `${REF_COOKIE}=${signRef({ c: "OLD001", k: CLICK, t: Date.now() }, SECRET)}`;
		const r = await hit(
			"NAM001",
			"/x",
			`${old}; elz_sid=${"a".repeat(8)}-aaaa-4aaa-8aaa-${"a".repeat(12)}`,
		);
		expect(cookiesOf(r).some((c) => c.startsWith("elz_ref="))).toBe(false);
		expect(clicks()).toHaveLength(1);
		// An expired old cookie is replaced.
		const stale = `${REF_COOKIE}=${signRef({ c: "OLD001", k: CLICK, t: Date.now() - 40 * 86_400_000 }, SECRET)}`;
		const r2 = await hit("NAM001", "/x", stale);
		expect(cookiesOf(r2).some((c) => c.startsWith("elz_ref="))).toBe(true);
	});

	it("last_click replaces the old cookie", async () => {
		const old = `${REF_COOKIE}=${signRef({ c: "OLD001", k: CLICK, t: Date.now() }, SECRET)}`;
		const r = await hit("NAM001", "/x", old);
		expect(cookiesOf(r).some((c) => c.startsWith("elz_ref="))).toBe(true);
	});

	it("CRM down: cookie still set, click queued, sent again with the same clickId, dropped after 24 h", async () => {
		crm.down();
		const r = await hit("NAM001", "/x");
		expect(r.status).toBe(302);
		const ref = cookiesOf(r).find((c) => c.startsWith("elz_ref="))!;
		const clickId = readRef(ref.split(";")[0].slice(8), SECRET)!.k;
		crm.up();
		const store = clickStore();
		const client = affiliateClient()!;
		await flushClicks(client, store, Date.now() + 31_000);
		expect(
			clicks().map((c) => (c.body as { clickId: string }).clickId),
		).toEqual([clickId]);
		await flushClicks(client, store, Date.now() + 120_000); // nothing left
		expect(clicks()).toHaveLength(1);

		crm.down();
		await hit("NAM002", "/y");
		crm.up();
		await flushClicks(client, store, Date.now() + 25 * 3_600_000); // too old: dropped, not sent
		expect(clicks()).toHaveLength(1);
		expect(store.clickDue(Date.now() + 26 * 3_600_000, 86_400_000)).toEqual([]);
	});

	it("the route: GET /r/CODE?to=… answers 302", async () => {
		const r = await routeGet(
			new Request("https://elimaz.com.vn/r/NAM001?to=%2Fa%3Fb%3D1"),
			{
				params: Promise.resolve({ code: "NAM001" }),
			},
		);
		expect(r.status).toBe(302);
		expect(r.headers.get("location")).toBe("/a?b=1");
	});

	it("resolve answers are remembered 60 s", async () => {
		crm.handle("webAffiliateResolveCode", (req) => ({
			status: 200,
			body: { valid: true, code: req.params.code },
		}));
		const client = affiliateClient()!;
		expect(await webAffiliateResolveCode(client, "NAM001")).toEqual({
			valid: true,
			code: "NAM001",
		});
		await webAffiliateResolveCode(client, "NAM001");
		expect(
			crm.requests.filter((q) => q.operation === "webAffiliateResolveCode"),
		).toHaveLength(1);
	});
});

describe("portal calls", () => {
	let crm: FakeCrm;
	beforeEach(async () => {
		crm = await startFakeCrm();
	});
	afterEach(() => crm.close());
	const client = () =>
		createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
			timeoutMs: 500,
		});
	const KEY = "form-key-0123456789abcdef";

	it("the account header is the verified id, whatever the form says; create-link refuses another site", async () => {
		crm.handle("webAffiliateCreateLink", (req) => ({
			status: 201,
			body: {
				id: CLICK,
				landingPath: (req.body as { landingPath: string }).landingPath,
				label: "",
				clicks30d: 0,
				createdAt: "2026-12-16T00:00:00Z",
			},
		}));
		const ok = await runPortalOp(
			client(),
			"acct-1",
			"create-link",
			{ key: KEY, input: "https://elimaz.com.vn/san-pham/a?ref=X" },
			"https://elimaz.com.vn",
		);
		expect(ok.status).toBe(200);
		const sent = crm.requests.find(
			(r) => r.operation === "webAffiliateCreateLink",
		)!;
		expect(sent.headers["x-web-account-id"]).toBe("acct-1");
		expect(sent.body).toEqual({ landingPath: "/san-pham/a" });
		const evil = await runPortalOp(
			client(),
			"acct-1",
			"create-link",
			{ key: KEY, input: "https://evil.com/x" },
			"https://elimaz.com.vn",
		);
		expect(evil).toMatchObject({
			status: 422,
			body: { error: "link_not_ours" },
		});
		// A body that tries to name another account is refused outright (strict schema).
		const forged = await runPortalOp(
			client(),
			"acct-1",
			"create-link",
			{ key: KEY, input: "/a", accountId: "other" },
			"https://elimaz.com.vn",
		);
		expect(forged.status).toBe(400);
	});

	it("CRM refusals pass their code; payout profile goes by PUT with the numbers only to the CRM", async () => {
		crm.handle("webAffiliateApply", () => ({
			status: 409,
			body: { error: "affiliate_phone_taken" },
		}));
		const taken = await runPortalOp(
			client(),
			"acct-1",
			"apply",
			{ key: KEY, fullName: "Nam Nguyen", phone: "0912345678", termsId: CLICK },
			"https://elimaz.com.vn",
		);
		expect(taken).toMatchObject({
			status: 409,
			body: { error: "affiliate_phone_taken" },
		});
		crm.handle("webAffiliatePutPayoutProfile", () => ({
			status: 200,
			body: {
				exists: true,
				verified: false,
				holderMatches: false,
				taxCommitment: false,
				idLast4: "9012",
				taxCodeLast4: "",
				bankLast4: "3456",
				bankBin: "970436",
				bankName: "Vietcombank",
				accountHolder: "NGUYEN VAN NAM",
				version: 1,
			},
		}));
		const saved = await runPortalOp(
			client(),
			"acct-1",
			"payout-profile",
			{
				key: KEY,
				idNumber: "012345678901",
				bankBin: "970436",
				bankName: "Vietcombank",
				bankAccount: "1234563456",
				accountHolder: "NGUYEN VAN NAM",
			},
			"https://elimaz.com.vn",
		);
		expect(saved.status).toBe(200);
		expect(JSON.stringify(saved.body)).not.toContain("1234563456");
		const put = crm.requests.find(
			(r) => r.operation === "webAffiliatePutPayoutProfile",
		)!;
		expect(put.method).toBe("PUT");
		expect(put.headers["x-web-account-id"]).toBe("acct-1");
	});
});

describe("referralRef on an order", () => {
	let crm: FakeCrm;
	let dir: string;
	const OWNER = "a".repeat(64);
	const W1 = CRM_VARIANT_PREFIX + variantId(1, 0);
	const recipient = {
		name: "Nguyễn Thị Lan",
		mobile: "0912345678",
		address: "12 Phố Huế, tầng 3",
		cityId: 1,
		wardId: 4,
		locationVersion: "v2" as const,
	};
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "aff-order-"));
		crm.state.taxonomy = sampleTaxonomy;
		crm.state.locations = sampleLocations;
		crm.state.products = [crmProduct(1)];
		crm.state.priceOrders = true;
		crm.state.shipping.carriers = [
			{
				accountId: "7e57ca11-0000-4000-8000-000000000007",
				carrierKey: "test",
				name: "Hãng thử",
				preferred: false,
				service: "Tiêu chuẩn",
				fee: 30_000,
			},
		];
		await createCatalogSync({
			client: createCrmClient({
				baseUrl: crm.url,
				serviceKey: crm.serviceKey,
				timeoutMs: 400,
			}),
			store: createCrmStore(dir),
		}).tick();
	});
	afterEach(async () => {
		stopCrmOrderTimers();
		resetCrmRuntimes();
		closeCrmStores();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const api = () =>
		createCommerce({
			mode: "crm",
			deployment: "live",
			origin: "https://elimaz.com.vn",
			dataDir: dir,
			crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
			crmBackground: false,
			freeShipThreshold: null,
		});
	async function quote() {
		const lines = [{ variantId: W1, quantity: 1 }];
		const ship = await api().shippingOptions(OWNER, { lines, recipient });
		return api().quote(OWNER, {
			lines,
			recipient,
			shippingOptionRef: ship.options[0].ref,
		});
	}
	const orders = () =>
		crm.requests.filter((r) => r.operation === "webCreateOrder");
	const referral = {
		linkCode: "NAM001",
		clickId: CLICK,
		typedCode: "NAM001",
		placedByWebAccount: "u1",
	};

	it("sent on the order; absent when there is none", async () => {
		const q = await quote();
		await api().checkout(
			OWNER,
			{
				quoteId: q.id,
				quoteVersion: q.version,
				idempotencyKey: "checkout-key-00000001",
			},
			"u1",
			{ referralRef: referral },
		);
		expect((orders()[0].body as { referralRef: unknown }).referralRef).toEqual(
			referral,
		);
		const q2 = await quote();
		await api().checkout(OWNER, {
			quoteId: q2.id,
			quoteVersion: q2.version,
			idempotencyKey: "checkout-key-00000002",
		});
		expect(orders()[1].body).not.toHaveProperty("referralRef");
	});

	it("a typed code field is accepted by the checkout schema (a wrong one never blocks)", async () => {
		const q = await quote();
		const r = await api().checkout(OWNER, {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: "checkout-key-00000003",
			referralCode: "!!bad!!",
		});
		expect(["ACCEPTED", "PROCESSING"]).toContain(r.status);
	});

	it("the queue's resend keeps referralRef", async () => {
		const q = await quote();
		crm.down();
		const t0 = Date.now();
		await api().checkout(
			OWNER,
			{
				quoteId: q.id,
				quoteVersion: q.version,
				idempotencyKey: "checkout-key-00000004",
			},
			undefined,
			{ referralRef: referral },
		);
		crm.up();
		await api().recoverStuck(t0 + 31_000);
		await api().recoverStuck(t0 + 460_000);
		const last = orders().at(-1)!.body as {
			referralRef: unknown;
			submittedVia: string;
		};
		expect(last.referralRef).toEqual(referral);
		expect(crm.state.orders.size).toBe(1);
	});
});
