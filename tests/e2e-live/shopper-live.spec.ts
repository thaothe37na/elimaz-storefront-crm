// Test mua sắm như khách thật trên web mới (web.elimaz.com.vn) với CRM thử (crm.elimaz.com.vn) và 15 mẫu bán chạy
// lấy từ Nhanh (chủ shop 15–16/12). Chạy: playwright.live.config.ts (đọc đầu tệp đó). Mỗi đơn test tạo ra được kiểm
// trên CRM (mã, món, tiền, tồn giữ) rồi hủy ở cuối để trả tồn; giá, trạng thái sửa trên CRM được trả lại ngay trong ca.
import { expect, type Page, test } from "@playwright/test";
import { crm, type CrmOrder, type CrmProduct } from "./crm-api";

const SKIRT = "ECV26.001"; // Chân váy công sở dáng dài cạp cao 3 đĩa (mẫu bán chạy, 2 màu × 4 size)
const SHIRT = "EA27.007"; // Sơ mi dài tay sợi tre nữ (mẫu bán chạy nhất 30 ngày)
const PHONE = "0900111222"; // số thử; tên khách ghi rõ là đơn thử
const made: string[] = []; // mã đơn test đã tạo, hủy ở afterAll

const vnd = (n: number) => `${new Intl.NumberFormat("vi-VN").format(n)}`;
/** Giá như web hiện: "449.000 ₫" (dấu đồng có thể là đ hay ₫, có hay không dấu cách). */
const money = (n: number) => new RegExp(`${vnd(n).replace(/\./gu, "\\.")}\\s*[đ₫]`, "u");
const lines = (s: string) =>
	s
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);

async function productUrl(page: Page, name: string): Promise<string> {
	await page.goto("/san-pham");
	const link = page.locator(`a[href^="/san-pham/"]`, { hasText: name }).first();
	const href = await link.getAttribute("href");
	if (!href) throw new Error(`web không có link mẫu ${name}`);
	return href.split("?")[0] ?? href;
}

/** Màu, size đầu tiên còn bán được (theo CRM) của một mẫu. */
async function sellable(p: CrmProduct, min = 1) {
	for (const v of p.variants.filter((x) => x.status === "active")) {
		if ((await crm.available(v.id, p.code)) >= min) return v;
	}
	throw new Error(`${p.code} không còn biến thể nào có ≥ ${min} cái`);
}

/** Giỏ có đúng một biến thể (mã crm-…), như giỏ khách đã thêm từ trước. */
async function cartWith(page: Page, variantId: string, quantity: number) {
	await page.goto("/");
	await page.evaluate(
		([id, q]) => localStorage.setItem("elimaz-cart-v1", JSON.stringify({ version: 1, lines: [{ variantId: id, quantity: q }] })),
		[`crm-${variantId}`, quantity] as const,
	);
}

const colorLabel = (c: string) => c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();

async function addToCart(page: Page, url: string, color: string, size: string, qty = 1) {
	await page.goto(url);
	const colorBtn = page.getByRole("button", { name: new RegExp(`^Chọn màu ${color}$`, "iu") });
	if (await colorBtn.count()) await colorBtn.first().click();
	await page.getByRole("button", { name: `Chọn size ${size}`, exact: true }).click();
	for (let i = 1; i < qty; i++)
		await page.locator('button[aria-label="Tăng số lượng"] >> visible=true').first().click();
	await page.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true }).first().click();
	await expect(page.getByRole("status", { name: "Đã thêm vào giỏ hàng" })).toBeVisible();
}

async function fillRecipient(page: Page): Promise<void> {
	const name = "Khách thử mua sắm (đơn test, tự hủy)";
	await page.getByLabel("Họ và tên", { exact: true }).fill(name);
	await page.getByLabel("Số điện thoại", { exact: true }).fill(PHONE);
	await page.getByLabel("Số nhà, tên đường", { exact: true }).fill("Số 1 đường Thử Nghiệm");
	await page.getByRole("button", { name: "Tỉnh / thành phố", exact: true }).click();
	await page.getByRole("option", { name: "Hà Nội", exact: true }).click();
	await page.getByRole("option").first().click();
}

/**
 * Đặt hàng; trả mã đơn khách thấy (dòng "Đơn … đã được tiếp nhận", là mã CRM) và đơn CRM tương ứng. CRM nhận khách theo SĐT (tên khách cũ
 * giữ nguyên) nên đơn CRM là đơn mới của SĐT thử, chưa có trước lúc bấm (test chạy một luồng).
 */
async function placeOrder(page: Page): Promise<{ ref: string; order: CrmOrder }> {
	const before = new Set(await crm.orderCodesOfPhone(PHONE));
	const carrier = page.getByRole("radio").first();
	await carrier.check();
	await page.getByRole("button", { name: "Đặt hàng", exact: true }).first().click();
	await expect(page).toHaveURL(/ket-qua-dat-hang/, { timeout: 30_000 });
	await expect(page.getByRole("heading", { name: "Cảm ơn bạn đã chọn ELIMAZ" })).toBeVisible();
	let o: CrmOrder | null = null;
	await expect
		.poll(
			async () => {
				const fresh = (await crm.orderCodesOfPhone(PHONE)).filter((c) => !before.has(c));
				o = fresh.length === 1 ? await crm.findOrder(fresh[0] ?? "") : null;
				return o !== null;
			},
			{ timeout: 30_000, message: "CRM có đúng một đơn mới của SĐT thử" },
		)
		.toBe(true);
	if (o === null) throw new Error("không có đơn");
	const code = (o as CrmOrder).code;
	made.push(code);
	// Chủ shop 16/12: khách thấy đúng mã đơn CRM, mã ngẫu nhiên DH + 8 số (Task 693), không phải mã dài ELIMAZ-….
	await expect(page.locator("p", { hasText: "đã được tiếp nhận" }).locator("b").first()).toHaveText(code);
	expect.soft(code, "mã ngẫu nhiên DH + 8 số (CRM Task 693)").toMatch(/^DH\d{8}$/);
	return { ref: code, order: o };
}

test.afterAll(async () => {
	for (const code of made) {
		const o = await crm.findOrder(code);
		if (o && o.status !== "cancelled") await crm.cancelOrder(o).catch((e) => console.log("không hủy được", code, e));
	}
});

test.describe("đi dạo, tìm hàng", () => {
	test("trang chủ hiện hàng thật có ảnh, menu danh mục từ CRM; không hiện mẫu ngừng bán", async ({ page }) => {
		await page.goto("/");
		await expect(page.getByRole("link", { name: /SƠ MI NỮ|Sơ mi nữ/u }).first()).toBeVisible();
		await page.goto("/san-pham");
		await expect(page.locator("text=/^15 sản phẩm$/ >> visible=true").first()).toBeVisible();
		await expect(page.getByText(/Váy thử SPXT|Bộ đồ ngủ cao cấp/u)).toHaveCount(0);
		const cards = page.locator(`a[href^="/san-pham/"] img`);
		await expect.poll(() => cards.count()).toBeGreaterThan(8);
		await expect(page.locator(".no-image").first()).toBeHidden();
	});

	test("tìm 'sơ mi' ra sơ mi; tìm chữ vô nghĩa báo không có kết quả", async ({ page }) => {
		await page.goto("/tim-kiem?q=" + encodeURIComponent("sơ mi"));
		await expect(page.locator(`a[href^="/san-pham/"]`, { hasText: /sơ mi/iu }).first()).toBeVisible();
		await page.goto("/tim-kiem?q=" + encodeURIComponent("zzqxkhongco"));
		await expect(page.getByText("Chưa tìm thấy sản phẩm").first()).toBeVisible();
	});

	test("trang sản phẩm đúng dữ liệu CRM: tên, giá, màu, size, mô tả từng dòng", async ({ page }) => {
		const p = await crm.findProduct(SKIRT);
		const url = await productUrl(page, "CHÂN VÁY CÔNG SỞ DÁNG DÀI");
		await page.goto(url);
		await expect(page.getByRole("heading", { level: 1 })).toContainText(/CHÂN VÁY CÔNG SỞ DÁNG DÀI/iu);
		const v = p.variants.find((x) => x.status === "active");
		if (!v) throw new Error("không có biến thể đang bán");
		// Web đọc giá qua bản sao (đổi giá trên CRM tới web trong 1–2 phút): chờ tới 2 phút.
		await expect
			.poll(
				async () => {
					await page.goto(url);
					return page.locator("body").innerText();
				},
				{ timeout: 120_000, intervals: [10_000] },
			)
			.toMatch(money(v.price));
		for (const s of new Set(p.variants.filter((x) => x.status === "active").map((x) => x.size)))
			await expect(page.getByRole("button", { name: `Chọn size ${s}`, exact: true })).toBeVisible();
		const body = await page.locator("body").innerText();
		for (const l of lines(p.description).slice(0, 3)) expect(body).toContain(l);
		expect(body).not.toMatch(/<\/?(p|span|strong)>|&amp;/u);
	});

	test("mẫu không có → trang 'không còn ở đây' có đường về, noindex", async ({ page }) => {
		// Mã trạng thái là 200 (Next.js gửi trang theo luồng khi có loading.tsx) nên kiểm noindex để Google không lập chỉ mục.
		await page.goto("/san-pham/khong-co-mau-nay-zz999");
		await expect(page.getByText("Trang này không còn ở đây")).toBeVisible();
		expect(await page.locator('meta[name="robots"]').evaluateAll((m) => m.map((x) => x.getAttribute("content")))).toContain(
			"noindex",
		);
		await expect(page.getByRole("link", { name: "Về trang chủ" })).toBeVisible();
	});
});

test.describe("giỏ hàng", () => {
	test("thêm không chọn size → báo Chọn kích cỡ; chọn rồi thêm được, đổi số lượng, xóa dòng", async ({ page }) => {
		const p = await crm.findProduct(SKIRT);
		const v = await sellable(p, 2);
		const url = await productUrl(page, "CHÂN VÁY CÔNG SỞ DÁNG DÀI");
		await page.goto(url);
		const colorBtn = page.getByRole("button", { name: new RegExp(`^Chọn màu ${v.color}$`, "iu") });
		if (await colorBtn.count()) await colorBtn.first().click();
		await page.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true }).first().click();
		await expect(page.locator(".field-error[role=alert]")).toContainText("Chọn kích cỡ");
		await page.getByRole("button", { name: `Chọn size ${v.size}`, exact: true }).click();
		await page.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true }).first().click();
		await expect(page.getByRole("status", { name: "Đã thêm vào giỏ hàng" })).toBeVisible();
		await page.goto("/gio-hang");
		await expect(page.getByText(`${colorLabel(v.color)} · Size ${v.size}`, { exact: true })).toBeVisible();
		await page.getByRole("button", { name: /Tăng số lượng/u }).first().click();
		await expect(page.locator("body")).toContainText(vnd(v.price * 2));
		await page.getByRole("button", { name: /Xóa|Bỏ khỏi giỏ/u }).first().click();
		const confirm = page.getByRole("button", { name: /^Xóa$|Xóa sản phẩm|Đồng ý/u });
		if (await confirm.count()) await confirm.first().click();
		await expect(page.getByText(/Giỏ hàng còn trống|Giỏ hàng trống/u).first()).toBeVisible();
	});
});

test.describe("đặt hàng COD và CRM nhận đúng", () => {
	test("hai mẫu, hai món: đặt hàng → CRM có đơn đúng món, đúng tiền, tồn giữ đúng; tra cứu đơn bằng mã + SĐT", async ({
		page,
	}) => {
		const skirt = await crm.findProduct(SKIRT);
		const shirt = await crm.findProduct(SHIRT);
		const a = await sellable(skirt, 2);
		const b = await sellable(shirt, 1);
		const beforeA = await crm.available(a.id, skirt.code);
		await addToCart(page, await productUrl(page, "CHÂN VÁY CÔNG SỞ DÁNG DÀI"), a.color, a.size, 2);
		await addToCart(page, await productUrl(page, "Sơ mi dài tay sợi tre nữ"), b.color, b.size, 1);
		await page.goto("/dat-hang");
		// Laptop: tiêu đề khung đơn; điện thoại: nút thu gọn ".sumtog" cùng chữ.
		await expect(page.getByText("Đơn hàng (3 món)").first()).toBeAttached();
		await fillRecipient(page);
		const { ref, order: o } = await placeOrder(page);
		expect(o.subtotal).toBe(a.price * 2 + b.price);
		expect(o.grandTotal).toBe(o.subtotal + o.shippingFee);
		expect(o.items.map((i) => i.qty).sort()).toEqual([1, 2]);
		expect(o.items.map((i) => i.sku).sort()).toEqual([a.sku, b.sku].sort());
		await expect.poll(() => crm.available(a.id, skirt.code), { timeout: 30_000 }).toBe(beforeA - 2);
		// Khách tra cứu đơn của mình.
		await page.goto("/tra-cuu");
		await page.getByLabel("Mã đơn hàng").fill(ref);
		await page.getByLabel("Số điện thoại đặt hàng").fill(PHONE);
		await page.getByRole("button", { name: "Xem đơn hàng" }).click();
		await expect(page.locator("body")).toContainText(ref);
		await expect(page.locator("body")).toContainText(vnd(o.grandTotal));
	});

	test("hủy đơn trên CRM → tồn trả lại; trang tra cứu báo đơn đã hủy", async ({ page }) => {
		const p = await crm.findProduct(SHIRT);
		const v = await sellable(p, 1);
		const before = await crm.available(v.id, p.code);
		await addToCart(page, await productUrl(page, "Sơ mi dài tay sợi tre nữ"), v.color, v.size);
		await page.goto("/dat-hang");
		await fillRecipient(page);
		const { ref, order: o } = await placeOrder(page);
		await expect.poll(() => crm.available(v.id, p.code), { timeout: 30_000 }).toBe(before - 1);
		await crm.cancelOrder(o);
		await expect.poll(() => crm.available(v.id, p.code), { timeout: 30_000 }).toBe(before);
		// Web đọc trạng thái qua luồng thay đổi của CRM + bộ nhớ 30 giây (src/server/crm/orders.ts): chờ tới 2 phút.
		await expect
			.poll(
				async () => {
					await page.goto("/tra-cuu");
					await page.getByLabel("Mã đơn hàng").fill(ref);
					await page.getByLabel("Số điện thoại đặt hàng").fill(PHONE);
					await page.getByRole("button", { name: "Xem đơn hàng" }).click();
					await page.waitForTimeout(2000);
					return page.locator("body").innerText();
				},
				{ timeout: 120_000, intervals: [15_000] },
			)
			.toMatch(/Đã hủy|đã hủy/u);
	});
});

test.describe("ca lỗi của khách", () => {
	test("đặt hàng với ô trống, SĐT sai → báo từng ô, không tạo đơn", async ({ page }) => {
		const p = await crm.findProduct(SHIRT);
		const v = await sellable(p, 1);
		await addToCart(page, await productUrl(page, "Sơ mi dài tay sợi tre nữ"), v.color, v.size);
		await page.goto("/dat-hang");
		await page.locator("#checkout-form").evaluate((f: HTMLFormElement) => f.requestSubmit());
		await expect(page.getByText("Nhập họ tên người đặt.")).toBeVisible();
		await expect(page.getByText("Nhập số điện thoại.")).toBeVisible();
		await expect(page.getByText("Nhập số nhà, tên đường.")).toBeVisible();
		await page.getByLabel("Số điện thoại", { exact: true }).fill("12345");
		await page.locator("#checkout-form").evaluate((f: HTMLFormElement) => f.requestSubmit());
		await expect(page.getByText("Số điện thoại gồm 10 số, bắt đầu bằng 0.")).toBeVisible();
		await expect(page).toHaveURL(/dat-hang/);
	});

	test("tra cứu sai SĐT hay sai mã → không tìm thấy; ô trống → báo cần nhập", async ({ page }) => {
		await page.goto("/tra-cuu");
		await page.getByRole("button", { name: "Xem đơn hàng" }).click();
		await expect(page.getByText("Nhập mã đơn và số điện thoại đặt hàng.")).toBeVisible();
		// Mã sai khác nhau mỗi lượt: web chặn thử lại nhiều lần với cùng một mã (Bạn đã thử quá nhiều lần…).
		await page.getByLabel("Mã đơn hàng").fill(`DH9${String(Date.now()).slice(-6)}`);
		await page.getByLabel("Số điện thoại đặt hàng").fill("0911000999");
		await page.getByRole("button", { name: "Xem đơn hàng" }).click();
		await expect(page.getByText(/Không tìm thấy đơn khớp/u)).toBeVisible();
	});

	test("size hết hàng (CRM ngừng bán) → web không bán size đó; bán lại → web bán lại", async ({ page }) => {
		const p = await crm.findProduct(SHIRT);
		const v = await sellable(p, 1);
		const url = await productUrl(page, "Sơ mi dài tay sợi tre nữ");
		const off = await crm.setVariant(v, { status: "discontinued" });
		try {
			await expect
				.poll(
					async () => {
						await page.goto(`${url}?mau=${encodeURIComponent(v.color)}`);
						const btn = page.getByRole("button", { name: `Chọn size ${v.size}`, exact: true });
						return (await btn.count()) === 0 || (await btn.isDisabled()) || /hết/iu.test((await btn.getAttribute("aria-label")) ?? "");
					},
					{ timeout: 120_000, intervals: [5_000] },
				)
				.toBe(true);
		} finally {
			await crm.setVariant(off, { status: "active" });
		}
		await expect
			.poll(
				async () => {
					await page.goto(`${url}?mau=${encodeURIComponent(v.color)}`);
					return page.getByRole("button", { name: `Chọn size ${v.size}`, exact: true }).isEnabled().catch(() => false);
				},
				{ timeout: 120_000, intervals: [5_000] },
			)
			.toBe(true);
	});

	test("Đổi tồn trên CRM (phiếu điều chỉnh) → còn 2 cái: web bán được đúng 2 ('Chỉ còn'); phiếu ngược trả tồn cũ", async ({
		request,
	}) => {
		// Web không chép số tồn: còn hàng là "tối đa 20 một dòng giỏ", chỉ khi còn 1–3 cái mới có số (src/server/crm/mapping.ts).
		const p = await crm.findProduct(SHIRT);
		const v = await sellable(p, 4);
		const before = await crm.available(v.id, p.code);
		const webAvailable = async () => {
			const r = await request.get(`/commerce/v1/catalog?size=30`);
			const items = ((await r.json()) as { data: { items: { variants: { id: string; available: number }[] }[] } })
				.data.items;
			return items.flatMap((x) => x.variants).find((x) => x.id === `crm-${v.id}`)?.available;
		};
		expect(await webAvailable()).toBe(20);
		const down = before - 2;
		expect((await crm.adjustStock(v.id, -down)).status).toBe("posted");
		try {
			await expect.poll(() => crm.available(v.id, p.code), { timeout: 30_000 }).toBe(2);
			await expect.poll(webAvailable, { timeout: 150_000, intervals: [10_000] }).toBe(2);
		} finally {
			await crm.adjustStock(v.id, down);
		}
		await expect.poll(() => crm.available(v.id, p.code), { timeout: 30_000 }).toBe(before);
		await expect.poll(webAvailable, { timeout: 150_000, intervals: [10_000] }).toBe(20);
	});

	test("giỏ trống mà vào trang đặt hàng → báo giỏ trống, không có nút đặt", async ({ page }) => {
		await page.goto("/dat-hang");
		await expect(page.getByText("Giỏ hàng còn trống").first()).toBeVisible();
		await expect(page.getByRole("button", { name: "Đặt hàng", exact: true })).toHaveCount(0);
	});

	test("giỏ có 3 cái nhưng kho chỉ còn 2 (CRM vừa đổi tồn) → giỏ báo Chỉ còn 2, bạn đang chọn 3", async ({ page }) => {
		const p = await crm.findProduct(SHIRT);
		const v = await sellable(p, 4);
		await cartWith(page, v.id, 3);
		const before = await crm.available(v.id, p.code);
		const down = before - 2;
		await crm.adjustStock(v.id, -down);
		try {
			await expect
				.poll(
					async () => {
						await page.goto("/gio-hang");
						await expect(page.getByText("Đang kiểm tra giỏ hàng…")).toHaveCount(0, { timeout: 20_000 });
						return page.locator("body").innerText();
					},
					{ timeout: 150_000, intervals: [10_000] },
				)
				.toMatch(/Chỉ còn 2 sản\s*phẩm; bạn đang chọn 3/u);
		} finally {
			await crm.adjustStock(v.id, down);
		}
		await expect.poll(() => crm.available(v.id, p.code), { timeout: 30_000 }).toBe(before);
	});

	test("món trong giỏ bị CRM ngừng bán → giỏ để món đó riêng (Tạm hết hàng), không tính tiền; bán lại → tính lại", async ({
		page,
	}) => {
		const p = await crm.findProduct(SHIRT);
		const v = await sellable(p, 1);
		await cartWith(page, v.id, 1);
		const off = await crm.setVariant(v, { status: "discontinued" });
		try {
			await expect
				.poll(
					async () => {
						await page.goto("/gio-hang");
						await expect(page.getByText("Đang kiểm tra giỏ hàng…")).toHaveCount(0, { timeout: 20_000 });
						return page.locator("body").innerText();
					},
					{ timeout: 150_000, intervals: [10_000] },
				)
				.toMatch(/Tạm hết hàng|đã ngừng bán/u);
		} finally {
			await crm.setVariant(off, { status: "active" });
		}
		await expect
			.poll(
				async () => {
					await page.goto("/gio-hang");
					await expect(page.getByText("Đang kiểm tra giỏ hàng…")).toHaveCount(0, { timeout: 20_000 });
					return page.locator("body").innerText();
				},
				{ timeout: 150_000, intervals: [10_000] },
			)
			.not.toMatch(/Tạm hết hàng|đã ngừng bán/u);
	});

	test("đổi giá trên CRM → web đổi giá (giỏ, trang sản phẩm); trả giá cũ → web về giá cũ", async ({ page }) => {
		const p = await crm.findProduct(SKIRT);
		const v = await sellable(p, 1);
		const url = await productUrl(page, "CHÂN VÁY CÔNG SỞ DÁNG DÀI");
		const newPrice = v.price + 1000;
		const changed = await crm.setVariant(v, { price: newPrice });
		try {
			await expect
				.poll(
					async () => {
						await page.goto(`${url}?mau=${encodeURIComponent(v.color)}`);
						await page.getByRole("button", { name: `Chọn size ${v.size}`, exact: true }).click();
						return page.locator("body").innerText();
					},
					{ timeout: 150_000, intervals: [10_000] },
				)
				.toMatch(money(newPrice));
		} finally {
			await crm.setVariant(changed, { price: v.price });
		}
		// Chờ web về giá cũ để ca sau không thấy giá vừa đổi.
		await expect
			.poll(
				async () => {
					await page.goto(`${url}?mau=${encodeURIComponent(v.color)}`);
					return page.locator("body").innerText();
				},
				{ timeout: 150_000, intervals: [10_000] },
			)
			.not.toMatch(money(newPrice));
	});
});
