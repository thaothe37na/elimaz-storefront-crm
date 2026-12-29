"use client";
import { useEffect, useState } from "react";
import { useProducts } from "../features/catalog/use-products";
import { commerceRequest } from "../features/commerce/client";
import { orderSchema } from "../features/checkout/contracts";
import { cancelServiceRequest } from "../features/support/cancel";
import { exchangeReasons, reasons } from "../features/support/client";
import {
	type ServiceRequest,
	serviceRequestSchema,
} from "../features/support/contracts";
import { Dialog } from "./Dialog";
import { Crumbs } from "./lab/Crumbs";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Link from "./SmartLink";
import { SupportReplies } from "./SupportReplies";
import { useSupport } from "./SupportContext";
export function SupportCase({ requestRef }: { requestRef: string }) {
	const support = useSupport();
	const [request, setRequest] = useState<ServiceRequest | null>(null),
		// The order's code in the CRM (DH…), as on the other order pages; the website's own reference until it has one.
		[orderCode, setOrderCode] = useState(""),
		[error, setError] = useState(false),
		[retry, setRetry] = useState(0),
		[photo, setPhoto] = useState(""),
		[confirmCancel, setConfirmCancel] = useState(false),
		[cancelState, setCancelState] = useState<"" | "busy" | "error">("");
	const variantIds = request
		? request.items.flatMap((i) =>
				i.wantVariantId ? [i.variantId, i.wantVariantId] : [i.variantId],
			)
		: [];
	const { items: products } = useProducts(variantIds);
	const describe = (variantId: string) => {
		const product = products.find((p) =>
			p.variants.some((v) => v.id === variantId),
		);
		const variant = product?.variants.find((v) => v.id === variantId);
		return {
			name: product?.name ?? "Sản phẩm trong đơn",
			option: variant ? variant.color + " / " + variant.size : "",
		};
	};
	async function cancel() {
		if (!request) return;
		setCancelState("busy");
		try {
			setRequest(await cancelServiceRequest(request.ref));
			setConfirmCancel(false);
			setCancelState("");
		} catch {
			setCancelState("error");
		}
	}
	useEffect(() => {
		let live = true;
		setError(false);
		commerceRequest(
			"service-requests/" + encodeURIComponent(requestRef),
			serviceRequestSchema,
		)
			.then(async (data) => {
				const order = await commerceRequest(
					"orders/" + encodeURIComponent(data.orderRef),
					orderSchema,
				).catch(() => null);
				if (!live) return;
				setOrderCode(order?.code ?? data.orderRef);
				setRequest(data);
			})
			.catch(() => {
				if (live) setError(true);
			});
		return () => {
			live = false;
		};
	}, [requestRef, retry]);
	if (error)
		return (
			<div className="narrow2">
				{/* 07/11 audit G3-10: the shared state block, a way to the order lookup and Zalo, no "phiên". */}
				<StateBlock
					icon="lock"
					level={1}
					title="Chưa mở được yêu cầu hỗ trợ"
					text="Liên kết có thể đã hết hạn hoặc được mở trên trình duyệt khác."
					role="alert"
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
					<button
						type="button"
						className="lnk"
						onClick={() => setRetry((x) => x + 1)}
					>
						Thử lại
					</button>
				</StateBlock>
			</div>
		);
	if (!request)
		return (
			<div className="narrow2 page-h">
				<h1 className="h-disp">Hồ sơ hỗ trợ</h1>
				<p role="status">Đang tải hồ sơ…</p>
			</div>
		);
	const status = {
		RECEIVED: ["ĐÃ TIẾP NHẬN", "ELIMAZ đã tiếp nhận yêu cầu."],
		IN_REVIEW: [
			"ĐANG KIỂM TRA",
			"ELIMAZ đang kiểm tra thông tin đơn và sản phẩm.",
		],
		NEEDS_INFO: [
			"CẦN BỔ SUNG THÔNG TIN",
			"Vui lòng bổ sung mô tả hoặc ảnh theo yêu cầu để ELIMAZ có thể kiểm tra.",
		],
		CONFIRMED: ["ĐÃ XÁC NHẬN", "ELIMAZ đã xác nhận phương án đổi."],
		ITEMS_RECEIVED: ["ĐÃ NHẬN HÀNG", "ELIMAZ đã nhận sản phẩm gửi về."],
		RESOLVED:
			request.type === "EXCHANGE"
				? ["HOÀN TẤT", "Đơn đổi đã được tạo và gửi đi."]
				: ["ĐÃ XỬ LÝ", "ELIMAZ đã hoàn tất xử lý hồ sơ này."],
		REJECTED: ["CHƯA CHẤP NHẬN", "Yêu cầu chưa được chấp nhận."],
		CANCELLED: ["ĐÃ HỦY", "Yêu cầu đã được hủy theo đề nghị của khách."],
	}[request.state];
	const exchange = request.type === "EXCHANGE";
	const reached = (
		exchange
			? {
					RECEIVED: 1,
					IN_REVIEW: 2,
					NEEDS_INFO: 2,
					CONFIRMED: 3,
					ITEMS_RECEIVED: 4,
					RESOLVED: 5,
					REJECTED: 5,
					CANCELLED: 5,
				}
			: {
					RECEIVED: 1,
					IN_REVIEW: 2,
					NEEDS_INFO: 2,
					CONFIRMED: 3,
					ITEMS_RECEIVED: 3,
					RESOLVED: 4,
					REJECTED: 4,
					CANCELLED: 4,
				}
	)[request.state];
	const closing =
		request.state === "REJECTED"
			? "Chưa được chấp nhận"
			: request.state === "CANCELLED"
				? "Đã hủy"
				: exchange
					? "Hoàn tất"
					: "Đã xử lý";
	const steps = exchange
		? [
				"Đã nhận yêu cầu",
				"Kiểm tra thông tin",
				"Xác nhận và gửi hàng về",
				"ELIMAZ nhận hàng",
				closing,
			]
		: [
				"Đã nhận yêu cầu",
				"Kiểm tra thông tin",
				"Thống nhất phương án",
				closing,
			];
	const waitingToShip =
		exchange && ["RECEIVED", "IN_REVIEW", "NEEDS_INFO"].includes(request.state);
	const date = (iso: string) =>
		new Intl.DateTimeFormat("vi-VN", {
			dateStyle: "medium",
			timeZone: "Asia/Ho_Chi_Minh",
		}).format(new Date(iso));
	return (
		<div className="narrow2 support-case">
			<Crumbs
				trail={[
					["Trang chủ", "/"],
					[
						"Đơn " + orderCode,
						"/don-hang/" + encodeURIComponent(request.orderRef),
					],
					["Yêu cầu"],
				]}
			/>
			<h1 className="h-disp">
				{exchange ? "Yêu cầu đổi hàng" : "Yêu cầu hỗ trợ"}
			</h1>
			<p className="lead support-order-ref">
				Mã yêu cầu <span className="support-ref">{request.ref}</span> · Đơn{" "}
				{orderCode}
			</p>
			<section
				className={
					"status status-card" +
					(request.state === "REJECTED" || request.state === "CANCELLED"
						? " bad"
						: request.state === "RESOLVED"
							? " ok"
							: "")
				}
			>
				<span className="badge2">{status[0]}</span>
				<h2 className="h-disp">{status[1]}</h2>
				{request.state !== "CANCELLED" && request.state !== "RESOLVED" && (
					<p>
						{request.type === "CANCEL"
							? "Tiếp nhận yêu cầu chưa đồng nghĩa đơn đã được hủy."
							: exchange
								? "Phí giao và tiền chênh lệch (nếu có) được nhân viên xác nhận trước khi gửi hàng."
								: "Việc tiếp nhận chưa xác nhận đổi sản phẩm hoặc hoàn tiền."}
					</p>
				)}
				{waitingToShip && (
					<div className="warnbox notice" data-testid="exchange-hold">
						<Icon name="info" />
						<span>Vui lòng chưa gửi hàng cho tới khi ELIMAZ xác nhận.</span>
					</div>
				)}
				{request.state === "CONFIRMED" && request.shipBack && (
					<dl className="support-case-info ship-back">
						<div>
							<dt>Gửi hàng về</dt>
							<dd>{request.shipBack.address}</dd>
						</div>
						<div>
							<dt>Ghi trên kiện</dt>
							<dd>
								<strong>{request.shipBack.packageCode}</strong>
							</dd>
						</div>
						<div>
							<dt>Gửi trước ngày</dt>
							<dd>{date(request.shipBack.deadline)}</dd>
						</div>
					</dl>
				)}
				<SupportReplies request={request} onUpdated={setRequest} />
				{request.state === "RESOLVED" && request.outcome?.trackingCode && (
					<p>Mã vận đơn đơn đổi: {request.outcome.trackingCode}</p>
				)}
				{request.state === "REJECTED" && request.outcome?.reason && (
					<p>Lý do: {request.outcome.reason}</p>
				)}
				{request.state === "RECEIVED" &&
					request.type !== "CANCEL" &&
					(confirmCancel ? (
						<div className="warnbox support-cancel">
							<p>Hủy yêu cầu này? ELIMAZ sẽ dừng xử lý hồ sơ.</p>
							<button
								type="button"
								className="btn btn-line"
								disabled={cancelState === "busy"}
								onClick={cancel}
							>
								{cancelState === "busy" ? "Đang hủy…" : "Xác nhận hủy yêu cầu"}
							</button>
							<button
								type="button"
								className="lnk"
								onClick={() => setConfirmCancel(false)}
							>
								Giữ yêu cầu
							</button>
							{cancelState === "error" && (
								<p className="ferr field-error" role="alert">
									Chưa hủy được. Vui lòng thử lại hoặc liên hệ ELIMAZ.
								</p>
							)}
						</div>
					) : (
						<button
							type="button"
							className="lnk"
							onClick={() => setConfirmCancel(true)}
						>
							Hủy yêu cầu
						</button>
					))}
			</section>
			<details className="disc box">
				<summary>
					Thông tin sản phẩm và yêu cầu <Icon name="down" />
				</summary>
				<div className="support-detail">
					<dl className="support-case-info">
						<div>
							<dt>Yêu cầu</dt>
							<dd>
								{request.type === "CANCEL"
									? "Hủy đơn hàng"
									: request.type === "EXCHANGE"
										? "Đổi sản phẩm"
										: "Hỗ trợ khác"}
							</dd>
						</div>
						<div>
							<dt>Lý do</dt>
							<dd>{reasons[request.reason]}</dd>
						</div>
						<div>
							<dt>Ngày gửi</dt>
							<dd>
								{new Intl.DateTimeFormat("vi-VN", {
									dateStyle: "medium",
									timeStyle: "short",
									timeZone: "Asia/Ho_Chi_Minh",
								}).format(new Date(request.createdAt))}
							</dd>
						</div>
					</dl>
					{exchange && request.items.length > 0 && (
						<ul className="exchange-case-lines">
							{request.items.map((item) => {
								const from = describe(item.variantId),
									want = item.wantVariantId && describe(item.wantVariantId);
								return (
									<li key={item.variantId}>
										<strong>{from.name}</strong>
										<span>
											{from.option} · SL {item.quantity}
										</span>
										{item.reason && (
											<span>Lý do: {exchangeReasons[item.reason]}</span>
										)}
										<span>
											Mong muốn:{" "}
											{want
												? "đổi sang " + want.option
												: "mẫu khác (theo ghi chú)"}
										</span>
										{item.note && <span>Ghi chú: {item.note}</span>}
									</li>
								);
							})}
						</ul>
					)}
					<p className="support-message">{request.message}</p>
					{request.attachments.length > 0 && (
						<div className="upl support-thumbnails">
							{request.attachments.map((file, i) => (
								<Dialog
									key={file.ref}
									title={"Ảnh đính kèm " + (i + 1)}
									open={photo === file.ref}
									onOpenChange={(open) => setPhoto(open ? file.ref : "")}
									trigger={
										<button
											type="button"
											className="uth support-photo"
											aria-label={"Xem ảnh đính kèm " + (i + 1)}
										>
											<img
												src={"/commerce/v1/attachments/" + file.ref}
												alt={"Ảnh đính kèm " + (i + 1)}
												width={88}
												height={88}
											/>
										</button>
									}
								>
									<img
										className="support-full-photo"
										src={"/commerce/v1/attachments/" + file.ref}
										alt={"Ảnh đính kèm " + (i + 1)}
									/>
								</Dialog>
							))}
						</div>
					)}
				</div>
			</details>
			<section className="tl support-progress">
				<h2>Tiến độ hỗ trợ</h2>
				<ol className="timeline">
					{steps.map((label, index) => {
						const done = index < reached;
						return (
							<li key={label} className={done ? "done" : ""}>
								<i>{done && <Icon name="check" />}</i>
								<span>
									<b>{label}</b>
									<small>
										{index === 0
											? "Đã tiếp nhận"
											: done
												? "Đã cập nhật"
												: "Theo cập nhật của ELIMAZ"}
									</small>
								</span>
							</li>
						);
					})}
				</ol>
			</section>
			<div className="helpbox support-help">
				<span>
					<b>Hỗ trợ về hồ sơ</b>
					Nhắn ELIMAZ kèm mã {request.ref}.
				</span>
				<a
					className="btn btn-line sm"
					href={support.zalo}
					target="_blank"
					rel="noopener noreferrer"
				>
					<Icon name="chat" /> Chat Zalo
				</a>
				<Link
					className="btn btn-line sm"
					href={"/don-hang/" + encodeURIComponent(request.orderRef)}
				>
					Xem lại đơn hàng
				</Link>
			</div>
		</div>
	);
}
