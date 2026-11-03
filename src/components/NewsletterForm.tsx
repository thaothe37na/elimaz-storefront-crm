"use client";
import { useId, useState } from "react";
import {
	HUMAN_CHECK_MESSAGE,
	humanHeaders,
	isHumanCheckCode,
} from "../features/security/human-check";
import Link from "./SmartLink";
/** Newsletter sign-up (spec 22/Q02): email + explicit consent; nothing is sent until a provider is chosen. */
export function NewsletterForm() {
	const id = useId();
	const [state, setState] = useState<
		"idle" | "sending" | "done" | "error" | "unverified"
	>("idle");
	if (state === "done")
		return (
			<p className="newsletter-done" role="status">
				Đã ghi nhận đăng ký. ELIMAZ sẽ gửi tin khi có bộ sưu tập hoặc ưu đãi
				mới.
			</p>
		);
	// Lab footer sign-up (ff-news): email and button on one row, the consent tick under them.
	return (
		<form
			className="newsletter"
			onSubmit={async (e) => {
				e.preventDefault();
				const data = new FormData(e.currentTarget);
				setState("sending");
				const human = await humanHeaders().catch(() => null);
				if (!human) {
					setState("unverified");
					return;
				}
				const response = await fetch("/api/engagement/newsletter", {
					method: "POST",
					credentials: "same-origin",
					headers: { "Content-Type": "application/json", ...human },
					body: JSON.stringify({
						email: String(data.get("email") ?? ""),
						consent: data.get("consent") === "on",
					}),
				}).catch(() => null);
				const code = response?.ok
					? ""
					: (
							(await response?.json().catch(() => null)) as {
								error?: { code?: string };
							} | null
						)?.error?.code;
				setState(
					response?.ok
						? "done"
						: code && isHumanCheckCode(code)
							? "unverified"
							: "error",
				);
			}}
		>
			<div className="f">
				<label className="sr-only" htmlFor={id + "email"}>
					Email nhận tin
				</label>
				<input
					id={id + "email"}
					className="inp"
					name="email"
					type="email"
					required
					maxLength={254}
					autoComplete="email"
					placeholder="Email của bạn"
				/>
				<button className="btn btn-dark" disabled={state === "sending"}>
					{state === "sending" ? "Đang gửi…" : "Đăng ký"}
				</button>
			</div>
			<label className="chk">
				<input type="checkbox" name="consent" required />{" "}
				<span>
					Tôi đồng ý nhận email từ ELIMAZ và đã đọc{" "}
					<Link href="/thong-tin/bao-mat">Chính sách bảo mật</Link>. Có thể hủy
					bất cứ lúc nào.
				</span>
			</label>
			{state === "error" && (
				<p className="ferr field-error" role="alert">
					Chưa đăng ký được. Kiểm tra email và thử lại.
				</p>
			)}
			{state === "unverified" && (
				<p className="ferr field-error" role="alert">
					{HUMAN_CHECK_MESSAGE}
				</p>
			)}
		</form>
	);
}
