"use client";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { trackPurchase } from "../features/analytics/track";
import { applyPurchaseToCart } from "../features/cart/store";
import { colorLabel } from "../features/catalog/swatch";
import {
	productsForVariants,
	useProducts,
} from "../features/catalog/use-products";
import {
	checkoutResultSchema,
	orderPaymentSchema,
	orderSchema,
	type PublicOrder,
	type CheckoutResult as Result,
} from "../features/checkout/contracts";
import { goodsTotal } from "../features/checkout/order-totals";
import { clearPending } from "../features/checkout/recovery";
import {
	paymentLine,
	type TransferData,
	type TransferPhase,
} from "../features/checkout/transfer";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import { BirthdayGift } from "./BirthdayGift";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Image from "./Photo";
import { money } from "./ProductCard";
import { Reorder } from "./Reorder";
import Link from "./SmartLink";
// Only an order paid by transfer loads the QR drawing.
const TransferPanel = dynamic(() =>
	import("./TransferPanel").then((m) => m.TransferPanel),
);
/**
 * Why the CRM refused an order it was sent, by the server's code (commerce/service.ts crmRejected); null for any other
 * code: the order may exist, so the page never says it does not.
 */
function refusedWhy(code: string) {
	if (code === "INSUFFICIENT_AVAILABLE")
		return "Một sản phẩm không còn đủ số lượng nên đơn chưa được tạo. Sản phẩm vẫn ở trong giỏ hàng.";
	if (code === "VARIANT_UNAVAILABLE")
		return "Một sản phẩm đã ngừng bán nên đơn chưa được tạo. Các sản phẩm vẫn ở trong giỏ hàng.";
	if (code === "REQUOTE_REQUIRED" || code.startsWith("COUPON_"))
		return "Giá, mã giảm giá hoặc phí giao hàng đã thay đổi nên đơn chưa được tạo. Sản phẩm vẫn ở trong giỏ hàng.";
	if (code === "PAYMENT_METHOD_UNAVAILABLE")
		return "ELIMAZ đang tạm ngừng nhận chuyển khoản nên đơn chưa được tạo. Sản phẩm vẫn ở trong giỏ hàng, bạn có thể đặt lại và trả tiền khi nhận hàng.";
	if (code === "ORDER_NOT_CREATED")
		return "Kho hàng ELIMAZ chưa nhận đơn này nên đơn chưa được tạo. Sản phẩm vẫn ở trong giỏ hàng.";
	return null;
}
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
		// The CRM refused the order after the shopper left the checkout: there is no order (refusedWhy).
		[refused, setRefused] = useState(""),
		[checking, setChecking] = useState(true),
		[retry, setRetry] = useState(0),
		[phase, setPhase] = useState<TransferPhase | null>(null);
	const paidRef = order?.publicRef ?? "";
	const loadTransfer = useCallback(
		() =>
			commerceRequest(
				`orders/${encodeURIComponent(paidRef)}/payment`,
				orderPaymentSchema,
			),
		[paidRef],
	);
	function onTransfer(data: TransferData, next: TransferPhase) {
		setPhase(next);
		// The money lines follow: part of the money, paid, or cancelled.
		if (
			order &&
			(data.orderStatus !== order.status ||
				(data.received ?? 0) !== (order.prepaidTotal ?? 0))
		)
			void commerceRequest(
				"orders/" + encodeURIComponent(paidRef),
				orderSchema,
			)
				.then(setOrder)
				.catch(() => {});
	}
	const { items } = useProducts(order?.lines.map((l) => l.variantId) ?? []);
	useEffect(() => {
		let live = true,
			timer: ReturnType<typeof setTimeout> | undefined,
			attempt = 0;
		setError("");
		setResult(null);
		setStillUnknown(false);
		setElsewhere(false);
		setRefused("");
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
					// GA review 17/11: the purchase sent the variant id as the item name, so the sales reports read
					// a bare variant id. Names (and colour / size) come from the catalogue, on the side: the cart update below
					// never waits for it, and if the lookup fails the purchase is still reported, with the id as before.
					const { orderRef } = next;
					void productsForVariants(order.lines.map((l) => l.variantId))
						.catch(() => [])
						.then((products) =>
							trackPurchase(
								orderRef,
								order.payableTotal ?? order.merchandiseTotal,
								order.shippingFee.state === "QUOTED"
									? order.shippingFee.amount
									: 0,
								order.lines.map((l) => {
									const product = products.find((p) =>
											p.variants.some((v) => v.id === l.variantId),
										),
										variant = product?.variants.find(
											(v) => v.id === l.variantId,
										);
									return {
										item_id: l.variantId,
										item_name: product?.name ?? l.variantId,
										...(variant
											? { item_variant: `${variant.color} / ${variant.size}` }
											: {}),
										price: l.unitPrice,
										quantity: l.quantity,
									};
								}),
							),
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
				} else if (live && e instanceof PublicApiError && refusedWhy(e.code)) {
					setRefused(refusedWhy(e.code) ?? "");
					setChecking(false);
					// Nothing was ordered: the checkout may take a new order at once.
					clearPending();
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
	const steps = (
		<nav className="steps" aria-label="Các bước đặt hàng">
			<span>01 Giỏ hàng</span>
			<span aria-hidden="true">›</span>
			<span>02 Thông tin</span>
			<span aria-hidden="true">›</span>
			<b className="active" aria-current="step">
				03 Hoàn tất
			</b>
		</nav>
	);
	// Lab "Thanh lịch tối giản" result (resultFull): thanks and what happens next, the birthday card, the recipient,
	// the two next steps; the order itself in the summary panel.
	if (accepted && result.orderRef) {
		const fee =
			order?.shippingFee.state === "QUOTED" ? order.shippingFee.amount : null;
		// By transfer: the QR comes first; "none" = nothing to pay, the order is like any other.
		const transfer = order?.paymentMethod === "bank_qr" && phase !== "none";
		return (
			<div className="order-result">
				{steps}
				<div className="cwrap res">
					<div>
						{transfer ? (
							<div className="pay-wrap">
								<span className="eyebrow">
									Đơn {order.code ?? result.orderRef}
								</span>
								<TransferPanel
									level={1}
									load={loadTransfer}
									onData={onTransfer}
									overdueActions={<Reorder lines={order.lines} />}
								/>
							</div>
						) : (
							<div className="okhead">
								<span className="okc">
									<Icon name="check" />
								</span>
								<h1 className="h-disp">Cảm ơn bạn đã chọn ELIMAZ</h1>
								<p>
									Đơn <b>{order?.code ?? result.orderRef}</b> đã được tiếp nhận.
									ELIMAZ sẽ liên hệ xác nhận trong bước tiếp theo.
								</p>
							</div>
						)}
						{(!transfer || phase === "qr") && (
							<div className="next order-next-steps">
								<h2>Điều gì diễn ra tiếp theo?</h2>
								{transfer ? (
									<ol>
										<li>ELIMAZ giữ hàng cho bạn đến khi hết giờ ở trên.</li>
										<li>Nhận đủ tiền, ELIMAZ xác nhận đơn.</li>
										<li>Chuẩn bị và bàn giao đơn vị vận chuyển.</li>
									</ol>
								) : (
									<ol>
										<li>ELIMAZ kiểm tra hàng và liên hệ xác nhận.</li>
										<li>Thống nhất phí giao cùng hình thức thu tiền.</li>
										<li>Chuẩn bị và bàn giao đơn vị vận chuyển.</li>
									</ol>
								)}
							</div>
						)}
						{order && <BirthdayGift orderRef={result.orderRef} />}
						{order && (
							<details className="disc box result-money">
								<summary>
									Sản phẩm và chi tiết tiền <Icon name="down" />
								</summary>
								<div className="result-detail">
									{/* Owner 08/11 (chốt): the lines as on the checkout page (.oi): photo with the quantity on it,
									    name on up to two lines, colour · size below, the price on one line. */}
									<div className="res-items">
										{order.lines.map((line) => {
											const product = items.find((p) =>
												p.variants.some((v) => v.id === line.variantId),
											);
											const variant = product?.variants.find(
												(v) => v.id === line.variantId,
											);
											const photo = variant
												? product?.galleryByColor[variant.color]?.[0]
												: undefined;
											return (
												<article className="oi" key={line.variantId}>
													<span className="th">
														{photo ? (
															<Image
																src={photo.url}
																alt={product?.name ?? ""}
																fill
																sizes="48px"
															/>
														) : (
															<span className="noimg sm">ELIMAZ</span>
														)}
														<i aria-label={`Số lượng ${line.quantity}`}>
															{line.quantity}
														</i>
													</span>
													<span>
														<b>{product?.name ?? "Sản phẩm"}</b>
														{variant && (
															<small>
																{colorLabel(variant.color)} · Size{" "}
																{variant.size}
															</small>
														)}
													</span>
													<span className="money">{money(line.lineTotal)}</span>
												</article>
											);
										})}
									</div>
									<div className="lp line-pair">
										<span>Tiền hàng</span>
										<span className="money">{money(goodsTotal(order))}</span>
									</div>
									{goodsTotal(order) > order.merchandiseTotal && (
										<div className="lp line-pair discount">
											<span>Giảm giá</span>
											<span className="money sale">
												−{money(goodsTotal(order) - order.merchandiseTotal)}
											</span>
										</div>
									)}
									<div className="lp line-pair">
										<span>Phí giao hàng</span>
										<span>{fee === null ? "Chờ xác nhận" : money(fee)}</span>
									</div>
									<div className="lp line-pair total">
										<span>Tổng đơn hàng</span>
										<span className="money">
											{money(order.payableTotal ?? order.merchandiseTotal)}
										</span>
									</div>
									<div className="lp line-pair">
										<span>Thanh toán</span>
										<span data-testid="order-payment">{paymentLine(order)}</span>
									</div>
								</div>
							</details>
						)}
						{order?.recipient && (
							<details className="disc box">
								<summary>
									Thông tin người nhận <Icon name="down" />
								</summary>
								{order.receiver ? (
									// Lab result: buyer, receiver and address when the parcel goes to someone else.
									<dl className="who result-detail">
										<dt>Người đặt</dt>
										<dd>
											{order.recipient.name} · {order.recipient.mobile}
										</dd>
										<dt>Người nhận</dt>
										<dd>
											{order.receiver.name} · {order.receiver.mobile}
										</dd>
										<dt>Địa chỉ</dt>
										<dd>{order.recipient.address}</dd>
									</dl>
								) : (
									<p className="result-detail">
										{order.recipient.name} · {order.recipient.mobile}
										<br />
										{order.recipient.address}
									</p>
								)}
							</details>
						)}
						<div className="row2">
							<Link
								className="btn btn-dark"
								href={"/don-hang/" + encodeURIComponent(result.orderRef)}
							>
								Theo dõi đơn hàng
							</Link>
							<Link className="btn btn-line" href="/san-pham">
								Tiếp tục mua sắm
							</Link>
						</div>
						{/* Owner 05/11: one quiet line, no popup; the form opens with "Trang web" and this order filled in. */}
						<p className="res-fbk">
							Đặt hàng có dễ không?{" "}
							<Link
								href={
									"/gop-y?chu-de=website&don=" +
									encodeURIComponent(order?.code ?? result.orderRef)
								}
							>
								Góp ý cho ELIMAZ
							</Link>
						</p>
						{error && (
							<div className="warnbox" role="alert">
								<Icon name="info" />
								<span className="field-error">{error}</span>
								<button
									type="button"
									className="btn btn-line sm"
									onClick={() => setRetry((x) => x + 1)}
								>
									Kiểm tra lại
								</button>
							</div>
						)}
					</div>
					{order && (
						<aside className="sum res-sum">
							<h2>Đơn {order.code ?? result.orderRef}</h2>
							{order.lines.map((line) => {
								const product = items.find((p) =>
									p.variants.some((v) => v.id === line.variantId),
								);
								const variant = product?.variants.find(
									(v) => v.id === line.variantId,
								);
								const photo =
									product && variant
										? product.galleryByColor[variant.color]?.[0]
										: undefined;
								return (
									<div className="oi" key={line.variantId}>
										<span className="th">
											{photo && (
												<Image src={photo.url} alt="" fill sizes="48px" />
											)}
											<i>{line.quantity}</i>
										</span>
										<span>
											<b>{product?.name ?? "Sản phẩm"}</b>
											{variant && (
												<small>
													{colorLabel(variant.color)} · Size {variant.size}
												</small>
											)}
										</span>
										<span className="money">{money(line.lineTotal)}</span>
									</div>
								);
							})}
							{/* Lab result summary: Tiền hàng, Phí giao, Tổng đơn hàng. */}
							<div className="lp">
								<span>Tiền hàng</span>
								<span className="money">{money(goodsTotal(order))}</span>
							</div>
							{goodsTotal(order) > order.merchandiseTotal && (
								<div className="lp discount">
									<span>Giảm giá</span>
									<span className="money sale">
										−{money(goodsTotal(order) - order.merchandiseTotal)}
									</span>
								</div>
							)}
							<div className="lp">
								<span>Phí giao</span>
								<span>{fee === null ? "Chờ xác nhận" : money(fee)}</span>
							</div>
							<div className="lp tot">
								<span>Tổng đơn hàng</span>
								<span className="money">
									{money(order.payableTotal ?? order.merchandiseTotal)}
								</span>
							</div>
							<p className="cod">
								<Icon name="cash" />{" "}
								{transfer
									? paymentLine(order)
									: "Chưa thu tiền · thanh toán khi nhận hàng"}
							</p>
							<p className="muted sm order-carrier">
								{order.shipping ? `${order.shipping.carrierName}. ` : ""}Chưa có
								mã vận đơn. ELIMAZ cập nhật khi bàn giao vận chuyển.
							</p>
						</aside>
					)}
				</div>
			</div>
		);
	}
	if (elsewhere)
		return (
			<div className="order-result">
				{steps}
				<StateBlock
					icon="info"
					level={1}
					title="Không xem được đơn trên trình duyệt này"
					text="Kết quả đặt hàng chỉ hiện trên trình duyệt đã đặt đơn, để giữ kín thông tin người nhận. Đơn không bị ảnh hưởng, không cần đặt lại."
				>
					<Link className="btn btn-dark" href="/tra-cuu">
						Tra cứu đơn bằng số điện thoại
					</Link>
					<Link className="btn btn-line" href="/thong-tin/lien-he">
						Liên hệ ELIMAZ
					</Link>
				</StateBlock>
			</div>
		);
	if (refused)
		return (
			<div className="order-result">
				{steps}
				<StateBlock
					icon="info"
					level={1}
					role="alert"
					title="Đơn chưa được đặt"
					text={refused}
				>
					<Link className="btn btn-dark" href="/gio-hang">
						Xem giỏ hàng và đặt lại
					</Link>
					<Link className="btn btn-line" href="/thong-tin/lien-he">
						Liên hệ ELIMAZ
					</Link>
				</StateBlock>
			</div>
		);
	const unknown = !!error || stillUnknown;
	return (
		<div className="order-result">
			{steps}
			{ref && (
				<div className="wrapx narrow">
					<span className="eyebrow">Yêu cầu {ref}</span>
				</div>
			)}
			<StateBlock
				icon="clock"
				level={1}
				title={
					checking && !result
						? "Đang kiểm tra yêu cầu đã gửi"
						: error
							? "Chưa xác định đơn đã được tiếp nhận"
							: stillUnknown
								? "Kết quả vẫn đang được xác minh"
								: "Đang tiếp nhận đơn"
				}
				text={
					<>
						{checking && !result
							? "Đang kiểm tra cùng mã yêu cầu, không tạo đơn mới."
							: error
								? "Kết nối bị gián đoạn sau khi gửi. Không cần đặt lại đơn."
								: stillUnknown
									? "ELIMAZ chưa có kết quả chắc chắn. Giữ mã yêu cầu để được hỗ trợ."
									: "Đơn đang được kiểm tra. Không cần đặt lại đơn."}{" "}
						Mã yêu cầu giúp ELIMAZ kiểm tra; chưa phải mã vận đơn hoặc xác nhận
						đã thu tiền.
					</>
				}
			>
				<button
					type="button"
					className="btn btn-dark"
					disabled={checking && !unknown}
					onClick={() => setRetry((x) => x + 1)}
				>
					{checking && !unknown ? "Đang kiểm tra…" : "Kiểm tra kết quả"}
				</button>
				<Link className="btn btn-line" href="/thong-tin/lien-he">
					Liên hệ kèm mã yêu cầu
				</Link>
			</StateBlock>
			{error && (
				<p role="alert" className="sr-only">
					{error}
				</p>
			)}
		</div>
	);
}
