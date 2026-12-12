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
import { Crumbs } from "./lab/Crumbs";
import { Icon } from "./lab/Icon";
import Link from "./SmartLink";
/** `accounts`: customer accounts enabled; when off there is no sign-in link that only leads to a notice. */
export function OrderLookup({ accounts = true }: { accounts?: boolean }) {
	const [ref, setRef] = useState(""),
		[mobile, setMobile] = useState(""),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		router = useRouter();
	return (
		<div className="narrow2 order-lookup">
			<Crumbs trail={[["Trang chủ", "/"], ["Tra cứu đơn hàng"]]} />
			<span className="eyebrow">Hỗ trợ sau mua</span>
			<h1 className="h-disp">Tra cứu đơn hàng</h1>
			<p className="lead">
				Nhập mã đơn và số điện thoại đã dùng khi đặt hàng để xem tiến độ, đổi
				hàng hoặc gửi yêu cầu hỗ trợ.
			</p>
			<form
				className="formcard lookup-form"
				// 07/11 audit G3-08: our own Vietnamese messages instead of the browser's (English) bubble, and a phone
				// number that cannot be one is caught here rather than reported as "không tìm thấy".
				noValidate
				onSubmit={async (e) => {
					e.preventDefault();
					setError("");
					const digits = mobile.replace(/[\s.()-]/g, "");
					if (!ref.trim() && !digits)
						return setError("Nhập mã đơn và số điện thoại đặt hàng.");
					if (!ref.trim()) return setError("Nhập mã đơn hàng.");
					if (!digits) return setError("Nhập số điện thoại đặt hàng.");
					if (!/^(\+?84|0)\d{9}$/.test(digits))
						return setError(
							"Số điện thoại gồm 10 số, bắt đầu bằng 0 (ví dụ 0912 345 678).",
						);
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
					placeholder="Ví dụ: EZ-261103-4821"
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
					<em role="alert" className="ferr field-error">
						{error}
					</em>
				)}
				<button className="btn btn-dark wide" disabled={busy}>
					{busy ? "Đang kiểm tra…" : "Xem đơn hàng"}
				</button>
			</form>
			<div className="helpbox lookup-help">
				<span>
					<b>Không còn mã đơn?</b>
					Gửi số điện thoại qua Zalo, ELIMAZ kiểm tra giúp bạn (8:30–17:30 hằng
					ngày).
				</span>
				<Link className="btn btn-line sm" href="/thong-tin/lien-he">
					<Icon name="chat" /> Nhờ ELIMAZ kiểm tra
				</Link>
			</div>
			{accounts && (
				<p className="muted center">
					<Link className="lnk" href="/tai-khoan/dang-nhap">
						Đăng nhập để xem đơn thuộc tài khoản
					</Link>
				</p>
			)}
		</div>
	);
}
