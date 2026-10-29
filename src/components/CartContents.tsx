"use client";
import {
	ArrowRight,
	Check,
	ChevronDown,
	Heart,
	Minus,
	Plus,
	ShoppingBag,
	Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { Fragment, useEffect, useRef, useState } from "react";
import { cartItems, useTrackOnce } from "../features/analytics/track";
import { type CartLine, itemsLabel } from "../features/cart/model";
import { setSkipped, useCartSkip } from "../features/cart/selection";
import {
	cartWriteMessage,
	confirmRemoveManyFromCart,
	reduceInCart,
	replaceInCart,
	restoreManyToCart,
	useCart,
} from "../features/cart/store";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { usePromotions, variantSale } from "../features/promotions/client";
import { useBottomBarSpace } from "../features/ui/bottom-bar";
import { toggleWishlist, useWishlist } from "../features/wishlist/store";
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
type Target = { line: CartLine; product?: PublicProduct };
/**
 * Lines just removed, kept for "Hoàn tác": since the 29/10 redesign a removal is confirmed first (owner: "phải thêm
 * pop confirm"), then the strip still offers to undo it for 6 seconds.
 */
type Removed = {
	items: { line: CartLine; index: number }[];
	text: string;
	/** Height of the removed row: the undo strip takes its place and shrinks from it, so nothing below jumps. */
	height: number;
	leaving?: boolean;
};
const UNDO_MS = 6000;
/** Below this many pieces left, the line says so ("Chỉ còn 2"). */
const LOW_STOCK = 3;
function message(error: unknown) {
	const browserMessage = cartWriteMessage(error);
	if (browserMessage) return browserMessage;
	return error instanceof Error && error.message === "CART_CHANGED"
		? "Giỏ đã thay đổi ở cửa sổ khác. Đóng bảng và mở lại để kiểm tra."
		: error instanceof Error && error.message === "INSUFFICIENT_AVAILABLE"
			? "Số lượng sau khi gộp vượt quá tồn hiện có. Vui lòng kiểm tra lại."
			: error instanceof Error && error.message === "WISHLIST_UNAVAILABLE"
				? "Chưa lưu được vào Yêu thích. Sản phẩm vẫn nằm trong giỏ; vui lòng thử lại."
				: "Không thể lưu giỏ hàng. Các lựa chọn cũ vẫn được giữ; vui lòng thử lại.";
}
const day = (iso: string) =>
	new Intl.DateTimeFormat("vi-VN", {
		day: "2-digit",
		month: "2-digit",
		timeZone: "Asia/Ho_Chi_Minh",
	}).format(new Date(Date.parse(iso) - 1));
function Tick({
	checked,
	mixed = false,
	disabled = false,
	label,
	children,
	onChange,
}: {
	checked: boolean;
	mixed?: boolean;
	disabled?: boolean;
	label?: string;
	children?: ReactNode;
	onChange: (checked: boolean) => void;
}) {
	return (
		<label className={"cart-tick" + (disabled ? " is-disabled" : "")}>
			<input
				type="checkbox"
				checked={checked}
				disabled={disabled}
				aria-label={label}
				ref={(el) => {
					if (el) el.indeterminate = mixed;
				}}
				onChange={(e) => onChange(e.currentTarget.checked)}
			/>
			<span className="cart-box" aria-hidden="true">
				{mixed ? <i /> : <Check />}
			</span>
			{children}
		</label>
	);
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
		skip = useCartSkip(),
		wishlist = useWishlist(),
		{ items, status, retry } = useProducts(lines.map((l) => l.variantId));
	const [error, setError] = useState(""),
		[action, setAction] = useState<Action | null>(null),
		[actionError, setActionError] = useState(""),
		[confirm, setConfirm] = useState<Target[] | null>(null);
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
	const resolved = lines.map((line, index) => {
		const product = items.find((p) =>
			p.variants.some((v) => v.id === line.variantId),
		);
		const variant = product?.variants.find((v) => v.id === line.variantId);
		return { line, index, product, variant };
	});
	useTrackOnce("view_cart", status === "ready" && lines.length > 0, () => {
		const list = cartItems(lines, items, priceOf);
		return {
			value: list.reduce((n, i) => n + i.price * i.quantity, 0),
			items: list,
		};
	});
	// A line that cannot be bought now (stopped selling, or none of that colour/size left) cannot be ticked: it waits
	// under "Tạm hết hàng" and stays out of the order and the totals.
	const buyable = resolved.filter((x) => x.variant && x.variant.available > 0),
		soldOut = resolved.filter((x) => !x.variant || x.variant.available <= 0),
		picked = buyable.filter((x) => !skip.has(x.line.variantId)),
		allPicked = buyable.length > 0 && picked.length === buyable.length,
		total = picked.reduce(
			(sum, x) => sum + (x.variant ? priceOf(x.variant) : 0) * x.line.quantity,
			0,
		),
		listTotal = picked.reduce(
			(sum, x) => sum + (x.variant?.unitPrice ?? 0) * x.line.quantity,
			0,
		),
		saved = listTotal - total,
		count = picked.reduce((n, x) => n + x.line.quantity, 0),
		gap = freeShipThreshold ? Math.max(0, freeShipThreshold - total) : 0,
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
		// A ticked line asking for more than is left must be fixed (or unticked) before ordering.
		invalid = picked.some(
			(x) => x.variant && x.line.quantity > x.variant.available,
		);
	const ids = lines.map((l) => l.variantId);
	function pick(targets: Target[], on: boolean) {
		setSkipped(
			targets.map((t) => t.line.variantId),
			!on,
			ids,
		);
	}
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
	// The removed row is gone: keyboard focus moves to "Hoàn tác" in the same spot, without scrolling the page.
	const removedId =
		removed && !removed.leaving ? removed.items[0]?.line.variantId : "";
	useEffect(() => {
		if (removedId) undoButton.current?.focus({ preventScroll: true });
	}, [removedId]);
	const rowHeight = useRef(0);
	function ask(targets: Target[], from?: HTMLElement | null) {
		rowHeight.current =
			targets.length === 1
				? (from?.closest<HTMLElement>(".cart-item")?.offsetHeight ?? 0)
				: 0;
		returnFocus.current = from ?? null;
		setError("");
		setConfirm(targets);
	}
	function remove(targets: Target[], toWishlist: boolean) {
		const height = rowHeight.current;
		setConfirm(null);
		const list = targets
			.map((t) => ({
				...t,
				index: lines.findIndex((l) => l.variantId === t.line.variantId),
			}))
			.sort((a, b) => a.index - b.index);
		const one = list.length === 1 ? list[0].product?.name : undefined;
		void mutate(
			async () => {
				// Saved first: if the wishlist cannot be reached, nothing leaves the cart.
				if (toWishlist)
					for (const t of list)
						if (t.product && !wishlist.some((w) => w.slug === t.product?.slug))
							await toggleWishlist({
								slug: t.product.slug,
								variantId: t.line.variantId,
							});
				await confirmRemoveManyFromCart(list.map((t) => t.line));
			},
			() =>
				setRemoved({
					items: list.map((t) => ({ line: { ...t.line }, index: t.index })),
					text:
						(toWishlist ? "Đã chuyển vào Yêu thích " : "Đã xóa ") +
						(one ?? `${list.length} sản phẩm`),
					height,
				}),
		);
	}
	function undo() {
		if (!removed) return;
		const back = removed.items;
		void mutate(
			() => restoreManyToCart(back),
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
	const undoAt = removed?.items[0]?.index ?? -1;
	const undoBar = removed && (
		<div
			className={"cart-undo" + (removed.leaving ? " is-leaving" : "")}
			role="status"
			style={{ "--from-h": `${removed.height}px` } as React.CSSProperties}
		>
			<span>{removed.text}</span>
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
	const freeship = freeShipThreshold && (
		<div
			className={"freeship-progress" + (gap > 0 ? "" : " is-free")}
			role="status"
		>
			<p>
				{gap > 0 ? (
					<>
						Mua thêm <strong>{money(gap)}</strong> để được miễn phí giao hàng.
					</>
				) : (
					<>
						<Check aria-hidden="true" />
						Đơn đủ điều kiện miễn phí giao hàng.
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
	);
	const orderButton = (dock: boolean) =>
		busy ? (
			// Same size as the button it stands in for, so the summary does not shrink.
			<span
				className={"button buy" + (dock ? "" : " w-full")}
				aria-disabled="true"
				role="status"
			>
				Đang cập nhật…
			</span>
		) : invalid ? (
			dock ? (
				<a className="button secondary" href="#cart-items">
					Kiểm tra giỏ
				</a>
			) : (
				<p className="field-error" role="alert">
					Vui lòng cập nhật số lượng các món đã chọn trước khi đặt.
				</p>
			)
		) : count === 0 ? (
			<button
				type="button"
				className={"button buy" + (dock ? "" : " w-full")}
				disabled
			>
				{dock ? "Chọn món" : "Chọn món để đặt hàng"}
			</button>
		) : (
			<Link className={"button buy" + (dock ? "" : " w-full")} href="/dat-hang">
				Đặt hàng ({count}){!dock && <ArrowRight aria-hidden="true" />}
			</Link>
		);
	const row = ({
		line,
		index,
		product,
		variant,
	}: (typeof resolved)[number]) => {
		const image =
			product && variant
				? product.galleryByColor[variant.color]?.[0]
				: undefined;
		const href = product
			? "/san-pham/" +
				product.slug +
				(variant ? "?mau=" + encodeURIComponent(variant.color) : "")
			: "/san-pham";
		const out = !variant || variant.available <= 0;
		const on = !out && !skip.has(line.variantId);
		const sale = variant ? variantSale(promotions, variant) : undefined;
		const now = variant ? priceOf(variant) : 0;
		const off =
			variant && now < variant.unitPrice
				? Math.round((1 - now / variant.unitPrice) * 100)
				: 0;
		const short = !!variant && !out && line.quantity > variant.available;
		const name = product?.name ?? "sản phẩm";
		const otherSizes =
			!!product &&
			product.variants.some((v) => v.id !== line.variantId && v.available > 0);
		return (
			<Fragment key={line.variantId}>
				{undoAt === index && undoBar}
				<article
					className={
						"cart-item" + (on ? "" : " is-off") + (out ? " is-out" : "")
					}
				>
					<Tick
						checked={on}
						disabled={out || busy}
						label={"Chọn mua " + name}
						onChange={(v) => pick([{ line, product }], v)}
					/>
					<div className="cart-photo">
						{off > 0 && <span className="cart-off">−{off}%</span>}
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
							<div className="cart-image-placeholder" aria-hidden="true">
								ELIMAZ
							</div>
						)}
					</div>
					<div className="cart-item-info">
						<div className="cart-item-top">
							<h3>
								{product ? (
									<Link href={href} onClick={onNavigate}>
										{product.name}
									</Link>
								) : (
									"Sản phẩm không còn khả dụng"
								)}
							</h3>
							<button
								type="button"
								className="icon-button cart-remove"
								aria-label={"Bỏ " + name}
								disabled={busy}
								onClick={(e) => ask([{ line, product }], e.currentTarget)}
							>
								<Trash2 aria-hidden="true" />
							</button>
						</div>
						{variant && (
							<button
								type="button"
								className="cart-variant"
								aria-label={"Đổi màu/size " + product?.name}
								disabled={busy}
								onClick={() => open("edit", line, product)}
							>
								{variant.color} / {variant.size}
								<ChevronDown aria-hidden="true" />
							</button>
						)}
						{variant && (
							<p className={"cart-price" + (off ? " is-sale" : "")}>
								<strong>{money(now)}</strong>
								{off > 0 && (
									<s className="price-list">{money(variant.unitPrice)}</s>
								)}
							</p>
						)}
						{!out &&
							(off > 0 || (variant && variant.available <= LOW_STOCK)) &&
							!short && (
								<p className="cart-tags">
									{off > 0 && (
										<span className="cart-tag is-sale">
											Giảm {off}%
											{sale?.endsAt ? ` đến ${day(sale.endsAt)}` : ""}
										</span>
									)}
									{variant && variant.available <= LOW_STOCK && (
										<span className="cart-tag">
											Chỉ còn {variant.available}
										</span>
									)}
								</p>
							)}
						{!variant ? (
							<p className="cart-alert">
								Sản phẩm không còn bán. Các món khác vẫn được giữ.
							</p>
						) : out ? (
							<p className="cart-alert">
								Hết {variant.color} / size {variant.size}.
								{otherSizes && (
									<button
										type="button"
										className="text-link"
										disabled={busy}
										onClick={() => open("edit", line, product)}
									>
										Chọn màu hoặc size khác
									</button>
								)}
							</p>
						) : short ? (
							<div className="cart-stock-warning">
								<p className="kicker">Kiểm tra trước khi đặt</p>
								<p className="field-error">
									<strong>Số lượng khả dụng đã thay đổi.</strong> Chỉ còn{" "}
									{variant.available} sản phẩm; bạn đang chọn {line.quantity}.
									Bạn có thể giảm số lượng hoặc bỏ món này. Thêm giỏ trước đó
									không giữ hàng.
								</p>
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
							</div>
						) : null}
						{!out && (
							<div className="cart-item-actions">
								<div className="quantity-control">
									<button
										type="button"
										className="icon-button"
										aria-label={"Giảm số lượng " + name}
										disabled={busy}
										onClick={(e) =>
											line.quantity <= 1
												? ask([{ line, product }], e.currentTarget)
												: void mutate(() => reduceInCart(line))
										}
									>
										<Minus size={16} />
									</button>
									<span aria-label="Số lượng">{line.quantity}</span>
									<button
										type="button"
										className="icon-button"
										aria-label={"Tăng số lượng " + name}
										disabled={
											busy ||
											!variant ||
											line.quantity >= Math.min(20, variant.available)
										}
										onClick={() =>
											variant &&
											update(line, line.quantity + 1, variant.available)
										}
									>
										<Plus size={16} />
									</button>
								</div>
								{variant && line.quantity > 1 && (
									<p className="cart-line-total">
										Thành tiền <strong>{money(now * line.quantity)}</strong>
									</p>
								)}
							</div>
						)}
					</div>
				</article>
			</Fragment>
		);
	};
	const targets = (list: typeof resolved) =>
		list.map(({ line, product }) => ({ line, product }));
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
							{freeship}
							{buyable.length > 0 && (
								<div className="cart-select-row">
									<Tick
										checked={allPicked}
										mixed={picked.length > 0 && !allPicked}
										disabled={busy}
										onChange={() => pick(targets(buyable), !allPicked)}
									>
										Chọn tất cả ({buyable.length})
									</Tick>
									<button
										type="button"
										className="text-link cart-remove-picked"
										disabled={busy || picked.length === 0}
										onClick={(e) => ask(targets(picked), e.currentTarget)}
									>
										Xóa đã chọn ({picked.length})
									</button>
								</div>
							)}
							<div className="cart-items" id="cart-items">
								{buyable.map(row)}
								{soldOut.length > 0 && (
									<p className="cart-group-title">
										Tạm hết hàng ({soldOut.length})
									</p>
								)}
								{soldOut.map(row)}
								{removed && undoAt >= lines.length && undoBar}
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
						<div className="line-pair">
							<span>Tiền hàng ({count} món)</span>
							<span>{money(listTotal)}</span>
						</div>
						{saved > 0 && (
							<div className="line-pair discount">
								<span>Giảm giá</span>
								<span>−{money(saved)}</span>
							</div>
						)}
						<div className="line-pair">
							<span>Phí giao hàng</span>
							<span>
								{freeShipThreshold && count > 0 && gap === 0
									? "Miễn phí"
									: "Tính ở bước đặt hàng"}
							</span>
						</div>
						<div className="line-pair cart-subtotal">
							<span>Tạm tính</span>
							<span>{money(total)}</span>
						</div>
						{saved > 0 && (
							<p className="cart-saved">Bạn tiết kiệm {money(saved)}</p>
						)}
						{drawer ? (
							<Link
								className="button buy w-full"
								href="/gio-hang"
								onClick={onNavigate}
							>
								Xem giỏ hàng
							</Link>
						) : (
							orderButton(false)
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
						{buyable.length > 0 ? (
							<Tick
								checked={allPicked}
								mixed={picked.length > 0 && !allPicked}
								disabled={busy}
								label="Chọn tất cả"
								onChange={() => pick(targets(buyable), !allPicked)}
							>
								<span className="cart-tick-text" aria-hidden="true">
									Tất cả
								</span>
							</Tick>
						) : (
							<span />
						)}
						<div className="cart-total-text">
							<span>Tạm tính ({count} món)</span>
							<strong>{money(total)}</strong>
							{saved > 0 && (
								<small className="cart-total-saved">
									Tiết kiệm {money(saved)}
								</small>
							)}
						</div>
						{orderButton(true)}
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
				<Dialog
					variant="standard"
					title={
						confirm && confirm.length > 1
							? `Xóa ${confirm.length} sản phẩm đã chọn?`
							: "Xóa sản phẩm này khỏi giỏ?"
					}
					open={confirm !== null}
					onOpenChange={(open) => {
						if (!open) setConfirm(null);
					}}
					returnFocusRef={returnFocus}
				>
					{confirm && (
						<div className="cart-confirm">
							<div className="cart-confirm-who">
								<span className="cart-confirm-photos">
									{confirm.slice(0, 4).map(({ line, product }) => {
										const v = product?.variants.find(
											(x) => x.id === line.variantId,
										);
										const img = v
											? product?.galleryByColor[v.color]?.[0]
											: undefined;
										return img ? (
											<Image
												key={line.variantId}
												src={img.url}
												alt=""
												width={56}
												height={75}
											/>
										) : (
											<span
												key={line.variantId}
												className="cart-image-placeholder"
											/>
										);
									})}
								</span>
								<span>
									<strong>
										{confirm
											.slice(0, 2)
											.map((t) => t.product?.name ?? "Sản phẩm")
											.join(", ")}
										{confirm.length > 2 ? "…" : ""}
									</strong>
									{confirm.length === 1 &&
										(() => {
											const t = confirm[0];
											const v = t.product?.variants.find(
												(x) => x.id === t.line.variantId,
											);
											return (
												<small>
													{v ? `${v.color} / ${v.size} · ` : ""}SL{" "}
													{t.line.quantity}
												</small>
											);
										})()}
								</span>
							</div>
							<div className="cart-confirm-actions">
								{confirm.some((t) => t.product) && (
									<button
										type="button"
										className="button secondary"
										onClick={() => remove(confirm, true)}
									>
										<Heart aria-hidden="true" />
										Chuyển vào Yêu thích
									</button>
								)}
								<button
									type="button"
									className="button"
									onClick={() => remove(confirm, false)}
								>
									Xóa
								</button>
							</div>
							<button
								type="button"
								className="text-link cart-confirm-keep"
								onClick={() => setConfirm(null)}
							>
								Giữ lại trong giỏ
							</button>
						</div>
					)}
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
