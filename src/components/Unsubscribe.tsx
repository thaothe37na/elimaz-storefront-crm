"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";
export function Unsubscribe() {
	const support = useSupport();
	const params = useSearchParams();
	// ?qua= is the birthday gift email's link; ?token= the newsletter's.
	const gift = params.has("qua");
	const token = (gift ? params.get("qua") : params.get("token")) ?? "";
	const [state, setState] = useState<"idle" | "sending" | "done" | "error">(
		"idle",
	);
	return (
		<div className="narrow2 state-page">
			<h1 className="h-disp">
				{gift
					? state === "done"
						? "Đã hủy nhận quà sinh nhật"
						: "Hủy nhận quà sinh nhật"
					: state === "done"
						? "Đã hủy nhận tin"
						: "Hủy nhận tin từ ELIMAZ"}
			</h1>
			<p>
				{gift
					? state === "done"
						? "ELIMAZ sẽ không gửi mã quà sinh nhật cho bạn nữa."
						: "Bạn sẽ không nhận mã quà sinh nhật qua Zalo và email nữa. Mã đã nhận vẫn dùng được tới hết hạn."
					: state === "done"
						? "ELIMAZ sẽ không gửi email tin tức tới địa chỉ này nữa."
						: "Bạn sẽ không nhận email về bộ sưu tập và ưu đãi. Email về đơn hàng (nếu có) không bị ảnh hưởng."}
			</p>
			{/* 07/11 audit G4-08: without a token there is nothing to confirm — no dead grey button, and the help is a
			    real Zalo link. */}
			{state !== "done" && token && (
				<button
					type="button"
					className="btn btn-dark wide"
					disabled={!token || state === "sending"}
					onClick={async () => {
						setState("sending");
						const r = await fetch(
							gift
								? "/api/engagement/birthday/stop"
								: "/api/engagement/newsletter/unsubscribe",
							{
								method: "POST",
								credentials: "same-origin",
								headers: { "Content-Type": "application/json" },
								body: JSON.stringify({ token }),
							},
						).catch(() => null);
						const ok =
							r?.ok &&
							(!gift ||
								(
									(await r.json().catch(() => null)) as {
										data?: { stopped?: boolean };
									} | null
								)?.data?.stopped);
						setState(ok ? "done" : "error");
					}}
				>
					Xác nhận hủy nhận tin
				</button>
			)}
			{(state === "error" || !token) && (
				<p className="ferr field-error" role="alert">
					Liên kết không hợp lệ hoặc đã hết hạn.{" "}
					<a href={support.zalo} target="_blank" rel="noopener noreferrer">
						Nhắn Zalo ELIMAZ
					</a>{" "}
					để được hỗ trợ.
				</p>
			)}
			<Link className="lnk" href="/">
				Về trang chủ
			</Link>
		</div>
	);
}
