"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { orderSchema } from "../features/checkout/contracts";
import { commerceRequest } from "../features/commerce/client";
import { FormField } from "./FormField";
export function OrderLookup() {
	const [ref, setRef] = useState(""),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		router = useRouter();
	return (
		<div className="shell-container order-lookup">
			<p className="kicker">ELIMAZ / HỖ TRỢ SAU MUA</p>
			<h1>Tra cứu đơn hàng</h1>
			<p className="lookup-lead">
				Nhập mã đơn để mở đơn đã đặt trên trình duyệt này hoặc tài khoản đã đăng
				nhập.
			</p>
			<form
				className="lookup-form"
				onSubmit={async (e) => {
					e.preventDefault();
					setError("");
					setBusy(true);
					try {
						const order = await commerceRequest(
							"orders/" + encodeURIComponent(ref.trim()),
							orderSchema,
						);
						router.push("/don-hang/" + encodeURIComponent(order.publicRef));
					} catch {
						setError(
							"Chưa mở được đơn hàng. Vui lòng dùng trình duyệt đã đặt hàng hoặc đăng nhập đúng tài khoản.",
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
				<Link className="text-link" href="/tai-khoan/dang-nhap">
					Đăng nhập để xem đơn thuộc tài khoản
				</Link>
			</section>
		</div>
	);
}
