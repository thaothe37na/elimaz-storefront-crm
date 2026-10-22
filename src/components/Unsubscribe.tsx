"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import Link from "./SmartLink";
export function Unsubscribe() {
	const token = useSearchParams().get("token") ?? "";
	const [state, setState] = useState<"idle" | "sending" | "done" | "error">(
		"idle",
	);
	return (
		<div className="state-page">
			<h1>{state === "done" ? "Đã hủy nhận tin" : "Hủy nhận tin từ ELIMAZ"}</h1>
			<p>
				{state === "done"
					? "ELIMAZ sẽ không gửi email tin tức tới địa chỉ này nữa."
					: "Bạn sẽ không nhận email về bộ sưu tập và ưu đãi. Email về đơn hàng (nếu có) không bị ảnh hưởng."}
			</p>
			{state !== "done" && (
				<button
					type="button"
					className="button full"
					disabled={!token || state === "sending"}
					onClick={async () => {
						setState("sending");
						const r = await fetch("/api/engagement/newsletter/unsubscribe", {
							method: "POST",
							credentials: "same-origin",
							headers: { "Content-Type": "application/json" },
							body: JSON.stringify({ token }),
						}).catch(() => null);
						setState(r?.ok ? "done" : "error");
					}}
				>
					Xác nhận hủy nhận tin
				</button>
			)}
			{(state === "error" || !token) && (
				<p className="field-error" role="alert">
					Liên kết không hợp lệ. Liên hệ ELIMAZ để được hỗ trợ.
				</p>
			)}
			<Link className="text-link" href="/">
				Về trang chủ
			</Link>
		</div>
	);
}
