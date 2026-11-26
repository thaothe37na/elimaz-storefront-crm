// Task 465 (M5-53), against the fake CRM: the web-order pause comes from the CRM (webIntakeStatus, kept 5 s), orders
// already in the local queue still go while paused; feedback goes to the CRM under one key (CRM down → sent again
// later, exactly one row), the 5-an-hour limit and the honeypot stay; every admin write of a section the CRM owns
// answers 410 moved_to_crm when the CRM is the source, reads stay. [WB01] [WB14]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	crmProduct,
	sampleLocations,
	sampleTaxonomy,
	variantId,
} from "../../../tests/support/crm-catalog";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { ADMIN_COOKIE, hashPassword } from "../admin/auth";
import { createAdminHandler, movedToCrm } from "../admin/http";
import { checkoutPause, setCheckoutPause } from "../admin/store";
import {
	type Config,
	createCommerce,
	stopCrmOrderTimers,
} from "../commerce/service";
import {
	createFeedback,
	FEEDBACK_PER_HOUR,
	FEEDBACK_RESEND_MS,
	startFeedbackResend,
	stopFeedbackResend,
} from "../feedback/store";
import { createCatalogSync } from "./catalog-sync";
import { type CrmSchemas, createCrmClient } from "./client";
import { sendFeedback } from "./feedback";
import { createCrmIntake, INTAKE_TTL_MS } from "./intake";
import { CRM_VARIANT_PREFIX } from "./mapping";
import { forgetOrderViews } from "./orders";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

const OWNER = "b".repeat(64);
const W1 = CRM_VARIANT_PREFIX + variantId(1, 0);
const recipient = {
	name: "Nguyễn Thị Lan",
	mobile: "0912345678",
	address: "12 Phố Huế, tầng 3",
	cityId: 1,
	wardId: 4,
	locationVersion: "v2" as const,
};
const key = (n: number) => `checkout-key-${String(n).padStart(8, "0")}`;

let crm: FakeCrm;
let dir: string;
const client = () =>
	createCrmClient({
		baseUrl: crm.url,
		serviceKey: crm.serviceKey,
		timeoutMs: 400,
	});
const requests = (operation: string) =>
	crm.requests.filter((r) => r.operation === operation);
beforeEach(async () => {
	crm = await startFakeCrm();
	dir = mkdtempSync(join(tmpdir(), "crm-465-"));
});
afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	stopCrmOrderTimers();
	stopFeedbackResend();
	resetCrmRuntimes();
	forgetOrderViews();
	await crm.close();
	rmSync(dir, { recursive: true, force: true });
});

describe("web-order pause from the CRM (webIntakeStatus) [WB01]", () => {
	let alerts: string[];
	beforeEach(async () => {
		alerts = [];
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
			client: client(),
			store: createCrmStore(dir),
		}).tick();
	});
	const api = (extra: Partial<Config> = {}) =>
		createCommerce({
			mode: "crm",
			deployment: "live",
			origin: "https://elimaz.com.vn",
			dataDir: dir,
			crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
			crmBackground: false,
			freeShipThreshold: null,
			notify: (text) => alerts.push(text),
			...extra,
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
	const checkout = (q: { id: string; version: number }, k = key(1)) =>
		api().checkout(OWNER, {
			quoteId: q.id,
			quoteVersion: q.version,
			idempotencyKey: k,
		});

	it("paused in the CRM → CHECKOUT_PAUSED before any order is sent; the answer is kept 5 s; reopened → the same key orders", async () => {
		crm.state.webOrdersPaused = true;
		const q = await quote();
		await expect(checkout(q)).rejects.toMatchObject({
			code: "CHECKOUT_PAUSED",
			status: 503,
		});
		await expect(checkout(q)).rejects.toMatchObject({
			code: "CHECKOUT_PAUSED",
		});
		expect(requests("webCreateOrder")).toHaveLength(0);
		expect(requests("webIntakeStatus")).toHaveLength(1);
		// Nothing kept: the queue has nothing to slip in.
		expect(await api().recoverStuck(Date.now() + 3_600_000)).toBe(0);
		expect(requests("webCreateOrder")).toHaveLength(0);
		// The shop reopens; once the 5 s answer is old the website asks again and the order goes.
		crm.state.webOrdersPaused = false;
		const later = Date.now() + INTAKE_TTL_MS + 1;
		vi.spyOn(Date, "now").mockReturnValue(later);
		const ok = await checkout(q);
		expect(ok.status).toBe("ACCEPTED");
		expect(requests("webIntakeStatus")).toHaveLength(2);
		expect(crm.state.orders.size).toBe(1);
	});

	it("paused at the CRM between the website's check and the order (503 web_orders_paused) → the same pause message", async () => {
		const q = await quote();
		crm.script("webIntakeStatus", {
			kind: "reply",
			reply: { status: 200, body: { paused: false } },
		});
		crm.state.webOrdersPaused = true; // webCreateOrder refuses a sync order
		await expect(checkout(q)).rejects.toMatchObject({
			code: "CHECKOUT_PAUSED",
			status: 503,
		});
		expect(requests("webCreateOrder")).toHaveLength(1);
		expect(crm.state.orders.size).toBe(0);
	});

	it("an order already queued while the CRM was down still goes after the shop pauses (the CRM takes queued orders) [WB14]", async () => {
		const q = await quote();
		crm.down();
		const t0 = Date.now();
		const first = await checkout(q);
		expect(first.status).toBe("PROCESSING");
		// First resend (same sync key) also unanswered → the order is "queued" from now on.
		expect(await api().recoverStuck(t0 + 31_000)).toBe(0);
		crm.up();
		crm.state.webOrdersPaused = true;
		expect(await api().recoverStuck(t0 + 92_000)).toBe(1);
		expect(crm.state.orders.size).toBe(1);
		expect([...crm.state.orders.values()][0].submittedVia).toBe("queued");
		expect(alerts).toEqual([]);
		expect(await api().intent(OWNER, first.intentRef)).toMatchObject({
			status: "ACCEPTED",
		});
	});

	it("the CRM not answering the status → not paused (the CRM checks again on the order); the order goes", async () => {
		crm.script("webIntakeStatus", { kind: "drop" });
		const q = await quote();
		const r = await checkout(q);
		expect(r.status).toBe("ACCEPTED");
		expect(crm.state.orders.size).toBe(1);
	});

	it("an old admin pause left in admin_settings does not block orders in crm mode (other modes: tests/admin.test.ts)", async () => {
		setCheckoutPause(dir, "staff@elimaz.vn", true, "Kiểm kho");
		expect(checkoutPause(dir).paused).toBe(true);
		const q = await quote();
		expect((await checkout(q)).status).toBe("ACCEPTED");
	});
});

describe("createCrmIntake: 5 s memory", () => {
	it("one read per 5 s, a failure kept 5 s too, a bad body counts as not paused, parallel calls share one read", async () => {
		let t = 1_000_000;
		const intake = createCrmIntake(client, () => t);
		crm.state.webOrdersPaused = true;
		await Promise.all([intake.refresh(), intake.refresh()]);
		expect(requests("webIntakeStatus")).toHaveLength(1);
		expect(intake.paused()).toBe(true);
		t += INTAKE_TTL_MS - 1;
		await intake.refresh();
		expect(requests("webIntakeStatus")).toHaveLength(1);
		t += 1;
		// Stale answer is not used.
		expect(intake.paused()).toBe(false);
		crm.script("webIntakeStatus", {
			kind: "error",
			status: 500,
			error: "internal",
		});
		await intake.refresh();
		expect(intake.paused()).toBe(false);
		await intake.refresh();
		expect(requests("webIntakeStatus")).toHaveLength(2);
		t += INTAKE_TTL_MS;
		crm.script("webIntakeStatus", {
			kind: "reply",
			reply: { status: 200, body: { paused: "yes" } },
		});
		await intake.refresh();
		expect(intake.paused()).toBe(false);
		t += INTAKE_TTL_MS;
		await intake.refresh();
		expect(intake.paused()).toBe(true);
	});
});

describe("feedback through the CRM (webSubmitFeedback)", () => {
	const valid = {
		topic: "website",
		mood: 3,
		body: "Trên điện thoại khó tìm nút đổi size trong giỏ.",
		name: "Lan",
		contact: "0912345678",
		consent: true,
		page: "/gio-hang",
	};
	const meta = { client: "203.0.113.9", device: "Safari iPhone" };
	const fb = () => createFeedback({ dataDir: dir });
	const outbox = () => {
		const db = new Database(join(dir, "feedback.sqlite"));
		try {
			return db.prepare("SELECT * FROM crm_outbox").all() as {
				key: string;
				payload: string | null;
				crm_id: string | null;
				failed: string | null;
			}[];
		} finally {
			db.close();
		}
	};

	it("goes to the CRM with a key; only the CRM's fields, a hashed client, nothing kept here once sent", async () => {
		expect(await fb().submitToCrm(valid, meta, client())).toEqual({
			ok: true,
		});
		const [req] = requests("webSubmitFeedback");
		expect(req.headers["idempotency-key"]).toMatch(/^fb_[0-9a-f-]{36}$/);
		const body = req.body as CrmSchemas["WebFeedbackRequest"];
		expect(body).toEqual({
			topic: "website",
			mood: 3,
			body: valid.body,
			name: "Lan",
			contact: "0912345678",
			page: "/gio-hang",
			device: "Safari iPhone",
			clientHash: expect.stringMatching(/^[0-9a-f]{64}$/),
		});
		expect(JSON.stringify(body)).not.toContain("203.0.113.9");
		expect(crm.state.feedback).toHaveLength(1);
		const [row] = outbox();
		expect(row.payload).toBeNull();
		expect(row.crm_id).toBe(crm.state.feedback[0].id);
		// The website's own list stays the old one (nothing new written there).
		expect(fb().list().items).toHaveLength(0);
	});

	it("CRM down → the shopper still gets ok; sent again when it is back, exactly one row", async () => {
		crm.down();
		expect(await fb().submitToCrm(valid, meta, client())).toEqual({
			ok: true,
		});
		expect(fb().waitingForCrm()).toBe(1);
		expect(await fb().resendToCrm(client())).toMatchObject({ waiting: 1 });
		crm.up();
		expect(await fb().resendToCrm(client())).toMatchObject({ sent: 1 });
		expect(await fb().resendToCrm(client())).toMatchObject({ sent: 0 });
		expect(crm.state.feedback).toHaveLength(1);
		expect(fb().waitingForCrm()).toBe(0);
	});

	it("answer lost after the CRM wrote it → the resend uses the same key, still one row", async () => {
		crm.script("webSubmitFeedback", { kind: "lose-answer" });
		await fb().submitToCrm(valid, meta, client());
		expect(crm.state.feedback).toHaveLength(1);
		expect(fb().waitingForCrm()).toBe(1);
		await fb().resendToCrm(client());
		const [a, b] = requests("webSubmitFeedback");
		expect(b.headers["idempotency-key"]).toBe(a.headers["idempotency-key"]);
		expect(crm.state.feedback).toHaveLength(1);
		expect(outbox()[0].crm_id).toBe(crm.state.feedback[0].id);
	});

	it("a CRM down stops a resend round at the first row (one wait, not one per row); fewest attempts, then oldest, first", async () => {
		crm.down();
		for (let i = 0; i < 3; i++)
			await fb().submitToCrm(
				{ ...valid, body: `${valid.body} (${i})` },
				{ client: `c${i}` },
				client(),
				Date.now() + i,
			);
		const before = crm.requests.length;
		await fb().resendToCrm(client());
		expect(crm.requests.length).toBe(before); // refused while down: nothing reached it
		crm.up();
		await fb().resendToCrm(client());
		// (0) was tried once more while down, so it goes behind the others.
		expect(crm.state.feedback.map((f) => f.body.slice(-3))).toEqual([
			"(1)",
			"(2)",
			"(0)",
		]);
	});

	it("5 an hour per client still holds (old website rows count too); a filled honeypot is dropped, never sent", async () => {
		const now = Date.now();
		fb().submit(valid, meta, now); // from before the switch
		for (let i = 1; i < FEEDBACK_PER_HOUR; i++)
			await fb().submitToCrm(valid, meta, client(), now + i);
		await expect(
			fb().submitToCrm(valid, meta, client(), now + 10),
		).rejects.toMatchObject({ code: "TOO_MANY", status: 429 });
		await fb().submitToCrm(valid, { client: "other" }, client(), now + 10);
		await fb().submitToCrm(valid, meta, client(), now + 3_600_001);
		expect(crm.state.feedback).toHaveLength(FEEDBACK_PER_HOUR + 1);
		const n = requests("webSubmitFeedback").length;
		expect(
			await fb().submitToCrm(
				{ ...valid, website: "http://spam" },
				{ client: "bot" },
				client(),
			),
		).toEqual({ ok: true });
		expect(requests("webSubmitFeedback")).toHaveLength(n);
		// The form's own checks stay before anything is queued.
		await expect(
			fb().submitToCrm({ ...valid, body: "ngắn" }, meta, client()),
		).rejects.toThrow();
		await expect(
			fb().submitToCrm({ ...valid, consent: false }, meta, client()),
		).rejects.toThrow();
	});

	it("the CRM refuses it for good → INVALID_INPUT, not sent again; a wrong key (401) keeps it for later", async () => {
		crm.script("webSubmitFeedback", {
			kind: "error",
			status: 400,
			error: "invalid_input",
		});
		await expect(fb().submitToCrm(valid, meta, client())).rejects.toMatchObject(
			{ code: "INVALID_INPUT", status: 400 },
		);
		expect(fb().waitingForCrm()).toBe(0);
		expect(outbox()[0]).toMatchObject({
			payload: null,
			failed: "invalid_input",
		});
		const wrongKey = createCrmClient({
			baseUrl: crm.url,
			serviceKey: `ek_${"c".repeat(12)}_${"d".repeat(52)}`,
			timeoutMs: 400,
		});
		expect(await fb().submitToCrm(valid, { client: "x" }, wrongKey)).toEqual({
			ok: true,
		});
		expect(fb().waitingForCrm()).toBe(1);
		await fb().resendToCrm(client());
		expect(crm.state.feedback).toHaveLength(1);
	});

	it("the CRM's own limits: a long phone browser name is cut to 120; an order code over 60 is refused before it is queued", async () => {
		const ua = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Zalo iOS/24.11 ZaloTheme/light`;
		expect(ua.length).toBeGreaterThan(120);
		expect(
			await fb().submitToCrm(valid, { client: "p", device: ua }, client()),
		).toEqual({ ok: true });
		expect(crm.state.feedback[0].device).toBe(ua.slice(0, 120));
		await expect(
			fb().submitToCrm(
				{ ...valid, orderRef: "E".repeat(61) },
				{ client: "q" },
				client(),
			),
		).rejects.toThrow();
		expect(requests("webSubmitFeedback")).toHaveLength(1);
		expect(fb().waitingForCrm()).toBe(0);
		// The website's own form (other sources) keeps its 64.
		fb().submit({ ...valid, orderRef: "E".repeat(64) }, { client: "q" });
	});

	it("the client hash sent to the CRM is keyed (not a plain hash of the address), the same for one client", async () => {
		await fb().submitToCrm(valid, meta, client());
		await fb().submitToCrm(valid, meta, client());
		await fb().submitToCrm(valid, { client: "198.51.100.1" }, client());
		const [a, b, c] = crm.state.feedback.map((f) => f.clientHash);
		const { createHash } = await import("node:crypto");
		expect(a).not.toBe(createHash("sha256").update(meta.client).digest("hex"));
		expect(a).toBe(b);
		expect(c).not.toBe(a);
	});

	it("a row the CRM answers oddly (500) does not hold back the rows behind it; after 7 days a row is given up", async () => {
		crm.down();
		const t0 = Date.now();
		await fb().submitToCrm(valid, { client: "r1" }, client(), t0);
		await fb().submitToCrm(valid, { client: "r2" }, client(), t0 + 1);
		crm.up();
		crm.script("webSubmitFeedback", {
			kind: "error",
			status: 500,
			error: "internal",
		});
		expect(await fb().resendToCrm(client(), t0 + 60_000)).toMatchObject({
			sent: 1,
			waiting: 1,
		});
		expect(fb().waitingForCrm()).toBe(1);
		crm.down();
		await fb().resendToCrm(client(), t0 + 7 * 86_400_000 + 1);
		expect(fb().waitingForCrm()).toBe(0);
		expect(outbox().find((r) => r.failed)).toMatchObject({
			payload: null,
			failed: "gave_up",
		});
	});

	it("the resend timer (started at boot and on submit) sends what waits, asking for the client on each tick", async () => {
		crm.down();
		await fb().submitToCrm(valid, meta, client());
		crm.up();
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
		let asked = 0;
		startFeedbackResend(dir, () => {
			asked++;
			return asked === 1 ? null : client();
		});
		startFeedbackResend(dir, () => client()); // once per folder
		vi.advanceTimersByTime(FEEDBACK_RESEND_MS);
		expect(crm.state.feedback).toHaveLength(0); // no client on the first tick
		vi.advanceTimersByTime(FEEDBACK_RESEND_MS);
		vi.useRealTimers();
		await vi.waitFor(() => expect(crm.state.feedback).toHaveLength(1));
		expect(asked).toBe(2);
	});

	it("sendFeedback: an answer without a CRM id is not taken as sent", async () => {
		crm.script("webSubmitFeedback", {
			kind: "reply",
			reply: { status: 201, body: { id: "x" } },
		});
		expect(
			await sendFeedback(client(), "fb_1", {
				topic: "other",
				body: "Một góp ý đủ dài.",
			}),
		).toEqual({ kind: "later", cause: "bad_response", crmDown: false });
	});
});

describe("admin writes of the sections the CRM owns → 410 moved_to_crm (QĐ41)", () => {
	const origin = "http://127.0.0.1:4175";
	async function admin(commerceSource?: string) {
		vi.stubEnv(
			"ADMIN_ACCOUNTS",
			`staff@elimaz.vn:${hashPassword("mat-khau-du-dai-1")}`,
		);
		const handle = createAdminHandler({
			dataDir: dir,
			origin,
			mode: "fixture",
			commerceSource,
			carrierCatalog: () => [],
		});
		const call = (path: string, body?: unknown, cookie = "") =>
			handle(
				new Request(`${origin}/api/admin/${path}`, {
					method: body === undefined ? "GET" : "POST",
					headers: {
						Origin: origin,
						Cookie: cookie,
						...(body !== undefined
							? { "Content-Type": "application/json" }
							: {}),
					},
					body: body === undefined ? undefined : JSON.stringify(body),
				}),
				path.split("/"),
			);
		const login = await call("login", {
			email: "staff@elimaz.vn",
			password: "mat-khau-du-dai-1",
		});
		const cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
		expect(cookie.startsWith(`${ADMIN_COOKIE}=`)).toBe(true);
		return { call, cookie };
	}
	const WRITES = [
		"checkout-pause",
		"feedback/update",
		"support-case",
		"carriers/save",
		"birthdays/manual",
		"birthdays/run",
		"birthdays/settings",
		"campaigns/save",
		"banners/save",
		"looks/save",
	];

	it("every moved write answers 410 before its body is read; nothing changes", async () => {
		const { call, cookie } = await admin("crm");
		for (const path of WRITES) {
			const r = await call(path, { anything: true }, cookie);
			expect([path, r.status]).toEqual([path, 410]);
			expect(await r.json()).toEqual({ error: { code: "moved_to_crm" } });
		}
		const pause = await call("checkout-pause", { paused: true }, cookie);
		expect(pause.status).toBe(410);
		expect(checkoutPause(dir).paused).toBe(false);
	});

	it("reads stay to look at; login, logout and other writes are untouched", async () => {
		const { call, cookie } = await admin("crm");
		for (const path of ["feedback", "support-cases", "status", "carriers"])
			expect([path, (await call(path, undefined, cookie)).status]).toEqual([
				path,
				200,
			]);
		const out = await call("logout", {}, cookie);
		expect(out.status).toBe(200);
	});

	it("without COMMERCE_SOURCE=crm nothing answers 410 (the website's own admin as before)", async () => {
		const { call, cookie } = await admin(undefined);
		const r = await call(
			"checkout-pause",
			{ paused: true, reason: "Kiểm kho" },
			cookie,
		);
		expect(r.status).not.toBe(410);
		expect(checkoutPause(dir).paused).toBe(true);
		for (const path of WRITES)
			expect((await call(path, { anything: true }, cookie)).status).not.toBe(
				410,
			);
	});

	it("movedToCrm matches whole sections only", () => {
		expect(movedToCrm("birthdays/manual")).toBe(true);
		expect(movedToCrm("feedback")).toBe(true);
		expect(movedToCrm("support-cases")).toBe(false);
		expect(movedToCrm("campaignsx")).toBe(false);
		expect(movedToCrm("dry-run-orders")).toBe(false);
		expect(movedToCrm("login")).toBe(false);
	});
});
