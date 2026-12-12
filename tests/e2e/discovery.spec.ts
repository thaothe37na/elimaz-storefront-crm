import { expect, test } from "@playwright/test";

test("Size / Màu chips filter in-stock results, persist in URL and explain an empty result", async ({
	page,
}) => {
	// The Size / Màu chips are the phone and tablet controls; from 1000px the filter column replaces them.
	await page.setViewportSize({ width: 820, height: 1000 });
	await page.goto("/san-pham");
	// Size: a sheet with in-stock counts, several sizes at once, the button says how many products will show.
	await page.getByRole("button", { name: "Size", exact: true }).click();
	const sizes = page.getByRole("dialog", { name: "Size" });
	await sizes.getByRole("button", { name: /^Size M, \d+ mẫu$/ }).click();
	const apply = sizes.getByRole("button", { name: /^Xem \d+ sản phẩm$/ });
	const promised = Number((await apply.innerText()).match(/\d+/)?.[0]);
	await apply.click();
	await expect(page).toHaveURL(/variantSize=M/);
	await expect(page.locator(".catalog-toolbar")).toContainText(
		`${promised} sản phẩm`,
	);
	// Colour on top of size: the chip shows the choice and can be cleared on its own.
	await page.getByRole("button", { name: "Màu sắc", exact: true }).click();
	const colors = page.getByRole("dialog", { name: "Màu sắc" });
	await colors.getByRole("button", { name: /^Đen, \d+ mẫu$/ }).click();
	const both = colors.getByRole("button", { name: /^Xem \d+ sản phẩm$/ });
	const promisedBoth = Number((await both.innerText()).match(/\d+/)?.[0]);
	await both.click();
	await expect(page).toHaveURL(/color=/);
	await expect(page.locator(".catalog-toolbar")).toContainText(
		`${promisedBoth} sản phẩm`,
	);
	await expect(page.getByRole("button", { name: /^Size: M$/ })).toBeVisible();
	await page.reload();
	await expect(page.locator(".catalog-toolbar")).toContainText(
		`${promisedBoth} sản phẩm`,
	);
	await page.getByRole("button", { name: "Bỏ lọc màu" }).click();
	await expect(page).not.toHaveURL(/color=/);
	await expect(page).toHaveURL(/variantSize=M/);
	await page.getByRole("button", { name: "Xóa lọc" }).click();
	await expect(page).not.toHaveURL(/variantSize=/);
	// A combination with no stock says so and offers the way out.
	await page.goto("/san-pham?variantSize=S&color=" + encodeURIComponent("Tím"));
	await expect(page.getByRole("heading", { level: 2 })).toContainText(
		"Chưa có mẫu màu",
	);
	await page.getByRole("link", { name: "Bỏ lọc size và màu" }).click();
	await expect(page).toHaveURL(/\/san-pham$/);
	await page.getByRole("button", { name: /^Sắp xếp: / }).click();
	await page.getByRole("option", { name: "Giá tăng dần" }).click();
	await expect(page).toHaveURL(/sort=price-asc/);
});
test("load more uses the same query-bound cursor, no duplicate cards", async ({
	page,
}) => {
	await page.goto("/san-pham?size=1&sort=price-asc");
	await expect(page.locator(".product-card")).toHaveCount(1);
	await page.getByRole("button", { name: "Xem thêm sản phẩm" }).click();
	await expect(page.locator(".product-card")).toHaveCount(2);
	await expect(page.locator(".product-card").first()).toContainText("Sơ mi");
});
test("Vietnamese search handles accents and empty results without inventing products", async ({
	page,
}) => {
	await page.goto("/tim-kiem?q=chan%20vay");
	await expect(page.locator(".product-card")).toHaveCount(2);
	await page.goto("/tim-kiem?q=does-not-exist");
	await expect(
		page.getByRole("heading", { name: "Chưa tìm thấy sản phẩm" }),
	).toBeVisible();
});
