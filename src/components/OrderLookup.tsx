"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import {
	HUMAN_CHECK_MESSAGE,
	isHumanCheckCode,
} from "../features/security/human-check";
import { FormField } from "./FormField";
import Link from "./SmartLink";
/** `accounts`: customer accounts enabled; when off there is no sign-in link that only leads to a notice. */
export function OrderLookup({ accounts = true }: { accounts?: boolean }) {
	const [ref, setRef] = useState(""),
		[mobile, setMobile] = useState(""),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		router = useRouter();
	return (
		<div className="shell-container order-lookup">
			<p className="kicker">ELIMAZ / HỖ TRỢ SAU MUA</p>
			<h1>Tra cứu đơn hàng</h1>
			<p className="lookup-lead">
				Nhập mã đơn và số điện thoại đã dùng khi đặt hàng để xem đơn trên bất kỳ
				thiết bị nào.
			</p>
			<form
				className="lookup-form"
				onSubmit={async (e) => {
					e.preventDefault();
					setError("");
					setBusy(true);
					try {
						const found = await commerceRequest(
							"order-lookups",
							z.object({ publicRef: z.string() }),
							{ body: { orderRef: ref.trim(), mobile: mobile.trim() } },
						);
						router.push("/don-hang/" + encodeURIComponent(found.publicRef));
					} catch (e) {
						setError(
							e instanceof PublicApiError && e.code === "RATE_LIMITED"
								? "Bạn đã thử quá nhiều lần với mã đơn này. Vui lòng thử lại sau 1 giờ hoặc liên hệ ELIMAZ."
								: e instanceof PublicApiError && isHumanCheckCode(e.code)
									? HUMAN_CHECK_MESSAGE
									: "Không tìm thấy đơn khớp mã đơn và số điện thoại. Vui lòng kiểm tra lại.",
						);
					} finally {
						setBusy(false);
					}
				}}
			>
				<FormField
					id="orderReference"
					label="Mã đơn hàng"
					placeholder="Nhập mã đơn hàng"
					value={ref}
					onChange={(e) => setRef(e.target.value)}
					required
					maxLength={100}
					autoComplete="off"
				/>
				<FormField
					id="orderMobile"
					label="Số điện thoại đặt hàng"
					placeholder="Ví dụ: 0912 345 678"
					type="tel"
					inputMode="tel"
					value={mobile}
					onChange={(e) => setMobile(e.target.value)}
					required
					maxLength={20}
					autoComplete="tel"
				/>
				{error && (
					<p role="alert" className="field-error">
						{error}
					</p>
				)}
				<button className="button full" disabled={busy}>
					{busy ? "Đang kiểm tra…" : "Xem đơn hàng"}
				</button>
			</form>
			<section className="lookup-help">
				<h2>Không còn mã đơn?</h2>
				<p>ELIMAZ hỗ trợ 8:30–17:30 hằng ngày.</p>
				<Link className="text-link" href="/thong-tin/lien-he">
					Nhờ ELIMAZ kiểm tra
				</Link>
				{accounts && (
					<Link className="text-link" href="/tai-khoan/dang-nhap">
						Đăng nhập để xem đơn thuộc tài khoản
					</Link>
				)}
			</section>
		</div>
	);
}
