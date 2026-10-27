import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
	ADMIN_COOKIE,
	hashPassword,
	issueSession,
} from "../src/server/admin/auth";
import { createAdminHandler } from "../src/server/admin/http";
import { setHidden } from "../src/server/admin/store";

afterEach(() => vi.unstubAllEnvs());
it("protects campaign endpoints, validates targets and previews beyond the first catalog page", async () => {
	const dataDir = mkdtempSync(join(tmpdir(), "admin-campaign-"));
	const origin = "http://localhost";
	const products = Array.from({ length: 151 }, (_, i) => ({
		id: `p${i}`,
		slug: `p${i}`,
		name: `Product ${i}`,
		code: `C${i}`,
		categoryId: "cat",
		galleryByColor: { red: [{ url: "https://image.test/a.jpg", alt: "" }] },
		variants: [{ id: `v${i}`, unitPrice: 1000 }],
	}));
	const handle = createAdminHandler({
		dataDir,
		origin,
		mode: "fixture",
		products: () => products.slice(0, 100),
		campaignCatalog: () => products,
	});
	vi.stubEnv("ADMIN_ACCOUNTS", `staff:${hashPassword("password-long-123")}`);
	const cookie = `${ADMIN_COOKIE}=${issueSession(dataDir, "staff")}`;
	const call = (path: string, input?: unknown, auth = true, from = origin) =>
		handle(
			new Request(`${origin}/api/admin/${path}`, {
				method: input ? "POST" : "GET",
				headers: {
					origin: from,
					cookie: auth ? cookie : "",
					"content-type": "application/json",
				},
				body: input ? JSON.stringify(input) : undefined,
			}),
			path.split("?")[0].split("/"),
		);
	expect((await call("campaigns", undefined, false)).status).toBe(401);
	expect((await call("campaigns")).status).toBe(404);
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const input = {
		name: "Sale",
		scope: "products",
		targetIds: ["p150"],
		percent: 10,
		startsAt: "2026-11-01T00:00:00Z",
		endsAt: "2026-11-02T00:00:00Z",
		allowCoupon: false,
	};
	expect(
		(await call("campaigns/save", input, true, "http://wrong")).status,
	).toBe(403);
	expect(
		(await (await call("campaigns/preview", input)).json()).data,
	).toMatchObject({
		modelCount: 1,
		variantCount: 1,
		samples: [{ id: "p150", salePrice: 900 }],
	});
	expect(
		(await call("campaigns/save", { ...input, targetIds: ["missing"] })).status,
	).toBe(400);
	const saved = await (await call("campaigns/save", input)).json();
	expect(saved.data.state).toBe("draft");
	const status = await call("status");
	expect(status.status).toBe(200);
	expect((await status.json()).data.reviewQueue).toEqual([]);
	const audits = await (await call("audit")).json();
	expect(audits.data[0]).toMatchObject({
		actor: "staff",
		action: "campaign.save",
		detail: { after: { id: saved.data.id } },
	});
	expect(
		(
			await call("campaigns/state", {
				id: saved.data.id,
				revision: 0,
				state: "enabled",
				reason: "Approved",
			})
		).status,
	).toBe(409);
	const removed = products.pop()!;
	expect(
		(
			await call("campaigns/state", {
				id: saved.data.id,
				revision: saved.data.revision,
				state: "enabled",
				reason: "approved",
			})
		).status,
	).toBe(400);
	products.push(removed);
	// M5 (review 27/10): enabling needs the preview staff saw, and a percentage under the cap.
	const enable = (preview?: object) =>
		call("campaigns/state", {
			id: saved.data.id,
			revision: saved.data.revision,
			state: "enabled",
			reason: "approved",
			...(preview ? { preview } : {}),
		});
	expect((await (await enable()).json()).error.code).toBe("PREVIEW_REQUIRED");
	expect((await enable({ modelCount: 2, variantCount: 2 })).status).toBe(409);
	expect((await call("campaigns/save", { ...input, percent: 51 })).status).toBe(
		400,
	);
	vi.stubEnv("PROMO_CAMPAIGN_MAX_PERCENT", "70");
	expect(
		(await call("campaigns/preview", { ...input, percent: 70 })).status,
	).toBe(200);
	vi.stubEnv("PROMO_CAMPAIGN_MAX_PERCENT", "");
	const enabled = await enable({ modelCount: 1, variantCount: 1 });
	expect(enabled.status).toBe(200);
	expect((await enabled.json()).data.state).toBe("enabled");
	const search = await (
		await call("campaign-targets?kind=products&q=C150")
	).json();
	expect(search.data.items).toEqual([
		{
			id: "p150",
			name: "Product 150",
			code: "C150",
			imageUrl: "https://image.test/a.jpg",
		},
	]);
	expect(
		(await (await call("campaign-targets?kind=categories")).json()).data.items,
	).toEqual([{ id: "cat", name: "cat" }]);
	expect((await (await call("products")).json()).data[0].imageUrl).toBe(
		"https://image.test/a.jpg",
	);
	const page = await (await call("campaign-targets?kind=products")).json();
	expect(page.data.items).toHaveLength(30);
	expect(page.data.next).toBe("30");
	expect((await call("campaign-targets?kind=products&cursor=bad")).status).toBe(
		400,
	);
	setHidden(dataDir, "staff", "p150", true, "test hidden");
	const hidden = (await (await call("products")).json()).data.find(
		(p: { slug: string }) => p.slug === "p150",
	);
	expect(hidden).toMatchObject({
		name: "Product 150",
		code: "C150",
		imageUrl: "https://image.test/a.jpg",
		hidden: true,
	});
	products[0].galleryByColor.red[0].url = "/media/fixture.jpg";
	expect(
		(await (await call("products")).json()).data.find(
			(p: { slug: string }) => p.slug === "p0",
		).imageUrl,
	).toBe(`${origin}/media/fixture.jpg`);
	expect(
		(await call("campaigns/save", { ...input, name: "a".repeat(5000) })).status,
	).toBe(400);
});
