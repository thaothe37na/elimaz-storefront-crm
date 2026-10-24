"use client";
import { type FormEvent, useState } from "react";
import { z } from "zod";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import {
	HUMAN_CHECK_MESSAGE,
	isHumanCheckCode,
} from "../features/security/human-check";
import { FormField } from "./FormField";

// Design state Contact (packet 09): general questions; order-specific requests go through the order page.
const result = z.strictObject({
	ref: z.string(),
	state: z.literal("RECEIVED"),
});
export function ContactForm() {
	const [sent, setSent] = useState<string | null>(null),
		[error, setError] = useState(""),
		[busy, setBusy] = useState(false);
	async function submit(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const f = new FormData(e.currentTarget);
		setBusy(true);
		setError("");
		try {
			const r = await commerceRequest("contact-requests", result, {
				body: {
					name: String(f.get("name") ?? ""),
					mobile: String(f.get("mobile") ?? "")
						.replace(/\s/g, "")
						.replace(/^\+84/, "0"),
					...(String(f.get("orderRef") ?? "").trim()
						? { orderRef: String(f.get("orderRef")).trim() }
						: {}),
					message: String(f.get("message") ?? ""),
					consent: f.get("consent") === "on",
				},
			});
			setSent(r.ref);
		} catch (x) {
			const code = x instanceof PublicApiError ? x.code : "";
			setError(
				code === "RATE_LIMITED"
					? "Đã nhận nhiều yêu cầu từ số này hôm nay. Vui lòng gọi hoặc nhắn Zalo ELIMAZ."
					: code === "INVALID_INPUT"
						? "Vui lòng kiểm tra họ tên, số điện thoại (10 số), nội dung từ 10 ký tự và ô đồng ý."
						: isHumanCheckCode(code)
							? HUMAN_CHECK_MESSAGE
							: "Chưa gửi được yêu cầu. Vui lòng thử lại hoặc gọi ELIMAZ.",
			);
		} finally {
			setBusy(false);
		}
	}
	if (sent)
		return (
			<div className="contact-form-sent" role="status">
				<h2>Đã tiếp nhận yêu cầu</h2>
				<p>
					Mã yêu cầu <strong>{sent}</strong>. ELIMAZ sẽ gọi lại trong giờ hỗ trợ
					8:30–17:30.
				</p>
			</div>
		);
	return (
		<form
			className="contact-form"
			onSubmit={submit}
			aria-labelledby="contact-form-title"
		>
			<h2 id="contact-form-title">Gửi yêu cầu hỗ trợ</h2>
			<FormField
				id="contact-name"
				name="name"
				label="Họ và tên"
				placeholder="Ví dụ: Nguyễn Thị Lan"
				autoComplete="name"
				required
				minLength={2}
				maxLength={100}
			/>
			<FormField
				id="contact-order"
				name="orderRef"
				label="Mã đơn (nếu có)"
				placeholder="Ví dụ: ELIMAZ-23bb70b9"
				maxLength={80}
			/>
			<FormField
				id="contact-mobile"
				name="mobile"
				label="Số điện thoại liên hệ"
				placeholder="Ví dụ: 0912 345 678"
				type="tel"
				inputMode="tel"
				autoComplete="tel"
				required
			/>
			<div className="form-field">
				<label htmlFor="contact-message">Nội dung cần hỗ trợ</label>
				<textarea
					id="contact-message"
					name="message"
					placeholder="Ví dụ: Mình cao 158 cm, nặng 52 kg, nên chọn size nào?"
					required
					minLength={10}
					maxLength={1000}
					rows={4}
				/>
			</div>
			<label className="checkbox-row">
				<input type="checkbox" name="consent" required /> Tôi đồng ý để ELIMAZ
				dùng số điện thoại này để liên hệ về yêu cầu.
			</label>
			{error && (
				<p role="alert" className="field-error">
					{error}
				</p>
			)}
			<button className="button full" disabled={busy}>
				{busy ? "Đang gửi…" : "Gửi yêu cầu hỗ trợ"}
			</button>
		</form>
	);
}
