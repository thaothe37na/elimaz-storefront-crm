import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, readdirSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCommerce } from "../src/server/commerce/service";
import {
	createMailSender,
	readMailSettings,
	renderAuthMail,
} from "../src/server/mail/transport";

const recipient = {
	name: "Khách thử",
	mobile: "0900000000",
	address: "Địa chỉ thử nghiệm",
	cityId: 101,
	wardId: 10101,
	locationVersion: "v2" as const,
};

describe("transactional email", () => {
	it("is configured only with provider, key and sender", () => {
		expect(readMailSettings({})).toBeNull();
		expect(
			readMailSettings({
				MAIL_PROVIDER: "resend",
				MAIL_API_KEY: "re_1234567890",
				MAIL_FROM: "ELIMAZ <no-reply@elimaz.vn>",
			}),
		).toMatchObject({ provider: "resend" });
	});
	it("sends Vietnamese verification mail through the provider API and escapes the link", async () => {
		const calls: { url: string; init: RequestInit }[] = [];
		const send = createMailSender(
			{
				provider: "postmark",
				apiKey: "pm-1234567890",
				from: "no-reply@elimaz.vn",
			},
			async (url, init) => {
				calls.push({ url, init });
				return new Response("{}", { status: 200 });
			},
		);
		await send({
			kind: "verify",
			email: "khach@example.com",
			url: "https://elimaz.vn/api/auth/verify-email?token=a&b=<x>",
		});
		expect(calls[0].url).toBe("https://api.postmarkapp.com/email");
		const body = JSON.parse(String(calls[0].init.body));
		expect(body).toMatchObject({
			To: "khach@example.com",
			Subject: "Xác minh email tài khoản ELIMAZ",
		});
		expect(body.HtmlBody).toContain("token=a&amp;b=&lt;x&gt;");
		expect(
			renderAuthMail({ kind: "reset", email: "a@b.c", url: "https://x" })
				.subject,
		).toBe("Đặt lại mật khẩu ELIMAZ");
	});
	it("fails without echoing the link when the provider rejects", async () => {
		const send = createMailSender(
			{ provider: "resend", apiKey: "re_1234567890", from: "x@y.z" },
			async () => new Response("no", { status: 422 }),
		);
		const e = await send({
			kind: "reset",
			email: "a@b.c",
			url: "https://elimaz.vn/reset?token=secret-token",
		}).catch((x) => x);
		expect(String(e)).toContain("MAIL_SEND_FAILED_422");
		expect(String(e)).not.toContain("secret-token");
	});
});

describe("backup and restore", () => {
	it("restores orders from a verified backup into an empty directory only", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-ops-data-"));
		const api = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir,
		});
		const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
		const o = await api.shippingOptions("a", { lines, recipient });
		const q = await api.quote("a", {
			lines,
			recipient,
			shippingOptionRef: o.options[0].ref,
		});
		const r = await api.checkout("a", {
			quoteId: q.id,
			quoteVersion: 1,
			idempotencyKey: "ops-backup-key-1",
		});
		const root = await mkdtemp(join(tmpdir(), "elimaz-ops-backup-"));
		execFileSync(process.execPath, ["scripts/backup.mjs", dataDir, root, "2"]);
		const [stamp] = readdirSync(root);
		const target = join(
			await mkdtemp(join(tmpdir(), "elimaz-ops-restore-")),
			"data",
		);
		execFileSync(process.execPath, [
			"scripts/restore.mjs",
			join(root, stamp),
			target,
		]);
		const restored = createCommerce({
			mode: "fixture",
			deployment: "staging",
			origin: "http://127.0.0.1:4175",
			dataDir: target,
		});
		expect((await restored.order("a", r.orderRef as string)).payableTotal).toBe(
			q.payableTotal,
		);
		expect(
			spawnSync(process.execPath, [
				"scripts/restore.mjs",
				join(root, stamp),
				target,
			]).status,
		).toBe(2);
		appendFileSync(join(root, stamp, "commerce.sqlite"), "tamper");
		const fresh = join(
			await mkdtemp(join(tmpdir(), "elimaz-ops-restore-")),
			"data",
		);
		expect(
			spawnSync(process.execPath, [
				"scripts/restore.mjs",
				join(root, stamp),
				fresh,
			]).status,
		).toBe(3);
	});
});
