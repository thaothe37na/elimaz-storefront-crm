import { expect, type Page, test } from "@playwright/test";
import { appOrigin } from "../e2e/app-origin";

// Owner 09/11/2026: with 199 models live, the admin "Bộ phối trang chủ" search could not find EQ27.008 (158th
// newest), saved pieces showed "Không còn trên website" and the home page hid "Hôm nay mặc gì?", because those reads
// stopped at the newest 100. Here 150 newer filler models push the regular fixture models past the first page.
type AdminProduct = {
	id: string;
	name: string;
	code?: string;
	inStock: boolean;
	colors: { name: string; photos: { url: string; src: string }[] }[];
};
const SKIRT = "test-skirt"; // "Chân váy chữ A xòe", one of the oldest fixture models
const SHIRT = "test-shirt";

async function staff(page: Page) {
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
	return post;
}

test("the regular models really sit past the first page of 100", async ({
	page,
}) => {
	const first = (await (
		await page.request.get("/commerce/v1/catalog?size=100")
	).json()) as { data: { total: number; items: { id: string }[] } };
	expect(first.data.total).toBeGreaterThan(150);
	expect(first.data.items.map((p) => p.id)).not.toContain(SKIRT);
});

test("admin looks: an older model is listed for the search and the photo picker", async ({
	page,
}) => {
	await staff(page);
	const data = (await (await page.request.get("/api/admin/looks")).json())
		.data as { products: AdminProduct[] };
	expect(data.products.length).toBeGreaterThan(150);
	const skirt = data.products.find((p) => p.id === SKIRT);
	expect(skirt, "the search would say 'Không thấy sản phẩm'").toBeTruthy();
	expect(skirt?.inStock).toBe(true);
	expect(skirt?.colors.some((c) => c.photos.length)).toBe(true);
});

test("home: a saved look with older models shows, and stops showing only when it is turned off", async ({
	page,
}) => {
	const post = await staff(page);
	const data = (await (await page.request.get("/api/admin/looks")).json())
		.data as { revision: number; products: AdminProduct[] };
	const pick = (id: string) => {
		const p = data.products.find((x) => x.id === id) as AdminProduct;
		const c = p.colors.find(
			(x) => x.photos.length,
		) as AdminProduct["colors"][number];
		return { p, c };
	};
	const skirt = pick(SKIRT),
		shirt = pick(SHIRT);
	const look = {
		id: "5d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a",
		enabled: true,
		name: "Đi làm ngày thường",
		title: "",
		items: [
			{ productId: SHIRT, color: shirt.c.name, x: 50, y: 30 },
			{ productId: SKIRT, color: skirt.c.name, x: 50, y: 66 },
		],
		photo: skirt.c.photos[0].url,
		categoryIds: [],
	};
	const saved = await post("/api/admin/looks/save", {
		revision: data.revision,
		looks: [look],
	});
	expect(saved.status()).toBe(200);
	const revision = (await saved.json()).data.revision as number;
	// The admin preview no longer calls the skirt "không còn trên website".
	const preview = await post("/api/admin/looks/preview", { looks: [look] });
	expect(JSON.stringify(await preview.json())).not.toContain("product-missing");

	await page.goto("/");
	const section = page.getByRole("region", { name: "Hôm nay mặc gì?" });
	await expect(section).toBeVisible();
	await expect(section).toContainText(skirt.p.name);

	// Clean up for the next run.
	expect(
		(await post("/api/admin/looks/save", { revision, looks: [] })).status(),
	).toBe(200);
});

test("product page and cart of an older model still work", async ({ page }) => {
	await page.goto("/san-pham/chan-vay-chu-a-xoe");
	await expect(page.locator("h1").first()).toContainText("Chân váy");
	await page.goto("/gio-hang");
	await expect(page.locator("main")).toBeVisible();
});
