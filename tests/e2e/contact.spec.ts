import { expect, test } from "@playwright/test";

test("contact page sends a general support request and shows its reference", async ({
	page,
}) => {
	await page.goto("/thong-tin/lien-he");
	const form = page.getByRole("form", { name: "Gửi yêu cầu hỗ trợ" });
	await form.getByLabel("Họ và tên").fill("Khách thử");
	await form.getByLabel("Số điện thoại liên hệ").fill("0900000000");
	await form
		.getByLabel("Nội dung cần hỗ trợ")
		.fill("Tôi cần tư vấn size chân váy.");
	await form.getByRole("button", { name: "Gửi yêu cầu hỗ trợ" }).click();
	// Consent is required by the browser before anything is sent.
	await expect(
		page.getByRole("status").filter({ hasText: "Đã tiếp nhận yêu cầu" }),
	).toHaveCount(0);
	await form.getByRole("checkbox").check();
	await form.getByRole("button", { name: "Gửi yêu cầu hỗ trợ" }).click();
	await expect(
		page.getByRole("status").filter({ hasText: "Đã tiếp nhận yêu cầu" }),
	).toContainText(/LH-[0-9A-F]{8}/);
});
