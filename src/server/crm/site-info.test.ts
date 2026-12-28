// Website settings from the CRM (plan WS-4) against the CRM stand-in: copy, ETag, outage, and the commerce read.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { createCommerce } from "../commerce/service";
import { createCrmClient } from "./client";
import { CONTENT_EVERY_MS, CONTENT_RETRY_MS } from "./content";
import { createCrmSiteInfo } from "./site-info";
import { resetCrmRuntimes } from "./source";
import { createCrmStore } from "./store";

describe("webSite copy", () => {
	let crm: FakeCrm;
	let dir: string;
	let clock: number;
	const make = () =>
		createCrmSiteInfo({
			client: createCrmClient({
				baseUrl: crm.url,
				serviceKey: crm.serviceKey,
				timeoutMs: 400,
			}),
			store: createCrmStore(dir),
			now: () => clock,
		});
	const asked = () => crm.requests.filter((r) => r.operation === "webSite");
	beforeEach(async () => {
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-site-"));
		clock = Date.now();
		vi.spyOn(console, "error").mockImplementation(() => undefined);
	});
	afterEach(async () => {
		resetCrmRuntimes();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
		vi.restoreAllMocks();
	});

	it("null before the first answer, then the CRM's values, asked again only after 60 s and with the ETag", async () => {
		crm.state.webSite = { household: true, hotline: "0900 000 002" };
		const site = make();
		expect(site.info()).toBeNull();
		await site.tick();
		expect(site.info()).toEqual(crm.state.webSite);
		clock += CONTENT_EVERY_MS - 1;
		await site.tick();
		expect(asked()).toHaveLength(1);
		clock += 1;
		await site.tick();
		expect(asked()).toHaveLength(2);
		expect(asked()[1].headers["if-none-match"]).toBeTruthy();
		expect(site.info()).toEqual(crm.state.webSite);
		crm.state.webSite = { household: true };
		clock += CONTENT_EVERY_MS;
		await site.tick();
		expect(site.info()).toEqual({ household: true });
	});

	it("CRM down: the copy stays, also for a new process, and it waits 15 s before asking again", async () => {
		crm.state.webSite = { household: false, email: "thu@elimaz.test" };
		await make().tick();
		crm.down();
		clock += CONTENT_EVERY_MS;
		const site = make();
		await site.tick();
		expect(site.info()?.email).toBe("thu@elimaz.test");
		crm.up();
		crm.state.webSite = { household: false, email: "moi@elimaz.test" };
		clock += CONTENT_RETRY_MS - 1;
		await site.tick();
		expect(site.info()?.email).toBe("thu@elimaz.test");
		clock += 1;
		await site.tick();
		expect(site.info()?.email).toBe("moi@elimaz.test");
	});

	it("the commerce service reads the same copy", async () => {
		crm.state.webSite = { household: false, supportHours: "8:00–21:00" };
		await make().tick();
		const api = createCommerce({
			mode: "crm",
			deployment: "live",
			origin: "https://elimaz.com.vn",
			dataDir: dir,
			crm: { apiUrl: crm.url, serviceKey: crm.serviceKey },
			crmBackground: false,
			freeShipThreshold: null,
			notify: () => undefined,
		});
		expect(api.siteInfo()?.supportHours).toBe("8:00–21:00");
	});
});
