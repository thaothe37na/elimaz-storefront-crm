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
import { saveCampaign, setCampaignState } from "../src/server/campaigns/store";

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	vi.useRealTimers();
});
function setup() {
	const dataDir = mkdtempSync(join(tmpdir(), "admin-pages-"));
	const origin = "http://localhost";
	vi.stubEnv("ADMIN_ACCOUNTS", `staff:${hashPassword("long-test-password")}`);
	const cookie = `${ADMIN_COOKIE}=${issueSession(dataDir, "staff")}`;
	const products = Array.from({ length: 151 }, (_, i) => ({
		id: `p${i}`,
		slug: `product-${i}`,
		name: i === 150 ? "Đầm cuối danh sách" : `Product ${i}`,
		code: `C${i}`,
		categoryId: "c",
		variants: [{ id: `v${i}`, unitPrice: 1000 }],
		galleryByColor: { a: [{ url: "/media/product.jpg", alt: "" }] },
	}));
	const handle = createAdminHandler({
		dataDir,
		origin,
		mode: "fixture",
		products: () => products.slice(0, 100),
		campaignCatalog: () => products,
	});
	const call = (path: string) =>
		handle(
			new Request(`${origin}/api/admin/${path}`, { headers: { cookie } }),
			path.split("?")[0].split("/"),
		);
	return { dataDir, products, call };
}
it("paginates and filters all campaigns with stable ordering, derived status and clamped pages", async () => {
	const { dataDir, call } = setup();
	vi.stubEnv("PROMO_CAMPAIGNS_ENABLED", "1");
	const now = Date.parse("2026-10-27T06:00:00Z");
	vi.spyOn(Date, "now").mockReturnValue(now);
	const campaigns = [];
	for (let i = 0; i < 61; i++) {
		const c = saveCampaign(
			dataDir,
			{
				name: i === 60 ? "Ưu đãi Đầm" : `Sale ${i}`,
				scope: "all",
				targetIds: [],
				percent: 10,
				startsAt: "2026-10-26T00:00:00Z",
				endsAt: "2026-10-28T00:00:00Z",
				allowCoupon: false,
			},
			"staff",
		);
		campaigns.push(c);
	}
	setCampaignState(
		dataDir,
		{
			id: campaigns[60].id,
			revision: campaigns[60].revision,
			state: "enabled",
			reason: "approved",
		},
		"staff",
	);
	expect(
		(await (await call(`campaigns/detail?id=${campaigns[60].id}`)).json()).data
			.id,
	).toBe(campaigns[60].id);
	expect(
		(
			await call(
				`campaigns/detail?id=${campaigns[60].id}&id=${campaigns[60].id}`,
			)
		).status,
	).toBe(400);
	const first = await (await call("campaigns")).json();
	expect(first.data).toMatchObject({ total: 61, page: 1, pageSize: 20 });
	expect(first.data.items).toHaveLength(20);
	const filtered = await (
		await call("campaigns?q=uu%20dai%20dam&status=active&page=99&pageSize=10")
	).json();
	expect(filtered.data).toMatchObject({ total: 1, page: 1, pageSize: 10 });
	expect(filtered.data.items[0].id).toBe(campaigns[60].id);
	const sourceStatus = (
		startsAt: string,
		endsAt: string,
		state: "enabled" | "paused",
	) => {
		const c = saveCampaign(
			dataDir,
			{
				name: "Time state",
				scope: "all",
				targetIds: [],
				percent: 10,
				startsAt,
				endsAt,
				allowCoupon: false,
			},
			"staff",
		);
		return setCampaignState(
			dataDir,
			{ id: c.id, revision: c.revision, state, reason: "testing states" },
			"staff",
		);
	};
	const scheduled = sourceStatus(
		"2026-10-28T00:00:00Z",
		"2026-10-29T00:00:00Z",
		"enabled",
	);
	const ended = sourceStatus(
		"2026-10-25T00:00:00Z",
		"2026-10-26T00:00:00Z",
		"enabled",
	);
	const paused = sourceStatus(
		"2026-10-26T00:00:00Z",
		"2026-10-28T00:00:00Z",
		"paused",
	);
	for (const [status, id] of [
		["scheduled", scheduled.id],
		["ended", ended.id],
		["paused", paused.id],
	]) {
		const response = await (await call(`campaigns?status=${status}`)).json();
		expect(response.data.total).toBe(1);
		expect(response.data.items[0].id).toBe(id);
	}
	const empty = await (await call("campaigns?q=missing&page=999")).json();
	expect(empty.data).toMatchObject({ items: [], total: 0, page: 1 });
	expect(
		(await call("campaigns/detail?id=00000000-0000-4000-8000-000000000000"))
			.status,
	).toBe(404);
	expect((await call("campaigns/detail?id=bad")).status).toBe(400);
	const last = await (
		await call("campaigns?status=draft&page=999&pageSize=50")
	).json();
	expect(last.data).toMatchObject({ total: 60, page: 2, pageSize: 50 });
	expect(last.data.items).toHaveLength(10);
	const all = await (await call("campaigns?pageSize=50")).json();
	const next = await (await call("campaigns?pageSize=50&page=2")).json();
	expect(
		new Set(
			[...all.data.items, ...next.data.items].map((c: { id: string }) => c.id),
		).size,
	).toBe(64);
	for (const query of [
		"page=0",
		"page=1.5",
		"page=-1",
		"pageSize=100",
		"page=1&page=2",
		"q=a&q=b",
		"unknown=x",
		"status=enabled",
	])
		expect((await call(`campaigns?${query}`)).status).toBe(400);
	vi.restoreAllMocks();
});
it("paginates full product source including hidden metadata independently from campaigns and preserves legacy array", async () => {
	const { dataDir, call } = setup();
	setHidden(dataDir, "staff", "product-150", true, "Ẩn để kiểm tra");
	const filtered = await (
		await call("product-list?q=dam&visibility=hidden&page=90&pageSize=10")
	).json();
	expect(filtered.data).toMatchObject({
		total: 1,
		page: 1,
		pageSize: 10,
		items: [
			{
				slug: "product-150",
				name: "Đầm cuối danh sách",
				code: "C150",
				hidden: true,
				reason: "Ẩn để kiểm tra",
				imageUrl: "http://localhost/media/product.jpg",
			},
		],
	});
	const visible = await (
		await call("product-list?visibility=visible&page=99&pageSize=50")
	).json();
	expect(visible.data).toMatchObject({ total: 150, page: 3, pageSize: 50 });
	expect(visible.data.items).toHaveLength(50);
	const all = await (await call("product-list")).json();
	expect(all.data.total).toBe(151);
	expect(all.data.items).toHaveLength(20);
	const legacy = await (await call("products")).json();
	expect(Array.isArray(legacy.data)).toBe(true);
	expect(legacy.data).toHaveLength(101);
	for (const query of [
		"visibility=bad",
		"page=0",
		"pageSize=15",
		"pageSize=10&pageSize=20",
		"oops=1",
	])
		expect((await call(`product-list?${query}`)).status).toBe(400);
});
