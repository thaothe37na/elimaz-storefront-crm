"use client";
import { useEffect, useState } from "react";
import { colorLabel } from "../features/catalog/swatch";
import { useProducts } from "../features/catalog/use-products";
import { orderSchema, type PublicOrder } from "../features/checkout/contracts";
import { orderLabel, orderTone } from "../features/checkout/order-status";
import { goodsTotal } from "../features/checkout/order-totals";
import { commerceRequest } from "../features/commerce/client";
import {
	type ExchangeEligibility,
	exchangeEligibilitySchema,
} from "../features/support/contracts";
import { Crumbs } from "./lab/Crumbs";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Image from "./Photo";
import { money } from "./ProductCard";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";
export function OrderDetails({ publicRef }: { publicRef: string }) {
	const support = useSupport();
	const [order, setOrder] = useState<PublicOrder | null>(null),
		[error, setError] = useState(""),
		[retry, setRetry] = useState(0),
		[exchange, setExchange] = useState<ExchangeEligibility | null>(null);
	const { items } = useProducts(order?.lines.map((l) => l.variantId) ?? []);
	useEffect(() => {
		let live = true;
		setError("");
		setOrder(null);
		commerceRequest("orders/" + encodeURIComponent(publicRef), orderSchema)
			.then((data) => {
				if (live) setOrder(data);
			})
			.catch(() => {
				if (live)
					setError(
						"Chưa mở được đơn hàng. Vui lòng dùng trình duyệt đã đặt hàng hoặc đăng nhập đúng tài khoản.",
					);
			});
		// Exchange entry (spec 22/Q06): hidden unless the server confirms delivery and the window.
		commerceRequest(
			"orders/" + encodeURIComponent(publicRef) + "/exchange-eligibility",
			exchangeEligibilitySchema,
		)
			.then((data) => {
				if (live) setExchange(data);
			})
			.catch(() => {
				if (live) setExchange(null);
			});
		return () => {
			live = false;
		};
	}, [publicRef, retry]);
	if (error)
		return (
			<div className="narrow2">
				{/* 07/11 audit G3-09: the way forward first — look the order up by code and phone — then Zalo; "Thử lại" is a
				    small link and the wording has no "phiên". */}
				<StateBlock
					icon="lock"
					level={1}
					title="Liên kết này chưa thể mở"
					text="Liên kết có thể đã hết hạn hoặc được mở trên trình duyệt khác. Tra cứu bằng mã đơn và số điện thoại để xem đơn."
				>
					<Link className="btn btn-dark" href="/tra-cuu">
						Tra cứu đơn hàng
					</Link>
					<a
						className="btn btn-line"
						href={support.zalo}
						target="_blank"
						rel="noopener noreferrer"
					>
						Nhắn Zalo ELIMAZ
					</a>
					<Link
						className="lnk"
						href={
							"/tai-khoan/dang-nhap?next=" +
							encodeURIComponent("/don-hang/" + publicRef)
						}
					>
						Đăng nhập để xem đơn thuộc tài khoản
					</Link>
					<button
						type="button"
						className="lnk"
						onClick={() => setRetry((x) => x + 1)}
					>
						Thử lại
					</button>
				</StateBlock>
				<p role="alert" className="sr-only">
					Chưa mở được đơn hàng. Vui lòng dùng trình duyệt đã đặt hàng hoặc đăng
					nhập đúng tài khoản.
				</p>
			</div>
		);
	if (!order)
		return (
			<StateBlock
				icon="clock"
				level={1}
				role="status"
				title="Đang tải đơn hàng"
				text="Thông tin đơn sẽ hiển thị trong giây lát."
			/>
		);
	// Owner 24/12/2026 (mockup "đơn đã bị shop xóa", option A): an order the shop deleted shows no items, money or
	// recipient; help goes to Zalo because the CRM takes no request for it.
	if (order.status === "Deleted")
		return (
			<div className="narrow2 wide2 order-detail">
				<Crumbs
					trail={[
						["Trang chủ", "/"],
						["Tra cứu đơn", "/tra-cuu"],
						[order.code ?? order.publicRef],
					]}
				/>
				<div className="status">
					<h1 className="h-disp">Đơn hàng không còn hiệu lực</h1>
					<p>
						Đơn {order.code ?? order.publicRef} đã được ELIMAZ gỡ khỏi hệ thống
						và sẽ không được giao. Nếu cần hỗ trợ, vui lòng nhắn Zalo ELIMAZ.
					</p>
				</div>
				<div className="row2">
					<a
						className="btn btn-dark"
						href={support.zalo}
						target="_blank"
						rel="noopener noreferrer"
					>
						Nhắn Zalo ELIMAZ
					</a>
					<Link className="btn btn-line" href="/san-pham">
						Tiếp tục mua sắm
					</Link>
				</div>
			</div>
		);
	const fee =
		order.shippingFee.state === "QUOTED" ? order.shippingFee.amount : null;
	const view = statusView(order);
	const tone = orderTone(order.status) && " " + orderTone(order.status);
	const failed = (label: string) =>
		label === "Giao chưa thành công" || label === "Đang hoàn về";
	// Lab order page (trackFull): status, shipping code, timeline, the order, recipient, what can be done next.
	return (
		<div className="narrow2 wide2 order-detail">
			<Crumbs
				trail={[
					["Trang chủ", "/"],
					["Tra cứu đơn", "/tra-cuu"],
					[order.code ?? order.publicRef],
				]}
			/>
			<div className={"status" + tone}>
				{view.badge && (
					<span
						className="badge2 order-status-badge"
						data-status={order.status}
					>
						{view.badge}
					</span>
				)}
				<h1 className="h-disp">{view.title}</h1>
				<p>{view.body}</p>
			</div>
			{order.partialReturn && (
				<div className="warnbox" data-testid="order-partial-return">
					<Icon name="info" />
					<span>Một phần đơn hàng đã được trả lại ELIMAZ.</span>
				</div>
			)}
			{(order.carrier?.code || order.trackingUrl) && (
				<div className="shipcode order-carrier" data-testid="order-carrier">
					<Icon name="truck" />
					<span>
						<small>
							Mã vận đơn{order.carrier?.name ? ` · ${order.carrier.name}` : ""}
						</small>
						<b>{order.carrier?.code ?? "Đang cập nhật"}</b>
					</span>
					{order.trackingUrl && (
						<a
							className="lnk"
							href={order.trackingUrl}
							target="_blank"
							rel="noopener noreferrer"
						>
							Xem hành trình vận chuyển
						</a>
					)}
				</div>
			)}
			{view.steps && (
				<section
					className="tl order-timeline"
					aria-labelledby="order-timeline-title"
				>
					<h2 id="order-timeline-title">Tiến độ đơn hàng</h2>
					<ol>
						{view.steps.map((step) => {
							const fail = step.done && failed(step.label);
							return (
								<li
									key={step.label}
									data-done={step.done ? "true" : "false"}
									className={fail ? "fail" : step.done ? "done" : undefined}
								>
									<i>{step.done && <Icon name={fail ? "x" : "check"} />}</i>
									<span>
										<b>{step.label}</b>
										<small>
											{step.at
												? stamp(step.at)
												: step.done
													? "Đã cập nhật"
													: "Chưa có cập nhật"}
										</small>
									</span>
								</li>
							);
						})}
					</ol>
				</section>
			)}
			<section className="sum order-summary">
				<h2>Tóm tắt đơn hàng</h2>
				{order.lines.map((line) => {
					const product = items.find((p) =>
							p.variants.some((v) => v.id === line.variantId),
						),
						variant = product?.variants.find((v) => v.id === line.variantId),
						photo = variant && product?.galleryByColor[variant.color]?.[0];
					return (
						<div className="oi" key={line.variantId}>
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
								<i>{line.quantity}</i>
							</span>
							<span>
								<b>{product?.name ?? "Sản phẩm đã đặt"}</b>
								{variant && (
									<small>
										{colorLabel(variant.color)} · Size {variant.size} · SL{" "}
										{line.quantity}
									</small>
								)}
							</span>
							<span className="money">{money(line.lineTotal)}</span>
						</div>
					);
				})}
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
				{order.shipping && (
					<div className="lp line-pair">
						<span>Dịch vụ giao</span>
						<span>
							{order.shipping.carrierName} · {order.shipping.serviceName}
						</span>
					</div>
				)}
				<div className="lp line-pair">
					<span>Thanh toán</span>
					<span>
						{order.status === "Delivered"
							? "Đã thanh toán khi nhận hàng"
							: "Chưa thu tiền"}
					</span>
				</div>
				<div className="lp tot line-pair total">
					<span>Tổng đơn hàng</span>
					<span className="money">
						{money(order.payableTotal ?? order.merchandiseTotal)}
					</span>
				</div>
			</section>
			{order.recipient && (
				<details className="disc box order-recipient">
					<summary>
						Thông tin người nhận <Icon name="down" />
					</summary>
					{order.receiver ? (
						<dl className="who">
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
						<p>
							{order.recipient.name} · {order.recipient.mobile}
							<br />
							{order.recipient.address}
						</p>
					)}
					{order.note && <p>Ghi chú: {order.note}</p>}
				</details>
			)}
			{exchange?.reason === "EXPIRED" &&
				exchange.deliveredAt &&
				!exchange.eligible && (
					<p className="muted sm" data-testid="exchange-expired">
						Đơn giao thành công ngày{" "}
						{new Intl.DateTimeFormat("vi-VN", {
							dateStyle: "medium",
							timeZone: "Asia/Ho_Chi_Minh",
						}).format(new Date(exchange.deliveredAt))}
						, đã quá thời hạn đổi {exchange.windowDays} ngày.
					</p>
				)}
			<div className="row2">
				{exchange?.eligible && (
					<Link
						className="btn btn-dark"
						data-testid="exchange-entry"
						href={"/don-hang/" + encodeURIComponent(publicRef) + "/doi-hang"}
					>
						Yêu cầu đổi hàng
					</Link>
				)}
				{["AwaitingConfirmation", "Preparing"].includes(order.status) && (
					<Link
						className="btn btn-line"
						href={
							"/don-hang/" + encodeURIComponent(publicRef) + "/ho-tro?loai=huy"
						}
					>
						Gửi yêu cầu hủy
					</Link>
				)}
				<Link
					className="btn btn-line"
					href={"/don-hang/" + encodeURIComponent(publicRef) + "/ho-tro"}
				>
					Liên hệ về đơn
				</Link>
				<Link className="btn btn-line" href="/san-pham">
					Tiếp tục mua sắm
				</Link>
			</div>
		</div>
	);
}

// Customer copy per public status (design-release packet 07; spec 14 voice). Unknown progress is never shown as done.
const stamp = (iso: string) =>
	new Intl.DateTimeFormat("vi-VN", {
		day: "2-digit",
		month: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "Asia/Ho_Chi_Minh",
	}).format(new Date(iso));
function statusView(order: PublicOrder) {
	const at = order.statusUpdatedAt;
	const track = (stage: 1 | 2 | 3, last: string, lastAt?: string) => [
		{ label: "Đã tiếp nhận", done: true, at: order.createdAt },
		{
			label: "Đang chuẩn bị",
			done: stage >= 1,
			at: stage === 1 ? at : undefined,
		},
		{
			label: "Đã bàn giao vận chuyển",
			done: stage >= 2,
			at: stage === 2 ? at : undefined,
		},
		{
			label: last,
			done: stage >= 3,
			at: stage === 3 ? (lastAt ?? at) : undefined,
		},
	];
	switch (order.status) {
		case "Preparing":
			return {
				badge: orderLabel(order.status),
				title: "ELIMAZ đang chuẩn bị đơn hàng",
				body: "Thông tin tiến độ sẽ hiển thị tại đây khi đơn được cập nhật.",
				steps: track(1, "Giao hàng thành công"),
			};
		case "AwaitingPickup":
			return {
				badge: orderLabel(order.status),
				title: "Đang chờ đơn vị vận chuyển thu gom",
				body: "Có thông tin vận chuyển chưa đồng nghĩa hãng đã nhận hàng. Tiến độ cập nhật khi có thông tin mới.",
				steps: track(1, "Giao hàng thành công"),
			};
		case "InTransit":
			return {
				badge: orderLabel(order.status),
				title: "Đơn hàng đang trên đường đến bạn",
				body: "Tiến độ giao hàng được theo dõi ngay trên trang này.",
				steps: track(2, "Giao hàng thành công"),
			};
		case "Delivered":
			return {
				badge: orderLabel(order.status),
				title: "Đơn hàng đã giao",
				body: "Cảm ơn bạn đã lựa chọn ELIMAZ. Nếu cần tư vấn hoặc đổi sản phẩm, bạn có thể gửi yêu cầu bên dưới.",
				steps: track(3, "Giao hàng thành công", order.deliveredAt),
			};
		case "DeliveryIssue":
			return {
				badge: orderLabel(order.status),
				title: "Đơn hàng cần hỗ trợ giao lại",
				body: "ELIMAZ sẽ phối hợp cùng đơn vị vận chuyển để kiểm tra và liên hệ lại.",
				steps: track(3, "Giao chưa thành công"),
			};
		case "ReturnInProgress":
			return {
				badge: orderLabel(order.status),
				title: "Đơn hàng đang hoàn về ELIMAZ",
				body: "ELIMAZ theo dõi hàng hoàn; kết quả xử lý và thông tin thu tiền được xác nhận riêng.",
				steps: track(3, "Đang hoàn về"),
			};
		case "ReturnReview":
			return {
				badge: orderLabel(order.status),
				title: "Yêu cầu đã được xử lý",
				body: "ELIMAZ đã xử lý yêu cầu. Liên hệ kèm mã đơn nếu cần xem thêm thông tin.",
			};
		case "Cancelled":
		case "ShipmentCancelled":
			return {
				badge: orderLabel(order.status),
				title: "Đơn hàng đã hủy",
				body: `Đơn ${order.code ?? order.publicRef} đã được xác nhận hủy.`,
			};
		case "StockIssue":
			return {
				title: "ELIMAZ đang kiểm tra lại sản phẩm",
				body: "Một lựa chọn cần kiểm tra hàng. ELIMAZ sẽ liên hệ trước khi thay đổi món hoặc số tiền.",
			};
		case "ProcessingReview":
			return {
				title: "Đơn đang được đối chiếu",
				body: "Thông tin đang được kiểm tra. Các mốc giao hàng chưa xác minh sẽ không hiển thị là đã hoàn tất.",
			};
		default:
			return {
				title: "Đơn đang chờ ELIMAZ xác nhận",
				body: "ELIMAZ đã tiếp nhận yêu cầu và sẽ kiểm tra hàng, phí giao cùng thông tin người nhận. Chưa bàn giao vận chuyển.",
			};
	}
}
