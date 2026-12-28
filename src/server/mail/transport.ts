import { z } from "zod";
import { currentSite } from "../site/current";

// Transactional email over an HTTPS provider API (no SMTP library): account verification and password reset.
// Configured by MAIL_PROVIDER=resend|postmark, MAIL_API_KEY, MAIL_FROM. Without it, live auth refuses to start.
export type AuthMail = { kind: "verify" | "reset"; email: string; url: string };
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const settings = z.object({
	provider: z.enum(["resend", "postmark"]),
	apiKey: z.string().min(10),
	from: z.string().min(3).max(200),
});
export function readMailSettings(
	env: Record<string, string | undefined> = process.env,
) {
	const r = settings.safeParse({
		provider: env.MAIL_PROVIDER,
		apiKey: env.MAIL_API_KEY,
		from: env.MAIL_FROM,
	});
	return r.success ? r.data : null;
}

const escape = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				c
			] as string,
	);

export function renderAuthMail(mail: AuthMail) {
	const { support } = currentSite();
	const verify = mail.kind === "verify";
	const subject = verify
		? "Xác minh email tài khoản ELIMAZ"
		: "Đặt lại mật khẩu ELIMAZ";
	const lead = verify
		? "Bấm nút bên dưới để xác minh email và hoàn tất đăng ký tài khoản ELIMAZ. Liên kết có hiệu lực trong 60 phút."
		: "Bấm nút bên dưới để đặt mật khẩu mới. Liên kết có hiệu lực trong 30 phút và chỉ dùng được một lần.";
	const action = verify ? "Xác minh email" : "Đặt lại mật khẩu";
	const ignore =
		"Nếu bạn không yêu cầu, hãy bỏ qua email này. Tài khoản sẽ không thay đổi.";
	const text = `${lead}\n\n${action}: ${mail.url}\n\n${ignore}\n\nELIMAZ · ${support.label}: ${support.zalo}`;
	const html = `<!doctype html><html lang="vi"><body style="font-family:Arial,sans-serif;color:#000;line-height:1.6;max-width:560px;margin:0 auto;padding:24px">
<p style="font-family:Georgia,serif;font-size:22px;color:#000000;margin:0 0 16px">ELIMAZ</p>
<p>${escape(lead)}</p>
<p><a href="${escape(mail.url)}" style="display:inline-block;background:#000000;color:#fff;padding:12px 20px;text-decoration:none">${escape(action)}</a></p>
<p style="font-size:13px;color:#6B6B6B">${escape(ignore)}</p>
<p style="font-size:13px;color:#6B6B6B">ELIMAZ · <a href="${escape(support.zalo)}" style="color:#000000">${support.label}</a></p></body></html>`;
	return { subject, text, html };
}

export function createMailSender(
	config: NonNullable<ReturnType<typeof readMailSettings>>,
	doFetch: Fetch = (u, i) => fetch(u, i),
) {
	const post = createMailPoster(config, doFetch);
	return async function send(mail: AuthMail) {
		await post(mail.email, renderAuthMail(mail));
	};
}
/** Any one email through the configured provider (auth mail above, the birthday gift in server/birthday). */
export function createMailPoster(
	config: NonNullable<ReturnType<typeof readMailSettings>>,
	doFetch: Fetch = (u, i) => fetch(u, i),
) {
	return async function post(
		to: string,
		{ subject, text, html }: { subject: string; text: string; html: string },
	) {
		const mail = { email: to };
		const request: {
			url: string;
			headers: Record<string, string>;
			body: unknown;
		} =
			config.provider === "resend"
				? {
						url: "https://api.resend.com/emails",
						headers: { Authorization: `Bearer ${config.apiKey}` },
						body: { from: config.from, to: [mail.email], subject, text, html },
					}
				: {
						url: "https://api.postmarkapp.com/email",
						headers: {
							"X-Postmark-Server-Token": config.apiKey,
							Accept: "application/json",
						},
						body: {
							From: config.from,
							To: mail.email,
							Subject: subject,
							TextBody: text,
							HtmlBody: html,
							MessageStream: "outbound",
						},
					};
		const response = await doFetch(request.url, {
			method: "POST",
			headers: { ...request.headers, "Content-Type": "application/json" },
			body: JSON.stringify(request.body),
			signal: AbortSignal.timeout(10000),
			redirect: "error",
		});
		// Never log the link or token; only the provider status.
		if (!response.ok) throw new Error(`MAIL_SEND_FAILED_${response.status}`);
	};
}
