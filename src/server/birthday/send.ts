import { z } from "zod";
import { createMailPoster, readMailSettings } from "../mail/transport";
import { callName, maskPhone, money, shortDay } from "./rules";
import type { BirthdayStore } from "./store";

/**
 * Sending a gift. Email goes through the same provider as account mail (MAIL_PROVIDER, MAIL_API_KEY, MAIL_FROM).
 * Zalo goes through ZNS (a template message to the phone number, approved by Zalo beforehand): ZALO_APP_ID,
 * ZALO_APP_SECRET, ZALO_ZNS_TEMPLATE_ID and a first ZALO_OA_REFRESH_TOKEN; Zalo hands out a new refresh token with
 * each access token, so the current pair lives in birthday.sqlite. The template's fields are customer_name,
 * voucher_code, amount, valid_from, valid_to and phone. Whatever is not configured is reported as "off" and the
 * gift waits in the admin list for staff to send by hand.
 */
export type GiftToSend = {
	name: string;
	phone: string;
	email: string | null;
	code: string;
	amount: number;
	minOrder: number;
	validFrom: number;
	validTo: number;
	link: string;
	stopLink: string;
};
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
export type Senders = {
	zalo?: (g: GiftToSend) => Promise<void>;
	mail?: (g: GiftToSend) => Promise<void>;
};

const escape = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				c
			] as string,
	);
export function renderGiftMail(g: GiftToSend) {
	const who = callName(g.name);
	const subject = `Quà sinh nhật${who ? ` cho ${who}` : ""}: giảm ${money(g.amount)}`;
	const lead = `Sắp đến sinh nhật bạn. ELIMAZ gửi tặng mã giảm ${money(g.amount)}${g.minOrder ? ` cho đơn từ ${money(g.minOrder)}` : ""}, dùng từ ${shortDay(g.validFrom)} đến ${shortDay(g.validTo)}.`;
	const scope = `Bấm nút là mã tự áp ở bước đặt hàng. Mã dùng một lần, cho đơn giao tới số ${maskPhone(g.phone)}.`;
	const text = `Mừng sinh nhật${who ? ` ${who}` : ""}!\n\n${lead}\n\nMã quà: ${g.code}\nMua sắm: ${g.link}\n\n${scope}\n\nKhông muốn nhận quà sinh nhật nữa: ${g.stopLink}`;
	const html = `<!doctype html><html lang="vi"><body style="font-family:Arial,sans-serif;color:#2b2624;background:#f2eeea;line-height:1.6;margin:0;padding:24px">
<div style="max-width:520px;margin:0 auto;background:#faf8f5;padding:32px">
<p style="font-family:Georgia,serif;font-size:22px;letter-spacing:3px;text-align:center;margin:0 0 16px">ELIMAZ</p>
<h1 style="font-family:Georgia,serif;font-weight:normal;font-size:26px;text-align:center;margin:0 0 12px">Mừng sinh nhật${who ? ` ${escape(who)}` : ""}</h1>
<p style="text-align:center">${escape(lead)}</p>
<div style="border:1px dashed #c0392b;background:#fbefeb;padding:16px;text-align:center;margin:16px 0">
<div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6e6560">Mã quà sinh nhật</div>
<div style="font-size:26px;letter-spacing:4px;font-weight:bold">${escape(g.code)}</div></div>
<p style="text-align:center"><a href="${escape(g.link)}" style="display:inline-block;background:#c0392b;color:#fff;padding:12px 24px;text-decoration:none;font-weight:bold">Mua sắm với quà sinh nhật</a></p>
<p style="font-size:12px;color:#6e6560;text-align:center">${escape(scope)}</p>
<p style="font-size:11px;color:#6e6560;text-align:center;border-top:1px solid #e7e0da;padding-top:14px">Bạn nhận email này vì đã lưu ngày sinh tại elimaz.com.vn. <a href="${escape(g.stopLink)}" style="color:#2b2624">Hủy nhận quà sinh nhật</a></p>
</div></body></html>`;
	return { subject, text, html };
}

const zaloEnv = z.object({
	ZALO_APP_ID: z.string().regex(/^\d{5,25}$/),
	ZALO_APP_SECRET: z.string().min(10),
	ZALO_ZNS_TEMPLATE_ID: z.string().regex(/^\d{1,20}$/),
	ZALO_OA_REFRESH_TOKEN: z.string().min(10).optional(),
});
const tokenReply = z.object({
	access_token: z.string().min(10),
	refresh_token: z.string().min(10),
	expires_in: z.coerce.number().positive(),
});
export function createSenders(
	store: BirthdayStore,
	env: Record<string, string | undefined> = process.env,
	doFetch: Fetch = (u, i) => fetch(u, i),
	now: () => number = () => Date.now(),
): Senders {
	const out: Senders = {};
	const mail = readMailSettings(env);
	if (mail) {
		const post = createMailPoster(mail, doFetch);
		out.mail = async (g) => {
			if (!g.email) throw new Error("NO_EMAIL");
			await post(g.email, renderGiftMail(g));
		};
	}
	const zalo = zaloEnv.safeParse(env);
	if (zalo.success) {
		const z0 = zalo.data;
		async function accessToken() {
			const saved = store.kv("zalo:tokens");
			const current = saved
				? (JSON.parse(saved) as {
						access: string;
						refresh: string;
						expiresAt: number;
					})
				: undefined;
			if (current && current.expiresAt - 300000 > now()) return current.access;
			const refresh = current?.refresh ?? z0.ZALO_OA_REFRESH_TOKEN;
			if (!refresh) throw new Error("ZALO_NOT_CONNECTED");
			const r = await doFetch("https://oauth.zaloapp.com/v4/oa/access_token", {
				method: "POST",
				headers: {
					secret_key: z0.ZALO_APP_SECRET,
					"Content-Type": "application/x-www-form-urlencoded",
				},
				body: new URLSearchParams({
					refresh_token: refresh,
					app_id: z0.ZALO_APP_ID,
					grant_type: "refresh_token",
				}).toString(),
				signal: AbortSignal.timeout(10000),
				redirect: "error",
			});
			const parsed = tokenReply.safeParse(await r.json().catch(() => null));
			if (!parsed.success) throw new Error("ZALO_TOKEN_REFRESH_FAILED");
			store.setKv(
				"zalo:tokens",
				JSON.stringify({
					access: parsed.data.access_token,
					refresh: parsed.data.refresh_token,
					expiresAt: now() + parsed.data.expires_in * 1000,
				}),
			);
			return parsed.data.access_token;
		}
		out.zalo = async (g) => {
			const r = await doFetch(
				"https://business.openapi.zalo.me/message/template",
				{
					method: "POST",
					headers: {
						access_token: await accessToken(),
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						phone: `84${g.phone.slice(1)}`,
						template_id: z0.ZALO_ZNS_TEMPLATE_ID,
						template_data: {
							customer_name: callName(g.name) || g.name,
							voucher_code: g.code,
							amount: money(g.amount),
							valid_from: shortDay(g.validFrom, true),
							valid_to: shortDay(g.validTo, true),
							phone: maskPhone(g.phone),
						},
						tracking_id: g.code,
					}),
					signal: AbortSignal.timeout(10000),
					redirect: "error",
				},
			);
			const body = z
				.object({ error: z.coerce.number() })
				.safeParse(await r.json().catch(() => null));
			if (!r.ok || !body.success || body.data.error !== 0)
				throw new Error(
					`ZALO_SEND_FAILED_${body.success ? body.data.error : r.status}`,
				);
		};
	}
	return out;
}
