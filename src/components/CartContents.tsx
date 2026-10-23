"use client";
import { Minus, Plus, ShoppingBag } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import type { CartLine } from "../features/cart/model";
import {
	cartWriteMessage,
	confirmRemoveFromCart,
	reduceInCart,
	replaceInCart,
	useCart,
} from "../features/cart/store";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { salePrice, usePromotions } from "../features/promotions/client";
import { CartItemEditor } from "./CartItemEditor";
import { Dialog } from "./Dialog";
import { money } from "./ProductCard";
import Link from "./SmartLink";

type Action = {
	kind: "edit" | "remove";
	line: CartLine;
	product?: PublicProduct;
};
function message(error: unknown) {
	const browserMessage = cartWriteMessage(error);
	if (browserMessage) return browserMessage;
	return error instanceof Error && error.message === "CART_CHANGED"
		? "Giỏ đã thay đổi ở cửa sổ khác. Đóng bảng và mở lại để kiểm tra."
		: error instanceof Error && error.message === "INSUFFICIENT_AVAILABLE"
			? "Số lượng sau khi gộp vượt quá tồn hiện có. Vui lòng kiểm tra lại."
			: "Không thể lưu giỏ hàng. Các lựa chọn cũ vẫn được giữ; vui lòng thử lại.";
}
export function CartContents({
	drawer = false,
	onNavigate,
	intro,
	freeShipThreshold,
}: {
	drawer?: boolean;
	onNavigate?: () => void;
	intro?: ReactNode;
	freeShipThreshold?: number;
}) {
	const lines = useCart(),
		{ items, status, retry } = useProducts(lines.map((l) => l.variantId));
	const [error, setError] = useState(""),
		[action, setAction] = useState<Action | null>(null),
		[actionError, setActionError] = useState("");
	const [busy, setBusy] = useState(false);
	const writing = useRef(false);
	// Display uses the running flash price (spec 22/Q05); checkout re-prices on the server.
	const promotions = usePromotions();
	const priceOf = (v: { id: string; unitPrice: number }) =>
		salePrice(promotions, v.id)?.price ?? v.unitPrice;
	const returnFocus = useRef<HTMLElement | null>(null),
		heading = useRef<HTMLHeadingElement>(null);
	const resolved = lines.map((line) => {
		const product = items.find((p) =>
			p.variants.some((v) => v.id === line.variantId),
		);
		return {
			line,
			product,
			variant: product?.variants.find((v) => v.id === line.variantId),
		};
	});
	const total = resolved.reduce(
			(sum, x) => sum + (x.variant ? priceOf(x.variant) : 0) * x.line.quantity,
			0,
		),
		missing = resolved.some((x) => !x.variant),
		invalid = resolved.some(
			(x) => !x.variant || x.line.quantity > x.variant.available,
		);
	function open(kind: Action["kind"], line: CartLine, product?: PublicProduct) {
		returnFocus.current =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		setActionError("");
		setAction({ kind, line: { ...line }, product });
	}
	async function mutate(
		task: () => Promise<void>,
		complete?: () => void,
		inDialog = false,
	) {
		if (writing.current) return;
		writing.current = true;
		setBusy(true);
		try {
			await task();
			setError("");
			setActionError("");
			complete?.();
		} catch (e) {
			(inDialog ? setActionError : setError)(message(e));
		} finally {
			writing.current = false;
			setBusy(false);
		}
	}
	function update(line: CartLine, quantity: number, available: number) {
		void mutate(() => replaceInCart(line, { ...line, quantity }, available));
	}
	function commit(variantId?: string, available = 0) {
		if (!action) return;
		const current = action;
		void mutate(
			() =>
				current.kind === "remove"
					? confirmRemoveFromCart(current.line)
					: variantId
						? replaceInCart(
								current.line,
								{ variantId, quantity: current.line.quantity },
								available,
							)
						: Promise.resolve(),
			() => {
				returnFocus.current = heading.current;
				setAction(null);
			},
			true,
		);
	}
	const editing = action?.product
		? (items.find((p) => p.id === action.product?.id) ?? action.product)
		: undefined;
	if (!lines.length && !drawer)
		return (
			<div className="state-page">
				<ShoppingBag aria-hidden="true" className="state-icon" />
				<h1>Giỏ hàng còn trống</h1>
				<p>Khám phá sản phẩm mới và chọn món bạn yêu thích.</p>
				<Link href="/san-pham" className="button full" onClick={onNavigate}>
					Khám phá sản phẩm
				</Link>
			</div>
		);
	return (
		<>
			{intro}
			<div
				className={
					drawer || !lines.length || status !== "ready"
						? "cart-contents"
						: "cart-layout"
				}
			>
				<h2 className="sr-only cart-focus-anchor" ref={heading} tabIndex={-1}>
					Sản phẩm trong giỏ
				</h2>
				<div>
					{!lines.length ? (
						<div className="empty-state">
							<h2>Giỏ hàng còn trống</h2>
							<p className="muted">
								Khám phá sản phẩm mới và chọn món bạn yêu thích.
							</p>
							<Link href="/san-pham" className="button" onClick={onNavigate}>
								Khám phá sản phẩm
							</Link>
						</div>
					) : status === "loading" ? (
						<p className="loading-line" role="status">
							Đang kiểm tra giỏ hàng…
						</p>
					) : status === "error" ? (
						<div className="empty-state">
							<p role="alert">
								Chưa tải được thông tin giỏ. Các lựa chọn vẫn được giữ.
							</p>
							<button className="button secondary" onClick={retry}>
								Thử lại
							</button>
						</div>
					) : (
						<>
							<p className="cart-item-count">{lines.length} sản phẩm</p>
							<div className="cart-items">
								{resolved.map(({ line, product, variant }) => {
									const image =
										product && variant
											? product.galleryByColor[variant.color]?.[0]
											: undefined;
									const href = product
										? "/san-pham/" +
											product.slug +
											(variant
												? "?mau=" + encodeURIComponent(variant.color)
												: "")
										: "/san-pham";
									return (
										<article key={line.variantId} className="cart-item">
											{image ? (
												<Link href={href} onClick={onNavigate}>
													<Image
														src={image.url}
														alt={image.alt}
														width={100}
														height={150}
													/>
												</Link>
											) : (
												<div
													className="cart-image-placeholder"
													aria-hidden="true"
												>
													ELIMAZ
												</div>
											)}
											<div className="cart-item-info">
												<h3>
													{product ? (
														<Link href={href} onClick={onNavigate}>
															{product.name}
														</Link>
													) : (
														"Sản phẩm không còn khả dụng"
													)}
												</h3>
												{variant && (
													<>
														<p className="muted">
															{variant.color} / {variant.size}
														</p>
														<strong>
															{money(priceOf(variant))}
															{priceOf(variant) < variant.unitPrice && (
																<s className="price-list">
																	{money(variant.unitPrice)}
																</s>
															)}
														</strong>
														<button
															type="button"
															className="text-link cart-edit-link"
															aria-label={"Đổi màu/size " + product?.name}
															disabled={busy}
															onClick={() => open("edit", line, product)}
														>
															Đổi màu / kích cỡ
														</button>
													</>
												)}
												{!variant ? (
													<p className="field-error">
														Sản phẩm không còn khả dụng. Vui lòng bỏ khỏi giỏ
														trước khi đặt. Các món khác vẫn được giữ.
													</p>
												) : line.quantity > variant.available ? (
													<div className="cart-stock-warning">
														<p className="kicker">Kiểm tra trước khi đặt</p>
														<p className="field-error">
															<strong>Số lượng khả dụng đã thay đổi.</strong>{" "}
															Chỉ còn {variant.available} sản phẩm; bạn đang
															chọn {line.quantity}. Bạn có thể giảm số lượng
															hoặc bỏ món này. Thêm giỏ trước đó không giữ hàng.
														</p>
														{variant.available > 0 && (
															<button
																type="button"
																className="text-link"
																onClick={() =>
																	update(
																		line,
																		Math.min(20, variant.available),
																		variant.available,
																	)
																}
															>
																Cập nhật còn {Math.min(20, variant.available)}
															</button>
														)}
													</div>
												) : null}
												<div className="cart-item-actions">
													<div className="quantity-control">
														<button
															type="button"
															className="icon-button"
															aria-label={
																"Giảm số lượng " + (product?.name ?? "sản phẩm")
															}
															disabled={busy || line.quantity <= 1 || !variant}
															onClick={() => {
																void mutate(() => reduceInCart(line));
															}}
														>
															<Minus size={16} />
														</button>
														<span aria-label="Số lượng">{line.quantity}</span>
														<button
															type="button"
															className="icon-button"
															aria-label={
																"Tăng số lượng " + (product?.name ?? "sản phẩm")
															}
															disabled={
																busy ||
																!variant ||
																line.quantity >= Math.min(20, variant.available)
															}
															onClick={() =>
																variant &&
																update(
																	line,
																	line.quantity + 1,
																	variant.available,
																)
															}
														>
															<Plus size={16} />
														</button>
													</div>
													<button
														type="button"
														className="text-link cart-remove-link"
														aria-label={"Bỏ " + (product?.name ?? "sản phẩm")}
														disabled={busy}
														onClick={() => open("remove", line, product)}
													>
														Xóa
													</button>
												</div>
												{variant && line.quantity > 1 && (
													<p className="cart-line-total">
														Thành tiền{" "}
														<strong>
															{money(priceOf(variant) * line.quantity)}
														</strong>
													</p>
												)}
											</div>
										</article>
									);
								})}
							</div>
							{!drawer && (
								<Link href="/san-pham" className="text-link cart-continue">
									← Tiếp tục mua sắm
								</Link>
							)}
							{error && (
								<p className="field-error" role="alert">
									{error}
								</p>
							)}
						</>
					)}
				</div>
				{lines.length > 0 && status === "ready" && (
					<aside className="cart-summary">
						<h2>Tóm tắt đơn hàng</h2>
						{freeShipThreshold && !missing && (
							<div className="freeship-progress">
								<p>
									{total >= freeShipThreshold ? (
										"Đơn đủ điều kiện miễn phí giao hàng."
									) : (
										<>
											Mua thêm{" "}
											<strong>{money(freeShipThreshold - total)}</strong> để
											được miễn phí giao hàng.
										</>
									)}
								</p>
								<span
									role="progressbar"
									aria-label="Tiến độ miễn phí giao hàng"
									aria-valuemin={0}
									aria-valuemax={freeShipThreshold}
									aria-valuenow={Math.min(total, freeShipThreshold)}
								>
									<span
										style={{
											width: `${Math.min(100, (total / freeShipThreshold) * 100)}%`,
										}}
									/>
								</span>
							</div>
						)}
						<div className="line-pair">
							<span>Tiền hàng</span>
							<span>{missing ? "Chưa xác định" : money(total)}</span>
						</div>
						<div className="line-pair">
							<span>Phí giao hàng</span>
							<span>Chờ xác nhận</span>
						</div>
						<div className="line-pair cart-subtotal">
							<span>Tạm tính tiền hàng</span>
							<strong>{missing ? "Chưa xác định" : money(total)}</strong>
						</div>
						<p className="cart-summary-note">
							Chọn địa chỉ và dịch vụ ở bước đặt hàng.
						</p>
						{drawer ? (
							<Link
								className="button w-full"
								href="/gio-hang"
								onClick={onNavigate}
							>
								Xem giỏ hàng
							</Link>
						) : busy ? (
							<p role="status">Đang cập nhật giỏ…</p>
						) : invalid ? (
							<p className="field-error" role="alert">
								Vui lòng cập nhật các sản phẩm chưa khả dụng trước khi đặt.
							</p>
						) : (
							<Link className="button w-full" href="/dat-hang">
								Tiếp tục đặt hàng
							</Link>
						)}
						{!drawer && (
							<a
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
								className="text-link cart-support-link"
							>
								Cần tư vấn? Chat với ELIMAZ
							</a>
						)}
						{drawer && (
							<button type="button" className="text-link" onClick={onNavigate}>
								Tiếp tục mua sắm
							</button>
						)}
					</aside>
				)}
				<Dialog
					variant="standard"
					title={
						action?.kind === "edit" ? "Đổi màu và kích cỡ" : "Xác nhận xóa"
					}
					open={action !== null}
					onOpenChange={(open) => {
						if (!open) setAction(null);
					}}
					returnFocusRef={returnFocus}
				>
					{action?.kind === "edit" && editing ? (
						<CartItemEditor
							key={action.line.variantId}
							product={editing}
							line={action.line}
							lines={lines}
							disabled={
								status !== "ready" ||
								!lines.some((l) => l.variantId === action.line.variantId)
							}
							busy={busy}
							error={actionError}
							onSave={commit}
							onCancel={() => setAction(null)}
						/>
					) : action?.kind === "remove" ? (
						<div className="cart-remove-confirm" aria-busy={busy}>
							<p>Xóa sản phẩm này khỏi giỏ hàng?</p>
							{actionError && (
								<p className="field-error" role="alert">
									{actionError}
								</p>
							)}
							<button
								className="button"
								type="button"
								disabled={busy}
								onClick={() => commit()}
							>
								{busy ? "Đang xóa…" : "Xóa khỏi giỏ"}
							</button>
							<button
								className="button secondary"
								type="button"
								disabled={busy}
								onClick={() => setAction(null)}
							>
								Giữ lại sản phẩm
							</button>
						</div>
					) : null}
				</Dialog>
			</div>
		</>
	);
}
