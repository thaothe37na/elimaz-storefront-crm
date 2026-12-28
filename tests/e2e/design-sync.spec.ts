import { expect, test } from "@playwright/test";
import { openSearch } from "./search";
import { productPath, variantId, variantIds } from "./fixture-ids";
import { restoreFixtureStockOnCrm } from "./crm-staff";

restoreFixtureStockOnCrm();

// Task 13: behaviours taken from the approved prototype (design-v2/prototype); since 28/10 (owner) the banner
// moves on by itself every 3.5 s and still follows a swipe or a dot.
test("home banner has three slides, auto-plays every 3.5 s and follows swipe and dots", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const hero = page.getByRole("region", { name: "Nổi bật tại ELIMAZ" });
	await expect(hero.locator(".home-hero-slide")).toHaveCount(3);
	const dot = (n: number) =>
		hero.getByRole("button", { name: `Xem banner ${n}` });
	await expect(dot(1)).toHaveAttribute("aria-current", "true");
	await expect(dot(2)).toHaveAttribute("aria-current", "true", {
		timeout: 6000,
	});
	await expect(hero.getByRole("link", { name: "Xem chân váy" })).toBeVisible();
	// A horizontal swipe is a native scroll of the snap track.
	await hero
		.locator(".home-hero-track")
		.evaluate((el) => el.scrollTo({ left: 0, behavior: "instant" }));
	await expect(dot(1)).toHaveAttribute("aria-current", "true");
	await dot(3).click();
	await expect(dot(3)).toHaveAttribute("aria-current", "true");
});
test("search clear uses one custom control and keeps focus in the field", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/");
	const dialog = await openSearch(page);
	const input = dialog.getByRole("searchbox", {
		name: "Tìm sản phẩm",
		exact: true,
	});
	await expect(dialog.getByRole("button", { name: "Xóa từ khóa" })).toHaveCount(
		0,
	);
	await input.click();
	await input.fill("sơ mi");
	await expect(dialog.locator(".search-preview-item").first()).toBeVisible();
	// Owner 05/11: once something is typed, one small grey round × empties the field; the cursor stays in it and the
	// suggestions come back. The browser's own clear control stays hidden.
	const clear = page.getByRole("button", { name: "Xóa nội dung tìm kiếm" });
	await expect(clear).toHaveCount(1);
	expect(
		await clear
			.locator(".ico")
			.evaluate((e) => getComputedStyle(e).borderRadius),
	).toBe("50%");
	await clear.click();
	await expect(input).toHaveValue("");
	await expect(input).toBeFocused();
	await expect(clear).toHaveCount(0);
	// Suggestions come from the shop's data (best sellers, categories), not fixed words.
	await expect(dialog.getByText("Khám phá theo danh mục")).toBeVisible();
	await expect(
		dialog
			.locator(".search-suggestions")
			.getByRole("link", { name: "Chân váy nữ" }),
	).toBeVisible();
	const chip = dialog.locator(".search-keywords button").first();
	const word = ((await chip.textContent()) ?? "").trim();
	expect(word.length).toBeGreaterThan(0);
	await chip.click();
	await expect(input).toHaveValue(word);
});
async function checkout(page: import("@playwright/test").Page) {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	await page.goto("/dat-hang");
}
test("mobile province and ward are chosen in one bottom sheet with search", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await checkout(page);
	const trigger = page.getByRole("button", {
		name: "Tỉnh / thành phố",
		exact: true,
	});
	await trigger.click();
	const sheet = page.getByRole("dialog", { name: "Chọn tỉnh thành" });
	await expect(sheet).toBeVisible();
	// Bottom sheet: full width, anchored to the bottom edge once the enter motion settles.
	await expect
		.poll(async () => {
			const box = (await sheet.boundingBox())!;
			return [box.width, Math.round(box.y + box.height), box.y > 100];
		})
		.toEqual([390, 844, true]);
	await sheet
		.getByRole("searchbox", { name: "Tìm tỉnh / thành phố" })
		.fill("khong-co");
	await expect(sheet.getByText("Chưa thấy địa chỉ cần tìm")).toBeVisible();
	await sheet.getByRole("button", { name: "Xóa từ khóa" }).click();
	await sheet
		.getByRole("option", { name: "Tỉnh/thành thử nghiệm A", exact: true })
		.click();
	const ward = page.getByRole("dialog", { name: "Chọn phường xã" });
	await expect(ward).toBeVisible();
	await expect(
		ward.getByRole("button", { name: "Tỉnh/thành thử nghiệm A" }),
	).toBeVisible();
	await ward
		.getByRole("option", { name: "Phường thử nghiệm A", exact: true })
		.click();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(trigger).toHaveText(/Tỉnh\/thành thử nghiệm A/);
	await expect(
		page.getByRole("button", { name: "Phường / xã", exact: true }),
	).toHaveText(/Phường thử nghiệm A/);
});
test("desktop keeps the anchored searchable dropdown under the field", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await checkout(page);
	const trigger = page.getByRole("button", {
		name: "Tỉnh / thành phố",
		exact: true,
	});
	await trigger.click();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	const list = page.getByRole("listbox", { name: "Tỉnh / thành phố" });
	await expect(list).toBeVisible();
	const field = (await trigger.boundingBox())!,
		panel = (await page.locator(".address-popover").boundingBox())!;
	expect(panel.y).toBeGreaterThan(field.y + field.height - 1);
	expect(Math.abs(panel.x - field.x)).toBeLessThan(2);
	await expect(
		page.getByRole("searchbox", { name: "Tìm tỉnh / thành phố" }),
	).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(list).toHaveCount(0);
	await expect(trigger).toBeFocused();
});
// Owner 28/12/2026: Enter in the province search sent the whole order form ("Nhập họ tên người đặt.").
test("Enter in the address search picks a place instead of sending the form", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await checkout(page);
	const city = page.getByRole("button", {
		name: "Tỉnh / thành phố",
		exact: true,
	});
	const untouched = async () => {
		await expect(page.getByText("Nhập họ tên người đặt.")).toHaveCount(0);
		await expect(page).toHaveURL(/\/dat-hang$/);
	};
	await city.click();
	const search = page.getByRole("searchbox", { name: "Tìm tỉnh / thành phố" });
	await search.fill("khong-co");
	await search.press("Enter");
	await expect(search).toBeFocused();
	await untouched();
	// Several matches: Enter moves to the first one, a second Enter takes it.
	await search.fill("thu nghiem");
	await search.press("Enter");
	const first = page.getByRole("option").first();
	if ((await page.getByRole("option").count()) > 1) {
		await expect(first).toBeFocused();
		await untouched();
		await search.fill("thu nghiem a");
		await search.press("Enter");
	}
	await expect(city).toHaveText(/Tỉnh\/thành thử nghiệm A/);
	const wards = page.getByRole("searchbox", { name: "Tìm phường / xã" });
	await expect(wards).toBeFocused();
	await wards.fill("phuong thu nghiem a");
	await wards.press("Enter");
	await expect(
		page.getByRole("button", { name: "Phường / xã", exact: true }),
	).toHaveText(/Phường thử nghiệm A/);
	await untouched();
});
test("checkout validates on submit like the approved CheckoutErrors state", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await checkout(page);
	await page
		.locator(".order-dock")
		.getByRole("button", { name: "Đặt hàng" })
		.click();
	await expect(page.getByText("Nhập họ tên người đặt.")).toBeVisible();
	await expect(page.getByText("Nhập số điện thoại.")).toBeVisible();
	await expect(page.getByLabel("Họ và tên", { exact: true })).toBeFocused();
});
test("footer identifies the business without inventing values and links legal pages", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/");
	const footer = page.locator("footer");
	const business = page.locator(".footer-business");
	// Owner 07/11/2026: the website is run by a household business; its licence reads one fact per line from
	// SITE_* (the run sets them), otherwise the explicit pending wording.
	const household = (await business.textContent())?.includes("Giấy phép ĐKHKD");
	if (household) {
		for (const line of [
			"Giấy phép ĐKHKD số 024192004430 do Phòng Kinh tế, Hạ tầng và Đô thị UBND Phường Hoàng Liệt",
			"Cấp ngày 13/04/2026",
			"Website chịu trách nhiệm bởi: HỘ KINH DOANH HOÀNG THỊ LAN PHƯƠNG",
			"Chủ hộ kinh doanh: Hoàng Thị Lan Phương",
			"Địa chỉ: Số 10 Bùi Quốc Khái, Phường Hoàng Liệt, Thành phố Hà Nội",
		])
			await expect(business.getByText(line, { exact: true })).toBeVisible();
		await expect(business).not.toContainText("Mã số doanh nghiệp");
		await expect(business).not.toContainText("Công ty Cổ phần");
		// Hotline and email beside Zalo (owner 07/11 chốt).
		await expect(
			business.getByRole("link", { name: "0982 498 650" }),
		).toHaveAttribute("href", "tel:0982498650");
		await expect(
			business.getByRole("link", { name: "Elimazfashion@gmail.com" }),
		).toHaveAttribute("href", "mailto:Elimazfashion@gmail.com");
	} else {
		await expect(business).toContainText(/Mã số doanh nghiệp: đang cập nhật/);
		await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
	}
	await expect(
		business.getByRole("link", { name: "Zalo ELIMAZ" }),
	).toHaveAttribute("href", "https://zalo.me/266922216953909495");
	// Owner 19/11: the notification is approved; the badge is the ministry's embed (their image on
	// fileserver.online.gov.vn, linked to our record), always shown, at the old place beside the copyright.
	const moit = page.getByAltText("Đã thông báo Bộ Công Thương");
	await expect(moit).toHaveCount(1);
	await expect(moit).toHaveAttribute(
		"src",
		"https://fileserver.online.gov.vn/uploads/Resources/iconxacnhan/DaThongBao.png",
	);
	await expect(page.locator(".ff-copy .moit a")).toHaveAttribute(
		"href",
		process.env.SITE_MOIT_URL ||
			"https://online.gov.vn/nen-tang/8658aa0e-f062-4e26-872b-167e1a07e388",
	);
	await moit.scrollIntoViewIfNeeded();
	// Loads past the CSP (img-src allows the ministry's file server).
	await expect
		.poll(() => moit.evaluate((img: HTMLImageElement) => img.naturalWidth))
		.toBeGreaterThan(0);
	await expect(footer).toContainText("Bảo lưu mọi quyền.");
	// Approved footer: social pages, Zalo OA, accepted payments, legal row.
	await expect(
		footer.getByRole("link", { name: "Facebook ELIMAZ" }),
	).toHaveAttribute("href", "https://www.facebook.com/ElimazFashion/");
	await expect(
		footer.getByRole("link", { name: "TikTok ELIMAZ" }),
	).toHaveAttribute("href", "https://www.tiktok.com/@elimaz.vn");
	await expect(footer.getByText("Quan tâm Zalo OA ELIMAZ")).toBeVisible();
	await expect(footer.getByText("Chúng tôi chấp nhận")).toBeVisible();
	// Owner 07/11/2026: the seven shopping policies under "Hỗ trợ mua hàng", in the owner's order.
	const policies = footer
		.locator("details")
		.filter({ hasText: "Hỗ trợ mua hàng" })
		.locator("a");
	await expect(policies).toHaveText([
		"Chính sách bảo mật",
		"Quy trình tiếp nhận & giải quyết khiếu nại",
		"Chính sách giá",
		"Chính sách thanh toán",
		"Điều khoản sử dụng",
		"Chính sách vận chuyển",
		"Chính sách đổi trả & hoàn tiền",
	]);
	const legal = footer.getByRole("navigation", { name: "Pháp lý" });
	for (const name of [
		"Bảo vệ dữ liệu cá nhân",
		"Quyền sở hữu trí tuệ",
		"Sơ đồ trang",
	])
		await expect(legal.getByRole("link", { name })).toBeVisible();
	await expect(
		legal.getByRole("link", { name: /Chính sách bảo mật|Điều khoản/ }),
	).toHaveCount(0);
	for (const [name, heading] of [
		[
			"Quy trình tiếp nhận & giải quyết khiếu nại",
			"Quy trình tiếp nhận & giải quyết khiếu nại",
		],
		["Chính sách giá", "Chính sách giá"],
		["Chính sách thanh toán", "Chính sách thanh toán"],
		["Điều khoản sử dụng", "Điều khoản sử dụng"],
		["Chính sách vận chuyển", "Chính sách vận chuyển"],
		["Chính sách đổi trả & hoàn tiền", "Chính sách đổi trả & hoàn tiền"],
	]) {
		await page.goto("/");
		await page
			.locator("footer")
			.getByRole("link", { name, exact: true })
			.click();
		await expect(
			page.getByRole("heading", { level: 1, name: heading }),
		).toBeVisible();
	}
	await expect(
		page.locator("main li", { hasText: "Áp dụng 1 lần đổi / 1 đơn hàng." }),
	).toBeVisible();
	await page.goto("/thong-tin/khieu-nai");
	await expect(
		page.getByText("Hotline chăm sóc khách hàng: 0982498650."),
	).toBeVisible();
	await page.goto("/thong-tin/kiem-hang");
	await expect(page.getByText("Chính sách kiểm hàng")).toBeVisible();
	await page.goto("/thong-tin/du-lieu-ca-nhan");
	await expect(
		page.locator("main").getByText("Bảo vệ dữ liệu cá nhân", { exact: true }),
	).toBeVisible();
	await page.goto("/thong-tin/bao-mat");
	await expect(
		page.getByRole("heading", { level: 1, name: "Chính sách bảo mật" }),
	).toBeVisible();
	// The owner's seven sections, then the site's cookie and birthday-gift sections.
	await expect(
		page.getByRole("link", { name: "8. Cookie và lưu trữ trên trình duyệt" }),
	).toBeVisible();
	await expect(
		page.getByRole("link", { name: "9. Quà sinh nhật (không bắt buộc)" }),
	).toBeVisible();
	await page.goto("/thong-tin/so-huu-tri-tue");
	await expect(page.locator("main")).not.toContainText("Công ty Cổ phần");
	await page.goto("/so-do-trang");
	await expect(
		page.getByRole("heading", { level: 1, name: "Sơ đồ trang" }),
	).toBeVisible();
	await expect(
		page.locator("main").getByRole("link", { name: "Cơ hội nghề nghiệp" }),
	).toHaveAttribute("href", "/tuyen-dung");
});
test("phone footer folds its link groups and keeps the address clear of the Zalo button", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/");
	const group = page.locator("footer details").first();
	await expect(group).not.toHaveAttribute("open", "");
	await group.locator("summary").click();
	await expect(
		group.getByRole("link", { name: "Cơ hội nghề nghiệp" }),
	).toBeVisible();
	await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
	const address = await page.locator(".footer-business").boundingBox();
	const zalo = await page.locator(".contact-actions a").first().boundingBox();
	expect(address && zalo).toBeTruthy();
	if (address && zalo)
		expect(
			address.y + address.height <= zalo.y ||
				address.x + address.width <= zalo.x,
		).toBe(true);
});
// Owner 07/11/2026: household licence lines and the long policy names stay readable on small phones.
for (const width of [360, 390])
	test(`footer licence and policy links fit a ${width}px phone`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		const footer = page.locator("footer");
		await footer
			.locator("details")
			.filter({ hasText: "Hỗ trợ mua hàng" })
			.locator("summary")
			.click();
		const long = footer.getByRole("link", {
			name: "Quy trình tiếp nhận & giải quyết khiếu nại",
		});
		await expect(long).toBeVisible();
		const fits = (sel: string) =>
			page.evaluate(
				(s) =>
					[...document.querySelectorAll(s)].every(
						(el) => el.getBoundingClientRect().right <= innerWidth,
					),
				sel,
			);
		expect(await fits("footer a, .footer-business span")).toBe(true);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		// The hotline never breaks inside the number.
		const hotline = footer.locator(".ff-nowrap");
		if (await hotline.count())
			expect(
				await hotline.evaluate(
					(el) =>
						new Set([...el.getClientRects()].map((r) => Math.round(r.top)))
							.size,
				),
			).toBe(1);
	});
test("careers page shows values, the open roles and how to apply", async ({
	page,
}) => {
	await page.goto("/tuyen-dung");
	await expect(
		page.getByRole("heading", {
			level: 1,
			name: /Cùng ELIMAZ làm thời trang công sở/,
		}),
	).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Điều ELIMAZ theo đuổi" }),
	).toBeVisible();
	// No role is invented: with an empty list the page says so and keeps "send your CV".
	await expect(page.getByText(/chưa tuyển thêm vị trí nào/)).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Chưa thấy vị trí phù hợp?" }),
	).toBeVisible();
	await expect(
		page.getByRole("link", { name: "Gửi CV qua Zalo" }).first(),
	).toHaveAttribute("href", "https://zalo.me/266922216953909495");
});
test("product page remembers recently viewed models", async ({ page }) => {
	await page.goto(productPath("chan-vay-chu-a-xoe"));
	// No "Phối cùng" since collections were removed (owner 28/10).
	await expect(page.getByRole("region", { name: "Phối cùng" })).toHaveCount(0);
	// Owner 05/11: "Bạn vừa xem" shows only once two other models were seen, as small tiles.
	await expect(page.getByRole("region", { name: "Bạn vừa xem" })).toHaveCount(
		0,
	);
	// The visit is stored after hydration; on a slow machine wait for it before leaving the page.
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem("elimaz-recent-v1")))
		.toContain("chan-vay-chu-a-xoe");
	await page.goto(productPath("quan-suong-khoa-suon"));
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem("elimaz-recent-v1")))
		.toContain("quan-suong-khoa-suon");
	// One other model seen: still nothing.
	await expect(page.getByRole("region", { name: "Bạn vừa xem" })).toHaveCount(
		0,
	);
	await page.goto(productPath("so-mi-co-duc-dai-tay"));
	const recent = page.getByRole("region", { name: "Bạn vừa xem" });
	await expect(recent.locator(".rv")).toHaveCount(2);
	await expect(recent).toContainText("Chân váy chữ A xòe");
	await expect(recent).toContainText("Quần suông khóa sườn");
	// The page being read is never in its own list.
	await expect(recent).not.toContainText("Sơ mi cổ đức dài tay");
	expect(
		await page.evaluate(() => localStorage.getItem("elimaz-recent-v1")),
	).not.toMatch(/name|mobile|address|price/);
});
test("cart shows free-shipping progress and checkout applies the same threshold", async ({
	page,
}) => {
	await page.goto("/");
	await page.evaluate(
		(v: Record<string, string>) =>
			localStorage.setItem(
				"elimaz-cart-v1",
				JSON.stringify({
					version: 1,
					lines: [{ variantId: v["test-skirt-navy-xl"], quantity: 1 }],
				}),
			),
		variantIds("test-skirt-navy-xl"),
	);
	await page.goto("/gio-hang");
	const progress = page.locator(".freeship-progress");
	await expect(progress).toContainText("Mua thêm");
	await expect(progress).toContainText("1.000");
	await page
		.getByRole("button", { name: "Tăng số lượng Chân váy chữ A xòe" })
		.click();
	await expect(progress).toContainText("Đơn đủ điều kiện miễn phí giao hàng.");
	// Owner 04/11: once free, the full bar gives way to the green tick line; the bar keeps the right value.
	const bar = progress.locator('[role="progressbar"]');
	await expect(bar).toHaveAttribute("aria-valuenow", "500000");
	await expect(bar).toBeHidden();
	await page
		// Laptops: the summary's button; phones: the bottom bar's (07/11).
		.locator(".cart-summary, .cart-total-bar")
		.getByRole("link", { name: /^Đặt hàng \(/ })
		.click();
	await page
		.getByLabel("Họ và tên", { exact: true })
		.fill("Khách thử freeship");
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
	await page.getByRole("radio", { name: /Hãng giao hàng A/ }).check();
	await expect(
		page.locator(".checkout-summary").getByTestId("checkout-total"),
	).toContainText("998.000");
	await expect(page.locator(".checkout-summary")).toContainText("Miễn phí");
});
