"use client";
import { Minus, Plus, ShoppingBag } from "lucide-react";
import type { ReactNode } from "react";
import { Fragment, useEffect, useRef, useState } from "react";
import { cartItems, useTrackOnce } from "../features/analytics/track";
import { type CartLine, itemsLabel } from "../features/cart/model";
import {
	cartWriteMessage,
	confirmRemoveFromCart,
	reduceInCart,
	replaceInCart,
	restoreToCart,
	useCart,
} from "../features/cart/store";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { usePromotions, variantSale } from "../features/promotions/client";
import { useBottomBarSpace } from "../features/ui/bottom-bar";
import { CartItemEditor } from "./CartItemEditor";
import { Dialog } from "./Dialog";
import Image from "./Photo";
import { money } from "./ProductCard";
import { QuickAdd } from "./QuickAdd";
import Link from "./SmartLink";

type Action = {
	kind: "edit";
	line: CartLine;
	product?: PublicProduct;
};
/** The line just removed, kept for "Hoàn tác" (approved 2026-10-24: remove at once, undo for 6 seconds). */
type Removed = {
	line: CartLine;
	index: number;
	name: string;
	/** Height of the removed row: the undo strip takes its place and shrinks from it, so nothing below jumps. */
	height: number;
	leaving?: boolean;
};
const UNDO_MS = 6000;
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
	addOns = [],
}: {
	drawer?: boolean;
	onNavigate?: () => void;
	intro?: ReactNode;
	freeShipThreshold?: number;
	/** Best sellers in stock; under the threshold the cart offers those not already in it. */
	addOns?: PublicProduct[];
}) {
	const lines = useCart(),
		{ items, status, retry } = useProducts(lines.map((l) => l.variantId));
	const [error, setError] = useState(""),
		[action, setAction] = useState<Action | null>(null),
		[actionError, setActionError] = useState("");
	const [busy, setBusy] = useState(false);
	const writing = useRef(false),
		totalBar = useRef<HTMLDivElement>(null);
	useBottomBarSpace(totalBar);
	// Display uses the running flash price (spec 22/Q05); checkout re-prices on the server.
	const promotions = usePromotions();
	const priceOf = (v: { id: string; unitPrice: number }) =>
		variantSale(promotions, v)?.price ?? v.unitPrice;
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
	useTrackOnce("view_cart", status === "ready" && lines.length > 0, () => {
		const list = cartItems(lines, items, priceOf);
		return {
			value: list.reduce((n, i) => n + i.price * i.quantity, 0),
			items: list,
		};
	});
	const total = resolved.reduce(
			(sum, x) => sum + (x.variant ? priceOf(x.variant) : 0) * x.line.quantity,
			0,
		),
		missing = resolved.some((x) => !x.variant),
		count = lines.reduce((n, l) => n + l.quantity, 0),
		gap =
			freeShipThreshold && !missing
				? Math.max(0, freeShipThreshold - total)
				: 0,
		inCart = new Set(resolved.map((x) => x.product?.id)),
		pool = addOns.filter((p) => !inCart.has(p.id)),
		lowest = (p: PublicProduct) =>
			Math.min(
				...p.variants.filter((v) => v.available > 0).map((v) => priceOf(v)),
			),
		// Prefer items that close the gap on their own; fill up with the next best sellers.
		suggestions =
			gap > 0 && !drawer
				? [
						...pool.filter((p) => lowest(p) >= gap),
						...pool.filter((p) => lowest(p) < gap),
					].slice(0, 4)
				: [],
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
	const [removed, setRemoved] = useState<Removed | null>(null),
		undoButton = useRef<HTMLButtonElement>(null);
	// 6 s to change one's mind, then the strip folds away (220 ms) instead of vanishing in one frame.
	useEffect(() => {
		if (!removed) return;
		const timer = setTimeout(
			() =>
				removed.leaving
					? setRemoved(null)
					: setRemoved({ ...removed, leaving: true }),
			removed.leaving ? 220 : UNDO_MS,
		);
		return () => clearTimeout(timer);
	}, [removed]);
	// The pressed "Xóa" is gone: keyboard focus moves to "Hoàn tác" in the same spot, without scrolling the page.
	const removedId = removed && !removed.leaving ? removed.line.variantId : "";
	useEffect(() => {
		if (removedId) undoButton.current?.focus({ preventScroll: true });
	}, [removedId]);
	function remove(line: CartLine, product?: PublicProduct, height = 0) {
		const index = lines.findIndex((l) => l.variantId === line.variantId);
		void mutate(
			() => confirmRemoveFromCart(line),
			() =>
				setRemoved({
					line: { ...line },
					index,
					name: product?.name ?? "sản phẩm",
					height,
				}),
		);
	}
	function undo() {
		if (!removed) return;
		const { line, index } = removed;
		void mutate(
			() => restoreToCart(line, index),
			() => setRemoved(null),
		);
	}
	function update(line: CartLine, quantity: number, available: number) {
		void mutate(() => replaceInCart(line, { ...line, quantity }, available));
	}
	function commit(variantId?: string, available = 0) {
		if (!action) return;
		const current = action;
		void mutate(
			() =>
				variantId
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
	const undoBar = removed && (
		<div
			className={"cart-undo" + (removed.leaving ? " is-leaving" : "")}
			role="status"
			style={{ "--from-h": `${removed.height}px` } as React.CSSProperties}
		>
			<span>
				Đã xóa <strong>{removed.name}</strong>
			</span>
			<button
				type="button"
				className="text-link"
				ref={undoButton}
				disabled={busy}
				onClick={undo}
			>
				Hoàn tác
			</button>
		</div>
	);
	if (!lines.length && !drawer)
		return (
			<div className="state-page">
				{undoBar}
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
							<p className="cart-item-count">{itemsLabel(lines)}</p>
							<div className="cart-items" id="cart-items">
								{resolved.map(({ line, product, variant }, i) => {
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
										<Fragment key={line.variantId}>
											{removed?.index === i && undoBar}
											<article className="cart-item">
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
																hoặc bỏ món này. Thêm giỏ trước đó không giữ
																hàng.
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
																	"Giảm số lượng " +
																	(product?.name ?? "sản phẩm")
																}
																disabled={
																	busy || line.quantity <= 1 || !variant
																}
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
																	"Tăng số lượng " +
																	(product?.name ?? "sản phẩm")
																}
																disabled={
																	busy ||
																	!variant ||
																	line.quantity >=
																		Math.min(20, variant.available)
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
															onClick={(e) =>
																remove(
																	line,
																	product,
																	e.currentTarget.closest<HTMLElement>(
																		".cart-item",
																	)?.offsetHeight,
																)
															}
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
										</Fragment>
									);
								})}
								{removed && removed.index >= resolved.length && undoBar}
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
								{!drawer && gap > 0 && suggestions.length > 0 && (
									<a className="freeship-gap-link" href="#mua-them">
										Xem món giúp bạn được miễn phí giao
									</a>
								)}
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
							<span>{missing ? "Chưa xác định" : money(total)}</span>
						</div>
						<p className="cart-summary-note">
							Chọn địa chỉ và dịch vụ ở bước đặt hàng.
						</p>
						{drawer ? (
							<Link
								className="button buy w-full"
								href="/gio-hang"
								onClick={onNavigate}
							>
								Xem giỏ hàng
							</Link>
						) : busy ? (
							// Same size as the button it stands in for, so the summary does not shrink.
							<span
								className="button buy w-full"
								aria-disabled="true"
								role="status"
							>
								Đang cập nhật…
							</span>
						) : invalid ? (
							<p className="field-error" role="alert">
								Vui lòng cập nhật các sản phẩm chưa khả dụng trước khi đặt.
							</p>
						) : (
							<Link className="button buy w-full" href="/dat-hang">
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
				{!drawer && lines.length > 0 && status === "ready" && (
					<div className="cart-total-bar" ref={totalBar}>
						<div className="cart-total-text">
							<span>Tạm tính · {itemsLabel(lines)}</span>
							<strong>{missing ? "Chưa xác định" : money(total)}</strong>
							{freeShipThreshold && !missing && (
								<small
									className={gap > 0 ? "cart-total-gap" : "cart-total-free"}
								>
									{gap > 0
										? `Mua thêm ${money(gap)} để được miễn phí giao`
										: "Miễn phí giao hàng"}
								</small>
							)}
						</div>
						{busy ? (
							<span className="button buy" aria-disabled="true">
								Đang cập nhật…
							</span>
						) : invalid ? (
							<a className="button secondary" href="#cart-items">
								Kiểm tra giỏ
							</a>
						) : (
							<Link className="button buy" href="/dat-hang">
								Đặt hàng
							</Link>
						)}
					</div>
				)}
				<Dialog
					variant="standard"
					title="Đổi màu và kích cỡ"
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
					) : null}
				</Dialog>
			</div>
			{suggestions.length > 0 && status === "ready" && (
				<section
					className="cart-addons"
					id="mua-them"
					aria-labelledby="addons-heading"
				>
					<h2 id="addons-heading">Mua thêm để được miễn phí giao</h2>
					<p>
						Còn thiếu {money(gap)}. Các mẫu bán chạy dưới đây giúp đơn đạt mức
						miễn phí giao.
					</p>
					<div className="addon-grid">
						{suggestions.map((p) => {
							const photo = Object.values(p.galleryByColor)[0]?.[0];
							return (
								<article className="addon-card" key={p.id}>
									<Link href={"/san-pham/" + p.slug} className="addon-photo">
										{photo && (
											<Image
												src={photo.url}
												alt={photo.alt}
												fill
												sizes="(min-width:1000px) 220px, 45vw"
											/>
										)}
									</Link>
									<p className="addon-name">
										<Link href={"/san-pham/" + p.slug}>{p.name}</Link>
									</p>
									<strong>{money(lowest(p))}</strong>
									<QuickAdd product={p} toast={false} className="addon-add" />
								</article>
							);
						})}
					</div>
				</section>
			)}
		</>
	);
}
