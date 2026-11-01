"use client";
import { Check } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { trackPurchase } from "../features/analytics/track";
import { applyPurchaseToCart } from "../features/cart/store";
import { useProducts } from "../features/catalog/use-products";
import {
	checkoutResultSchema,
	orderSchema,
	type PublicOrder,
	type CheckoutResult as Result,
} from "../features/checkout/contracts";
import { clearPending } from "../features/checkout/recovery";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import { BirthdayGift } from "./BirthdayGift";
import { money } from "./ProductCard";
import Link from "./SmartLink";
export function CheckoutResult() {
	const params = useSearchParams(),
		ref = params.get("intent") ?? "";
	const [result, setResult] = useState<Result | null>(null),
		[order, setOrder] = useState<PublicOrder | null>(null),
		[error, setError] = useState(""),
		[stillUnknown, setStillUnknown] = useState(false),
		// The result opens only in the browser that placed the order (it shows the recipient). A copied link opened
		// anywhere else gets NOT_FOUND, which is not a lost connection.
		[elsewhere, setElsewhere] = useState(false),
		[checking, setChecking] = useState(true),
		[retry, setRetry] = useState(0);
	const { items } = useProducts(order?.lines.map((l) => l.variantId) ?? []);
	useEffect(() => {
		let live = true,
			timer: ReturnType<typeof setTimeout> | undefined,
			attempt = 0;
		setError("");
		setResult(null);
		setStillUnknown(false);
		setElsewhere(false);
		setChecking(true);
		async function load() {
			try {
				if (!/^(TEST-)?INTENT-[a-f0-9-]{36}$/.test(ref))
					throw new Error("INVALID_REF");
				const next = await commerceRequest(
					"checkouts/" + encodeURIComponent(ref),
					checkoutResultSchema,
				);
				if (!live) return;
				setResult(next);
				if (next.status === "ACCEPTED" && next.orderRef) {
					const order = await commerceRequest(
						"orders/" + encodeURIComponent(next.orderRef),
						orderSchema,
					);
					if (!live) return;
					setOrder(order);
					setChecking(false);
					trackPurchase(
						next.orderRef,
						order.payableTotal ?? order.merchandiseTotal,
						order.shippingFee.state === "QUOTED" ? order.shippingFee.amount : 0,
						order.lines.map((l) => ({
							item_id: l.variantId,
							item_name: l.variantId,
							price: l.unitPrice,
							quantity: l.quantity,
						})),
					);
					try {
						await applyPurchaseToCart(next.orderRef, order.lines);
					} catch {
						if (live)
							setError(
								"Đơn đã được tiếp nhận. Chưa cập nhật được giỏ; bạn có thể thử lại.",
							);
						return;
					}
					if (!live) return;
					clearPending();
				} else if (attempt++ < 5) timer = setTimeout(load, 1500);
				else {
					setStillUnknown(true);
					setChecking(false);
				}
			} catch (e) {
				if (
					live &&
					((e instanceof Error && e.message === "INVALID_REF") ||
						(e instanceof PublicApiError && e.code === "NOT_FOUND"))
				) {
					setElsewhere(true);
					setChecking(false);
				} else if (live) {
					setError(
						"Chưa kiểm tra được kết quả. Bạn có thể thử lại; không cần đặt thêm đơn.",
					);
					setChecking(false);
				}
			}
		}
		load();
		return () => {
			live = false;
			if (timer) clearTimeout(timer);
		};
	}, [ref, retry]);
	const accepted = result?.status === "ACCEPTED";
	if (accepted && result.orderRef) {
		const fee =
			order?.shippingFee.state === "QUOTED" ? order.shippingFee.amount : null;
		return (
			<div className="shell-container state-page order-result">
				<Check aria-hidden="true" className="state-icon success" />
				<h1>Cảm ơn bạn đã chọn ELIMAZ</h1>
				<nav className="steps" aria-label="Các bước đặt hàng">
					<span>01 Giỏ hàng</span>
					<span>02 Thông tin</span>
					<span className="active" aria-current="step">
						03 Hoàn tất
					</span>
				</nav>
				<p>
					Đơn {result.orderRef} đã được tiếp nhận. ELIMAZ sẽ liên hệ xác nhận
					trong bước tiếp theo.
				</p>
				{order && <BirthdayGift orderRef={result.orderRef} />}
				<div className="order-next-steps">
					<strong>Điều gì diễn ra tiếp theo?</strong>
					<ol>
						<li>ELIMAZ kiểm tra hàng và liên hệ xác nhận.</li>
						<li>Thống nhất phí giao cùng hình thức thu tiền.</li>
						<li>Chuẩn bị và bàn giao đơn vị vận chuyển.</li>
					</ol>
				</div>
				{order && (
					<div className="result-disclosures">
						<details className="disclosure">
							<summary>Sản phẩm và chi tiết tiền</summary>
							<div className="result-detail">
								{order.lines.map((line) => {
									const product = items.find((p) =>
										p.variants.some((v) => v.id === line.variantId),
									);
									const variant = product?.variants.find(
										(v) => v.id === line.variantId,
									);
									return (
										<div className="line-pair" key={line.variantId}>
											<span>
												{product?.name ?? "Sản phẩm"}
												{variant ? ` · ${variant.color} / ${variant.size}` : ""}{" "}
												× {line.quantity}
											</span>
											<span>{money(line.lineTotal)}</span>
										</div>
									);
								})}
								<div className="line-pair">
									<span>Tiền hàng</span>
									<span>{money(order.merchandiseTotal)}</span>
								</div>
								<div className="line-pair">
									<span>Phí giao hàng</span>
									<span>{fee === null ? "Chờ xác nhận" : money(fee)}</span>
								</div>
								{order.payableTotal != null && (
									<div className="line-pair total">
										<span>Tổng đơn hàng</span>
										<span>{money(order.payableTotal)}</span>
									</div>
								)}
								<div className="line-pair">
									<span>Thanh toán</span>
									<span>Chưa thu tiền</span>
								</div>
							</div>
						</details>
						{order.recipient && (
							<details className="disclosure">
								<summary>Thông tin người nhận</summary>
								<div className="result-detail">
									<p>{order.recipient.name}</p>
									<p>{order.recipient.mobile}</p>
									<p>{order.recipient.address}</p>
								</div>
							</details>
						)}
					</div>
				)}
				<Link
					className="button full"
					href={"/don-hang/" + encodeURIComponent(result.orderRef)}
				>
					Theo dõi đơn hàng
				</Link>
				<Link className="button secondary full" href="/san-pham">
					Tiếp tục mua sắm
				</Link>
				{error && (
					<>
						<p role="alert" className="field-error">
							{error}
						</p>
						<button
							type="button"
							className="button secondary"
							onClick={() => setRetry((x) => x + 1)}
						>
							Kiểm tra lại
						</button>
					</>
				)}
				{order?.shipping && (
					<section className="order-carrier">
						<h2>Thông tin giao hàng</h2>
						<p>{order.shipping.carrierName}</p>
						{fee !== null && (
							<p>Phí giao: {fee === 0 ? "Miễn phí" : money(fee)}</p>
						)}
						<p>
							Chưa có mã vận đơn ở bước tiếp nhận. Theo dõi cập nhật sau khi đơn
							được xử lý.
						</p>
					</section>
				)}
			</div>
		);
	}
	if (elsewhere)
		return (
			<div className="shell-container state-page order-result">
				<h1>Không xem được đơn trên trình duyệt này</h1>
				<p>
					Kết quả đặt hàng chỉ hiện trên trình duyệt đã đặt đơn, để giữ kín
					thông tin người nhận. Đơn không bị ảnh hưởng, không cần đặt lại.
				</p>
				<Link className="button full" href="/tra-cuu">
					Tra cứu đơn bằng số điện thoại
				</Link>
				<Link className="button secondary full" href="/thong-tin/lien-he">
					Liên hệ ELIMAZ
				</Link>
			</div>
		);
	const unknown = !!error || stillUnknown;
	return (
		<div className="shell-container state-page order-result">
			{ref && <p className="kicker">YÊU CẦU {ref}</p>}
			<h1>
				{checking && !result
					? "Đang kiểm tra yêu cầu đã gửi"
					: error
						? "Chưa xác định đơn đã được tiếp nhận"
						: stillUnknown
							? "Kết quả vẫn đang được xác minh"
							: "Đang tiếp nhận đơn"}
			</h1>
			<p>
				{checking && !result
					? "Đang kiểm tra cùng mã yêu cầu, không tạo đơn mới."
					: error
						? "Kết nối bị gián đoạn sau khi gửi. Không cần đặt lại đơn."
						: stillUnknown
							? "ELIMAZ chưa có kết quả chắc chắn. Giữ mã yêu cầu để được hỗ trợ."
							: "Đơn đang được kiểm tra. Không cần đặt lại đơn."}
			</p>
			<p className="notice">
				Mã yêu cầu giúp ELIMAZ kiểm tra; chưa phải mã vận đơn hoặc xác nhận đã
				thu tiền.
			</p>
			{error && (
				<p role="alert" className="sr-only">
					{error}
				</p>
			)}
			<button
				type="button"
				className="button full"
				disabled={checking && !unknown}
				onClick={() => setRetry((x) => x + 1)}
			>
				{checking && !unknown ? "Đang kiểm tra…" : "Kiểm tra kết quả"}
			</button>
			<Link className="button secondary full" href="/thong-tin/lien-he">
				Liên hệ kèm mã yêu cầu
			</Link>
		</div>
	);
}
