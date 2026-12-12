import { type APIRequestContext, expect, test } from "@playwright/test";
import { fixtureUuid } from "../../scripts/fixture-uuid";
import {
	crmBannersAdmin,
	crmStaff,
	waitForCrmContentCopy,
} from "../e2e/crm-staff";
import { onCrm } from "../e2e/fixture-ids";

// Owner 05/11: every discount campaign has its own link for staff to send to customers. It lists the campaign's
// models with the usual filters; before the start it says when (today's prices); after the end, or when staff pause
// it, it still opens and says it is over. Campaigns are made through the admin API like staff do, on two models no
// other promo spec uses, and removed again at the end.
// The server this project runs against (4177 in the promo suite).
const origin = () => test.info().project.use.baseURL as string;
const hour = 3600000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
type Saved = { id: string; revision: number; name: string };
const made: Saved[] = [];
const key = (id: string) => id.replace(/-/g, "").slice(0, 8);

async function admin(request: APIRequestContext) {
	const res = await request.post("/api/admin/login", {
		data: { email: "e2e-admin@elimaz.test", password: "e2e-admin-password-1" },
		headers: { Origin: origin() },
	});
	expect(res.status()).toBe(200);
}
async function post<T>(
	request: APIRequestContext,
	path: string,
	data: unknown,
) {
	const res = await request.post("/api/admin/" + path, {
		data,
		headers: { Origin: origin() },
	});
	expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
	return (await res.json()).data as T;
}
// On the CRM source web campaigns are the CRM's (Task 463; website admin: 410 moved_to_crm): staff make them in the
// console. Same steps as the admin: a draft, a preview of its prices, then switched on (and paused).
const crmTargets = (ids: string[]) =>
	ids.map((key) => fixtureUuid("product", key));
async function crmCampaign(
	input: {
		name: string;
		startsAt: string;
		endsAt: string;
		targetIds?: string[];
	},
	state?: "enabled" | "paused",
) {
	let c = await crmStaff<Saved>("POST", "/api/v1/web-campaigns", {
		scope: "products",
		percent: 15,
		allowCoupon: false,
		...input,
		targetIds: crmTargets(input.targetIds ?? ["test-pants", "test-skirt-long"]),
	});
	made.push(c);
	if (state) {
		const preview = await crmStaff<{
			revision: number;
			modelCount: number;
			variantCount: number;
		}>("POST", `/api/v1/web-campaigns/${c.id}/preview`, {
			revision: c.revision,
		});
		c = await crmStaff<Saved>("POST", `/api/v1/web-campaigns/${c.id}/state`, {
			revision: c.revision,
			state: "enabled",
			reason: "e2e campaign link",
			preview: {
				revision: preview.revision,
				modelCount: preview.modelCount,
				variantCount: preview.variantCount,
			},
		});
		if (state === "paused")
			c = await crmStaff<Saved>("POST", `/api/v1/web-campaigns/${c.id}/state`, {
				revision: c.revision,
				state: "paused",
				reason: "e2e campaign link",
			});
		made[made.length - 1] = c;
	}
	return c;
}
async function campaign(
	request: APIRequestContext,
	input: {
		name: string;
		startsAt: string;
		endsAt: string;
		targetIds?: string[];
	},
	state?: "enabled" | "paused",
) {
	if (onCrm) return crmCampaign(input, state);
	const body = {
		scope: "products",
		targetIds: ["test-pants", "test-skirt-long"],
		percent: 15,
		allowCoupon: false,
		...input,
	};
	let c = await post<Saved>(request, "campaigns/save", body);
	made.push(c);
	if (state) {
		const preview = await post<{ modelCount: number; variantCount: number }>(
			request,
			"campaigns/preview",
			body,
		);
		c = await post<Saved>(request, "campaigns/state", {
			id: c.id,
			revision: c.revision,
			state: "enabled",
			reason: "e2e campaign link",
			preview: {
				modelCount: preview.modelCount,
				variantCount: preview.variantCount,
			},
		});
		if (state === "paused")
			c = await post<Saved>(request, "campaigns/state", {
				id: c.id,
				revision: c.revision,
				state: "paused",
				reason: "e2e campaign link",
			});
		made[made.length - 1] = c;
	}
	return c;
}

let running: Saved, upcoming: Saved, ended: Saved, paused: Saved, draft: Saved;
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ request }) => {
	if (!onCrm) await admin(request);
	running = await campaign(
		request,
		{
			name: "Sale công sở 11.11",
			startsAt: iso(-hour),
			endsAt: iso(48 * hour),
		},
		"enabled",
	);
	upcoming = await campaign(
		request,
		{
			name: "Đồ ngủ 12.12",
			startsAt: iso(5 * 24 * hour),
			endsAt: iso(6 * 24 * hour),
			targetIds: ["test-pants"],
		},
		"enabled",
	);
	ended = await campaign(
		request,
		{
			name: "Black Friday",
			startsAt: iso(-48 * hour),
			endsAt: iso(-24 * hour),
		},
		"enabled",
	);
	paused = await campaign(
		request,
		{ name: "Tạm dừng thử", startsAt: iso(-hour), endsAt: iso(24 * hour) },
		"paused",
	);
	draft = await campaign(request, {
		name: "Bản nháp",
		startsAt: iso(-hour),
		endsAt: iso(24 * hour),
	});
	// The website reads the CRM's campaigns at most once a minute (crm/campaigns.ts).
	if (onCrm) await waitForCrmContentCopy();
});
test.afterAll(async ({ request }) => {
	if (onCrm) {
		for (const m of made) {
			let c = await crmStaff<Saved & { state: string }>(
				"GET",
				`/api/v1/web-campaigns/${m.id}`,
			).catch(() => null);
			if (!c) continue;
			if (c.state === "enabled")
				c = await crmStaff<Saved & { state: string }>(
					"POST",
					`/api/v1/web-campaigns/${c.id}/state`,
					{ revision: c.revision, state: "paused", reason: "e2e cleanup" },
				);
			await crmStaff("POST", `/api/v1/web-campaigns/${c.id}/delete`, {
				revision: c.revision,
				reason: "e2e cleanup",
			});
		}
		return;
	}
	await admin(request);
	for (const m of made) {
		const res = await request.get("/api/admin/campaigns/detail?id=" + m.id);
		if (res.status() !== 200) continue;
		let c = (await res.json()).data as Saved & { state: string };
		if (c.state === "enabled")
			c = {
				...(await post<Saved>(request, "campaigns/state", {
					id: c.id,
					revision: c.revision,
					state: "paused",
					reason: "e2e cleanup",
				})),
				state: "paused",
			};
		await post(request, "campaigns/delete", {
			id: c.id,
			revision: c.revision,
			reason: "e2e cleanup",
		});
	}
});

for (const width of [360, 390, 768, 1024, 1512, 1920]) {
	test(`running campaign page at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: width < 760 ? 844 : 767 });
		const errors: string[] = [];
		page.on("pageerror", (e) => errors.push(e.message));
		await page.goto(`/uu-dai/sale-cong-so-11-11-${key(running.id)}`);
		// Option C (owner 05/11): name, "−15%", time left, one dark button, photos beside (on top on phones).
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Sale công sở 11.11",
		);
		await expect(page.locator(".camp-hero .camp-tag")).toHaveText("−15%");
		await expect(
			page.getByRole("link", { name: "Xem 2 mẫu ưu đãi" }),
		).toBeVisible();
		await expect(page.locator(".camp-hero .eyebrow")).toHaveText(
			"Đang diễn ra · 2 mẫu",
		);
		await expect(page.locator(".camp-hero .offers-clock")).toHaveText(
			/^Kết thúc sau (\d+ ngày|\d{2} : \d{2} : \d{2})$/,
		);
		await expect(page.locator(".crumbs")).toContainText("Ưu đãi");
		await expect(page.locator(".list-h")).toContainText("2 sản phẩm");
		const cards = page.locator(".product-grid .money.sale");
		await expect(cards).toHaveCount(2);
		const pics = page.locator(".camp-hero .pics > div");
		await expect(pics).toHaveCount(2);
		const [pic, title] = await Promise.all([
			pics.first().boundingBox(),
			page.locator(".camp-hero h1").boundingBox(),
		]);
		// Phones: photos above the name; wider: beside it on the right.
		if (width < 760) expect(pic!.y + pic!.height).toBeLessThan(title!.y);
		else expect(pic!.x).toBeGreaterThan(title!.x + title!.width);
		// Tabs only for the campaign's categories, and they stay on the campaign's page.
		const tabs = page.locator(".category-tabs .chip");
		await expect(tabs).toHaveCount(3);
		// Laptops filter from the side column instead of the chips; either way the link stays on the campaign.
		const href = (await tabs.nth(1).getAttribute("href"))!;
		expect(href).toMatch(
			new RegExp(
				`^/uu-dai/sale-cong-so-11-11-${key(running.id)}\\?categoryId=`,
			),
		);
		if (await tabs.nth(1).isVisible()) await tabs.nth(1).click();
		else await page.goto(href);
		await expect(page).toHaveURL(new RegExp(href.replace("?", "\\?") + "$"));
		await expect(page.locator(".list-h")).toContainText("1 sản phẩm");
		await expect(page.locator(".camp-hero")).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		const buttons = await page
			.locator(".camp-hero .row2 > *")
			.evaluateAll((els) =>
				els.map((b) => [
					(b as HTMLElement).scrollWidth,
					(b as HTMLElement).clientWidth,
				]),
			);
		expect(buttons.every(([s, c]) => s <= c + 1)).toBe(true);
		expect(errors).toEqual([]);
	});
}

test("terms, share card and a renamed link", async ({ page }) => {
	await page.goto(`/uu-dai/ten-cu-${key(running.id)}?color=x`);
	await expect(page).toHaveURL(
		`${origin()}/uu-dai/sale-cong-so-11-11-${key(running.id)}?color=x`,
	);
	await page.goto(`/uu-dai/sale-cong-so-11-11-${key(running.id)}`);
	await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
		"content",
		"Sale công sở 11.11 · Giảm 15% · ELIMAZ",
	);
	await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
		"content",
		new RegExp(`/uu-dai/sale-cong-so-11-11-${key(running.id)}$`),
	);
	await expect(
		page.locator('meta[property="og:image"]').first(),
	).toHaveAttribute("content", /.+/);
	await page.getByRole("button", { name: "Điều kiện chương trình" }).click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.locator(".howto li")).toHaveCount(4);
	await expect(dialog).toContainText(
		"Giảm 15% cho các sản phẩm trong trang này.",
	);
	await expect(dialog).toContainText("Không cộng dồn mã giảm giá");
	await dialog.getByRole("button", { name: "Xem sản phẩm ưu đãi" }).click();
	await expect(dialog).toBeHidden();
});

for (const width of [390, 1512]) {
	test(`upcoming campaign shows the start and today's prices at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await page.goto(`/uu-dai/do-ngu-12-12-${key(upcoming.id)}`);
		await expect(page.locator(".camp-hero .eyebrow")).toHaveText(
			"Sắp diễn ra · 1 mẫu",
		);
		await expect(page.locator(".camp-hero .offers-clock")).toContainText(
			/Bắt đầu\s*\d{2}:\d{2} · \d{2}\/\d{2}/,
		);
		await expect(
			page.getByRole("link", { name: "Xem trước 1 mẫu ưu đãi" }),
		).toBeVisible();
		await expect(page.locator(".product-grid .money")).toHaveCount(1);
		// test-pants is also in the running campaign, so it shows that price; the 12.12 discount is not applied.
		await expect(page.locator(".product-grid .money.sale")).toHaveCount(1);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
	test(`ended and paused campaigns still open at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		for (const [c, slug] of [
			[ended, "black-friday"],
			[paused, "tam-dung-thu"],
		] as const) {
			await page.goto(`/uu-dai/${slug}-${key(c.id)}`);
			await expect(page.getByRole("heading", { level: 1 })).toHaveText(
				`Chương trình “${c.name}” đã kết thúc`,
			);
			await expect(
				page.getByRole("link", { name: "Xem ưu đãi đang có" }),
			).toHaveAttribute("href", "/uu-dai");
			await expect(
				page.getByRole("link", { name: "Xem hàng mới" }),
			).toBeVisible();
			await expect(page.locator(".product-grid")).toHaveCount(0);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
		}
	});
}

test("a draft or unknown campaign link is not found", async ({ page }) => {
	for (const path of [
		`/uu-dai/ban-nhap-${key(draft.id)}`,
		"/uu-dai/khong-co-00000000",
		"/uu-dai/khong-co-ma",
	]) {
		// Streamed pages answer 200 with the not-found screen once notFound() runs.
		await page.goto(path);
		await expect(
			page.getByText("Trang này không còn ở đây"),
			path,
		).toBeVisible();
		await expect(page.locator(".camp-hero")).toHaveCount(0);
	}
});

// Owner 12/11: a campaign banner's "Mua ngay" opened every product (/san-pham) when the campaign covered more than one
// category or product. It must open the campaign's own page, which lists only the models on sale.
test("home campaign banner button opens the campaign page", async ({
	page,
	request,
}) => {
	// On the CRM source banners are the CRM's too: saved in the console, shown once the website's copy is refreshed.
	const crm = onCrm ? await crmBannersAdmin() : null;
	if (!crm) await admin(request);
	const before = crm
		? crm.data
		: ((await (await request.get("/api/admin/banners")).json()).data as {
				revision: number;
				banners: unknown[];
			});
	const saveBanners = async (revision: number, banners: unknown[]) => {
		if (crm) {
			const r = await crm.save(revision, banners);
			expect(r.status).toBe(200);
			return { revision: r.revision };
		}
		return post<{ revision: number }>(request, "banners/save", {
			revision,
			banners,
		});
	};
	const saved = await saveBanners(before.revision, [
		{
			id: "7b2e3d4c-5f60-4b7c-9d8e-0f1a2b3c4d5e",
			enabled: true,
			kind: "campaign",
			campaignId: running.id,
			kicker: "",
			title: "",
			cta: "",
		},
	]);
	try {
		for (const width of [390, 1512]) {
			await page.setViewportSize({ width, height: width < 760 ? 844 : 767 });
			const button = page.locator(".hero2-cta").first();
			// On the CRM source the website's copy of the banners follows the CRM's change feed (up to ~15 s), so the home
			// shows the built-in banners until then: reload until the campaign banner is in.
			await expect
				.poll(
					async () => {
						await page.goto("/");
						return await button.getAttribute("href");
					},
					{ timeout: 60_000, intervals: [2_000] },
				)
				.toBe(`/uu-dai/sale-cong-so-11-11-${key(running.id)}`);
			await button.click();
			await expect(page).toHaveURL(
				new RegExp(`/uu-dai/sale-cong-so-11-11-${key(running.id)}$`),
			);
			await expect(page.locator(".product-grid .money.sale")).toHaveCount(2);
		}
	} finally {
		await saveBanners(saved.revision, before.banners);
	}
});
