import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "./app-origin";
import { crmLooksAdmin } from "./crm-staff";
import { onCrm } from "./fixture-ids";

// Owner 13/11 (chốt, mockup "link bộ phối"): every look saved in the admin has its own page, /bo-phoi/<occasion>-<8
// hex>, for staff to send to customers. It shows the home's look block alone; an old occasion name redirects; a look
// switched off the home still sells by its link (owner 13/11); one out of its dates says so; an unknown link is not found.
type AdminProduct = {
	id: string;
	inStock: boolean;
	categoryId: string;
	colors: { name: string; photos: { url: string }[] }[];
};
const ID = "5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d";
const KEY = "5d2c1b0a";
async function admin(page: Page) {
	if (onCrm) {
		// On the CRM source looks are the CRM's (website admin: 410 moved_to_crm): staff save them in the console, and
		// the website shows them once its copy is refreshed (crmLooksAdmin waits for that).
		const crm = await crmLooksAdmin();
		return {
			data: crm.data as {
				revision: number;
				looks: unknown[];
				products: AdminProduct[];
			},
			save: async (revision: number, looks: unknown[]) => {
				const r = await crm.save(revision, looks);
				expect(r.status).toBe(200);
				return r.revision;
			},
			/** A save the rules refuse: the CRM answers 422 (the website admin 400). */
			refused: async (revision: number, looks: unknown[]) =>
				(await crm.save(revision, looks)).status,
		};
	}
	const post = (url: string, data: unknown) =>
		page.request.post(url, { data, headers: { Origin: appOrigin() } });
	expect(
		(
			await post("/api/admin/login", {
				email: "e2e-admin@elimaz.test",
				password: "e2e-admin-password-1",
			})
		).status(),
	).toBe(200);
	const data = (await (await page.request.get("/api/admin/looks")).json())
		.data as { revision: number; looks: unknown[]; products: AdminProduct[] };
	return {
		data,
		save: async (revision: number, looks: unknown[]) => {
			const res = await post("/api/admin/looks/save", { revision, looks });
			expect(res.status(), await res.text()).toBe(200);
			return (await res.json()).data.revision as number;
		},
		refused: async (revision: number, looks: unknown[]) =>
			(
				await page.request.post("/api/admin/looks/save", {
					data: { revision, looks },
					headers: { Origin: appOrigin() },
				})
			).status(),
	};
}

test("a look's own page: shown, renamed, off the home, ended, unknown", async ({
	page,
}) => {
	const { data, save, refused } = await admin(page);
	const usable = data.products.filter(
		(p) => p.inStock && p.colors.some((c) => c.photos.length),
	);
	const [top, bottom] = [
		usable[0],
		usable.find((p) => p.categoryId !== usable[0].categoryId) ?? usable[1],
	];
	const color = (p: AdminProduct) =>
		p.colors.find((c) => c.photos.length) as AdminProduct["colors"][number];
	const look = {
		id: ID,
		enabled: true,
		name: "Đi làm ngày thường",
		title: "",
		items: [
			{ productId: top.id, color: color(top).name, x: 50, y: 32 },
			{ productId: bottom.id, color: color(bottom).name, x: 48, y: 66 },
		],
		photo: color(bottom).photos[0].url,
		categoryIds: [],
	};
	let revision = await save(data.revision, [look]);
	try {
		const path = `/bo-phoi/di-lam-ngay-thuong-${KEY}`;
		for (const [width, height] of [
			[360, 780],
			[390, 844],
			[1512, 767],
		]) {
			await page.setViewportSize({ width, height });
			await page.goto(path);
			await expect(page.getByRole("heading", { level: 1 })).toHaveText(
				"Mặc gì cho đi làm ngày thường?",
			);
			await expect(page.locator(".crumbs")).toContainText("Bộ phối");
			await expect(page.locator(".crumbs")).toContainText("Đi làm ngày thường");
			await expect(page.locator(".la-pieces > li")).toHaveCount(2);
			await expect(
				page.getByRole("button", { name: /Thêm cả bộ/ }),
			).toBeVisible();
			await expect(
				page.getByRole("button", { name: "Mua ngay" }),
			).toBeVisible();
			// One look: no row of other occasions.
			await expect(page.locator(".la-occ")).toHaveCount(0);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			).toBe(true);
		}
		// The share card carries the look's photo.
		await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
			"content",
			/./,
		);
		// A link sent before staff renamed the occasion still opens, on the new name.
		await page.goto(`/bo-phoi/ten-cu-${KEY}`);
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		// Owner 13/11: switched off = not on the home, but its link still sells the look.
		revision = await save(revision, [{ ...look, enabled: false }]);
		await page.goto(path);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Mặc gì cho đi làm ngày thường?",
		);
		await expect(page.locator(".la-pieces > li")).toHaveCount(2);
		await page.goto("/");
		await expect(page.locator("#hom-nay-mac-gi")).toHaveCount(0);
		// Out of its dates: the link opens and says the look is not available.
		revision = await save(revision, [
			{
				...look,
				enabled: false,
				endsAt: new Date(Date.now() - 3600000).toISOString(),
			},
		]);
		// On the CRM source the website's copy of the looks follows the CRM with a delay (cache + change feed), so reload
		// until the page says the look is out of its dates.
		await expect
			.poll(
				async () => {
					await page.goto(path);
					return await page.getByRole("heading", { level: 1 }).innerText();
				},
				{ timeout: 150_000, intervals: [3_000] },
			)
			.toContain("tạm hết");
		await expect(
			page.getByRole("link", { name: "Xem bộ phối khác" }),
		).toHaveAttribute("href", "/#hom-nay-mac-gi");
		// Owner 13/11: any number of looks, at most six switched on for the home.
		const extra = Array.from({ length: 9 }, (_, i) => ({
			...look,
			// Each look its own link key (the first 8 hex): the CRM refuses two looks with one link.
			id: `6e3d2c${(16 + i).toString(16)}-9e8f-4a7b-8c6d-${String(i + 1).padStart(12, "0")}`,
			name: "Đi làm",
			enabled: i < 6,
			endsAt: undefined,
		}));
		revision = await save(revision, [{ ...look, enabled: false }, ...extra]);
		// Seven on the home: refused (website admin 400, CRM 422), nothing saved.
		expect(
			await refused(
				revision,
				[{ ...look, enabled: false }, ...extra].map((l, i) =>
					i === 7 ? { ...l, enabled: true } : l,
				),
			),
		).toBe(onCrm ? 422 : 400);
		// A link no look matches is not found (streamed pages answer 200 with the not-found screen).
		for (const missing of [
			"/bo-phoi/khong-co-12345678",
			"/bo-phoi/khong-co-ma",
		]) {
			await page.goto(missing);
			await expect(
				page.getByText("Trang này không còn ở đây"),
				missing,
			).toBeVisible();
			await expect(page.locator(".la-pieces")).toHaveCount(0);
		}
	} finally {
		await save(revision, data.looks);
	}
});
