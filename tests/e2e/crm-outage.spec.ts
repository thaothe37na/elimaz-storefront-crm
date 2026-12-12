import { execSync } from "node:child_process";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { crmVariantId } from "../../scripts/fixture-uuid";

// Task 218 (M5-35), [WB14]: the CRM stops while a shopper buys. The website still shows products (its local copy of
// the CRM catalogue), the order is taken and the shopper gets today's result page for an order not yet confirmed
// ("Đang tiếp nhận đơn" / "Kết quả vẫn đang được xác minh", src/components/CheckoutResult.tsx: the intent stays
// PROCESSING while the CRM does not answer); once the CRM is back the queue sends it by itself, the CRM holds exactly
// one order under its externalRef within 2 minutes, and the same result page then thanks the shopper.
// Shipping while the CRM is down: the shop's fallback fee as the CRM last sent it, one option "Giao hàng tiêu chuẩn ·
// ELIMAZ chọn hãng phù hợp" (src/server/crm/shipping.ts); the queued order carries it and the CRM checks it on arrival.
// Timing (src/server/crm/orders.ts, nextDelay; queue round every 30 s): resends at about +30 s, +90 s, +210 s after the
// shopper's send. The test needs the CRM ready again within 80 s of the order, or the next resend can fall later than
// 2 minutes after it is back; it checks that and says so instead of failing as a website bug.
//
// Runs only in the CRM suite (playwright.crm.config.ts sets E2E_COMMERCE_SOURCE=crm) and only when the run says how
// to stop and start the CRM api, e.g. on the test pool:
//   CRM_API_STOP_CMD="docker compose -f ../crm/docker/compose.dev.yml stop api"
//   CRM_API_START_CMD="docker compose -f ../crm/docker/compose.dev.yml start api"
// The commands are the runner's own (never from the page); the service key is read from the environment and only
// sent to the CRM api, never printed.
const crmApiUrl = (process.env.CRM_API_URL ?? "").replace(/\/+$/, "");
const serviceKey = process.env.CRM_SERVICE_KEY ?? "";
const stopCmd = process.env.CRM_API_STOP_CMD ?? "";
const startCmd = process.env.CRM_API_START_CMD ?? "";
// The fixture variant the default suite buys (checkout.spec.ts), under its seeded CRM id (scripts/export-fixture-for-crm.ts).
const variantId = crmVariantId("test-skirt-navy-xl");
const PRODUCT_NAME = "Chân váy chữ A xòe";

test.describe.configure({ mode: "serial" });
test.skip(
	process.env.E2E_COMMERCE_SOURCE !== "crm",
	"only against a CRM (playwright.crm.config.ts)",
);
test.skip(
	!stopCmd || !startCmd || !crmApiUrl || !serviceKey,
	"CRM_API_STOP_CMD, CRM_API_START_CMD, CRM_API_URL and CRM_SERVICE_KEY are needed to stop and start the CRM",
);

let stopped = false;
function run(command: string) {
	// stdio ignored: the runner's output is not part of the report (it may name hosts or containers).
	execSync(command, { stdio: "ignore", timeout: 60_000 });
}
async function crmReady(): Promise<boolean> {
	try {
		const res = await fetch(`${crmApiUrl}/health/ready`, {
			signal: AbortSignal.timeout(2_000),
		});
		return res.ok;
	} catch {
		return false;
	}
}
async function stopCrm() {
	// Set first: a stop command that times out may still have stopped the api, and afterAll must start it again.
	stopped = true;
	run(stopCmd);
	await expect
		.poll(crmReady, { timeout: 30_000, intervals: [500] })
		.toBe(false);
}
async function startCrm() {
	run(startCmd);
	stopped = false;
	await expect
		.poll(crmReady, { timeout: 60_000, intervals: [1_000] })
		.toBe(true);
}
// Never leave the CRM down for the specs after this one.
test.afterAll(async () => {
	if (stopped) await startCrm();
});

async function crmGet(path: string) {
	return fetch(`${crmApiUrl}${path}`, {
		headers: {
			Authorization: `Bearer ${serviceKey}`,
			Accept: "application/json",
		},
		signal: AbortSignal.timeout(5_000),
	});
}
/** Every order the CRM's change feed lists under this externalRef since `since` (all pages). */
async function crmOrderIds(
	externalRef: string,
	since: string,
): Promise<string[]> {
	const ids = new Set<string>();
	let query = `since=${encodeURIComponent(since)}&limit=500`;
	for (let page = 0; page < 50; page++) {
		const res = await crmGet(`/api/v1/web/orders/changes?${query}`);
		expect(res.status, "webOrderChanges").toBe(200);
		const body = (await res.json()) as {
			items: { id: string; externalRef: string }[];
			nextSince: string;
			nextAfterId?: string;
			hasMore: boolean;
		};
		for (const item of body.items)
			if (item.externalRef === externalRef) ids.add(item.id);
		if (!body.hasMore) break;
		query = `since=${encodeURIComponent(body.nextSince)}&limit=500${body.nextAfterId ? `&afterId=${body.nextAfterId}` : ""}`;
	}
	return [...ids];
}
/** The externalRef the website gave this order (its appOrderId), read from its own store by the intent in the URL. */
async function externalRefOf(page: Page): Promise<string> {
	const intent = new URL(page.url()).searchParams.get("intent");
	expect(intent, "result page names its intent").toBeTruthy();
	const { default: Database } = await import("better-sqlite3");
	const db = new Database(join(process.env.E2E_DATA_DIR!, "commerce.sqlite"), {
		readonly: true,
		fileMustExist: true,
	});
	try {
		const row = db
			.prepare(
				"SELECT json_extract(payload,'$.crm.appOrderId') AS ref FROM intents WHERE json_extract(payload,'$.result.intentRef')=?",
			)
			.get(intent) as { ref: string | null } | undefined;
		expect(row?.ref, "the intent is a CRM order").toBeTruthy();
		return row!.ref!;
	} finally {
		db.close();
	}
}

async function fillRecipient(page: Page) {
	await page
		.getByLabel("Họ và tên", { exact: true })
		.fill("Khách thử CRM ngừng");
	await page.getByLabel("Số điện thoại", { exact: true }).fill("0900000000");
	await page
		.getByLabel("Số nhà, tên đường", { exact: true })
		.fill("Địa chỉ thử nghiệm");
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

test("CRM stops mid-purchase: products still show, the order is taken, then sent once when the CRM is back [WB14]", async ({
	page,
}) => {
	test.setTimeout(6 * 60_000);
	expect(await crmReady(), "the CRM runs before the test").toBe(true);
	// Warm the website's copies while the CRM is up (catalogue, address units), as a live site always has them.
	await page.goto("/");
	await page.evaluate(
		(id) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({ version: 1, lines: [{ variantId: id, quantity: 1 }] }),
			),
		variantId,
	);
	await page.goto("/dat-hang");
	await expect(
		page.getByRole("heading", { name: "Thông tin đặt hàng" }),
	).toBeVisible();
	// Shipping as a live site has seen it: asking the services also reads the CRM's carrier list, which carries the
	// shop's fallback fee (seed-web-fixture --web-carrier-fee). That remembered fee is what checkout offers while the CRM
	// is down (owner 05/12, option 1); with no fallback fee on, ordering stays blocked as before.
	await fillRecipient(page);
	await expect(page.getByRole("radio").first()).toBeVisible({
		timeout: 30_000,
	});
	// Feed mark a minute back (CRM and runner clocks are the same machine; the feed repeats, it never skips).
	const since = new Date(Date.now() - 60_000).toISOString();

	await stopCrm();
	// Products still show from the copy.
	await page.goto("/");
	await page.getByRole("link", { name: PRODUCT_NAME }).first().click();
	// A slow runner builds the product page from the copy in more than the default 5 s.
	await expect(
		page.getByRole("heading", { name: PRODUCT_NAME, level: 1 }),
	).toBeVisible({ timeout: 30_000 });
	// Order as a shopper does today: the result page is the same as with the CRM up.
	await page.goto("/dat-hang");
	await expect(
		page.getByRole("heading", { name: "Thông tin đặt hàng" }),
	).toBeVisible();
	await fillRecipient(page);
	// The one option is the shop's fallback fee (ticked); no other carrier can be quoted while the CRM is down.
	const carriers = page.getByRole("radio");
	await expect(carriers).toHaveCount(1, { timeout: 30_000 });
	await expect(carriers.first()).toBeChecked();
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).click();
	const orderedAt = Date.now();
	await expect(page).toHaveURL(/ket-qua-dat-hang/, { timeout: 60_000 });
	// Today's page for an order taken but not yet confirmed by the source: no "order again", no thanks yet.
	await expect(
		page.getByRole("heading", {
			name: /^(Đang tiếp nhận đơn|Kết quả vẫn đang được xác minh)$/,
		}),
	).toBeVisible({ timeout: 30_000 });
	await expect(
		page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
	).toHaveCount(0);
	const externalRef = await externalRefOf(page);

	await startCrm();
	expect(
		Date.now() - orderedAt,
		"CRM ready again within 80 s of the order (test setup, see the timing note at the top)",
	).toBeLessThan(80_000);
	// The queue resends by itself (30 s, then doubling): the CRM has the order within 2 minutes of being back.
	await expect
		.poll(
			async () =>
				(await crmGet(`/api/v1/web/orders/${encodeURIComponent(externalRef)}`))
					.status,
			{
				timeout: 120_000,
				intervals: [2_000],
			},
		)
		.toBe(200);
	const view = (await (
		await crmGet(`/api/v1/web/orders/${encodeURIComponent(externalRef)}`)
	).json()) as { externalRef: string; lines: unknown[] };
	expect(view.externalRef).toBe(externalRef);
	expect(view.lines).toHaveLength(1);
	// Exactly one order under that externalRef, also after more queue rounds would have had time to run.
	expect(await crmOrderIds(externalRef, since)).toHaveLength(1);
	await page.waitForTimeout(35_000);
	expect(await crmOrderIds(externalRef, since)).toHaveLength(1);
	// The shopper's result page now thanks them (the queue stored the CRM's answer on the intent).
	await expect(async () => {
		await page.reload();
		await expect(
			page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" }),
		).toBeVisible({ timeout: 5_000 });
	}).toPass({ timeout: 60_000 });
});

// [FS11] Flash sale paused while the CRM is down, ordinary items still queued, no queued order for a flash item:
// flash sale is the second round (waiting for the owner, plan QĐ2), FLASH_SALE_ENABLED=0 in this suite.
test.skip("CRM stops during a flash sale: the flash block says paused, ordinary items still order [FS11]", () => {});
