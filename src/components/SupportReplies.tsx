"use client";
import { type FormEvent, useState } from "react";
import { commerceRequest } from "../features/commerce/client";
import {
	type ServiceRequest,
	serviceRequestSchema,
} from "../features/support/contracts";

// Conversation on a case (design SupportNeedInfo / SupportReplyReceived): staff questions and customer additions.
const time = (iso: string) =>
	new Intl.DateTimeFormat("vi-VN", {
		dateStyle: "short",
		timeStyle: "short",
		timeZone: "Asia/Ho_Chi_Minh",
	}).format(new Date(iso));
export function SupportReplies({
	request,
	onUpdated,
}: {
	request: ServiceRequest;
	onUpdated: (r: ServiceRequest) => void;
}) {
	const [busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[sent, setSent] = useState(false);
	async function submit(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const message = String(new FormData(e.currentTarget).get("message") ?? "");
		setBusy(true);
		setError("");
		try {
			const updated = await commerceRequest(
				`service-requests/${encodeURIComponent(request.ref)}/reply`,
				serviceRequestSchema,
				{
					body: { message },
				},
			);
			setSent(true);
			onUpdated(updated);
		} catch {
			setError(
				"Chưa gửi được thông tin bổ sung. Nội dung vẫn được giữ; vui lòng thử lại.",
			);
		} finally {
			setBusy(false);
		}
	}
	if (!request.replies.length && request.state !== "NEEDS_INFO") return null;
	return (
		<section
			className="support-replies"
			aria-labelledby="support-replies-title"
		>
			<h2 id="support-replies-title">Trao đổi với ELIMAZ</h2>
			{request.replies.length > 0 && (
				<ol>
					{request.replies.map((r) => (
						<li key={r.ref} data-from={r.from ?? "staff"}>
							<strong>{r.from === "customer" ? "Bạn" : "ELIMAZ"}</strong>
							<small>{time(r.createdAt)}</small>
							<p>{r.message}</p>
						</li>
					))}
				</ol>
			)}
			{sent && (
				<p className="account-status" role="status">
					<strong>Đã nhận bổ sung.</strong> Thông tin bổ sung đã được tiếp nhận
					để kiểm tra tiếp.
				</p>
			)}
			{request.state === "NEEDS_INFO" && (
				<form onSubmit={submit} className="support-reply-form">
					<label htmlFor="support-reply">Thông tin bổ sung</label>
					<textarea
						id="support-reply"
						name="message"
						placeholder="Gửi thêm thông tin ELIMAZ cần, ví dụ số đo hoặc mô tả lỗi"
						required
						minLength={5}
						maxLength={1000}
						rows={3}
					/>
					{error && (
						<p className="ferr field-error" role="alert">
							{error}
						</p>
					)}
					<button className="btn btn-dark" disabled={busy}>
						{busy ? "Đang gửi…" : "Gửi bổ sung"}
					</button>
				</form>
			)}
		</section>
	);
}
