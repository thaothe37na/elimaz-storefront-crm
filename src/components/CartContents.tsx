"use client";
import type { CSSProperties, ReactNode } from "react";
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
import { colorLabel } from "../features/catalog/swatch";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { usePromotions, variantSale } from "../features/promotions/client";
import { dropdownBeside } from "../features/ui/anchor";
import { useBottomBarSpace } from "../features/ui/bottom-bar";
import { useOutOfSight } from "../features/ui/out-of-sight";
import { toggleWishlist, useWishlist } from "../features/wishlist/store";
import { AddonCard } from "./AddonCard";
import { CartItemEditor } from "./CartItemEditor";
import { Dialog } from "./Dialog";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Image from "./Photo";
import { money, ProductCard } from "./ProductCard";
import Link from "./SmartLink";
import { payLine } from "../features/content/config";
import { useBankQr, useSupport } from "./SupportContext";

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
/** Last day of a sale as the lab writes it, "20/11" (Intl's vi-VN pattern gives "20-11"). */
const day = (iso: string) => {
	const parts = new Intl.DateTimeFormat("en-GB", {
		day: "2-digit",
		month: "2-digit",
		timeZone: "Asia/Ho_Chi_Minh",
	}).formatToParts(new Date(Date.parse(iso) - 1));
	const v = (t: string) => parts.find((x) => x.type === t)?.value;
	return `${v("day")}/${v("month")}`;
};
/** Lab tick: a plain checkbox; with text it is the "chk" row, alone the per-line "lchk". */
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
		<label
			className={
				(children ? "chk" : "lchk") +
				" cart-tick" +
				(disabled ? " is-disabled" : "")
			}
		>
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
			{children && " "}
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
	const support = useSupport();
	const bankQr = useBankQr();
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
		totalBar = useRef<HTMLDivElement>(null),
		summary = useRef<HTMLElement>(null);
	useBottomBarSpace(totalBar);
	// Laptop: the total bar slides in while the summary's order button is out of sight.
	const summaryHidden = useOutOfSight(summary, ".btn-buy, .field-error");
	// Display uses the running flash price (spec 22/Q05); checkout re-prices on the server.
	const promotions = usePromotions();
	const priceOf = (v: { id: string; unitPrice: number }) =>
		variantSale(promotions, v)?.price ?? v.unitPrice;
	const [editAt, setEditAt] = useState<CSSProperties>();
	const [confirmAt, setConfirmAt] = useState<CSSProperties>();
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
	// A line with no price yet in the CRM (0 ₫) is not for sale (owner 04/11): it waits with the sold-out lines.
	const buyable = resolved.filter(
			(x) => x.variant && x.variant.available > 0 && x.variant.unitPrice > 0,
		),
		soldOut = resolved.filter(
			(x) => !x.variant || x.variant.available <= 0 || x.variant.unitPrice <= 0,
		),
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
		// With nothing ticked there is no order yet: no "mua thêm" offer (07/11 audit G3-03).
		suggestions =
			gap > 0 && !drawer && picked.length > 0
				? [
						...pool.filter((p) => lowest(p) >= gap),
						...pool.filter((p) => lowest(p) < gap),
					].slice(0, 6)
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
	function open(
		kind: Action["kind"],
		line: CartLine,
		product?: PublicProduct,
		from?: HTMLElement,
	) {
		returnFocus.current =
			from ??
			(document.activeElement instanceof HTMLElement
				? document.activeElement
				: null);
		// Laptops: "Đổi màu và kích cỡ" opens as a list right under the colour/size button (owner 04/11).
		setEditAt(kind === "edit" ? dropdownBeside(from, 344, 330) : undefined);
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
		// Laptops (owner 04/11, review P8): removing one line asks in a small box right by its ✕.
		setConfirmAt(
			targets.length === 1 ? dropdownBeside(from, 320, 190) : undefined,
		);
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
			className={"undo cart-undo" + (removed.leaving ? " is-leaving" : "")}
			role="status"
			style={{ "--from-h": `${removed.height}px` } as React.CSSProperties}
		>
			<span>{removed.text}</span>
			<button
				type="button"
				className="lnk"
				ref={undoButton}
				disabled={busy}
				onClick={undo}
			>
				<Icon name="undo" /> Hoàn tác
			</button>
		</div>
	);
	if (!lines.length && !drawer)
		return (
			<>
				{intro}
				{undoBar}
				<StateBlock
					icon="bag"
					title="Giỏ hàng còn trống"
					text="Khám phá sản phẩm mới và chọn món bạn yêu thích."
				>
					<Link href="/san-pham" className="btn btn-dark" onClick={onNavigate}>
						Khám phá sản phẩm
					</Link>
				</StateBlock>
				{addOns.length > 0 && (
					<section className="sec wrapx" aria-labelledby="empty-like">
						<div className="sec-h">
							<h2 className="h-disp" id="empty-like">
								Có thể bạn thích
							</h2>
						</div>
						<div className="grid rows-1">
							{/* The first photos are the empty cart's largest content: load them first (LCP). */}
							{addOns.slice(0, 6).map((p, i) => (
								<ProductCard key={p.id} product={p} priority={i < 2} />
							))}
						</div>
					</section>
				)}
			</>
		);
	// 07/11 audit G3-03: with nothing ticked the bar said "Mua thêm 498.000 ₫" beside a 2,6 million ₫ cart.
	const freeship =
		freeShipThreshold &&
		(picked.length === 0 ? (
			<p className="ship freeship-progress pick-none" role="status">
				Chọn món để tính tiền và phí giao.
			</p>
		) : (
			<div
				className={"ship freeship-progress" + (gap > 0 ? "" : " ok is-free")}
				role="status"
			>
				<span>
					{gap > 0 ? (
						<>
							Mua thêm <b>{money(gap)}</b> để được miễn phí giao hàng.
						</>
					) : (
						<>
							<Icon name="check" /> Đơn đủ điều kiện miễn phí giao hàng.
						</>
					)}
				</span>
				<div
					className="b"
					role="progressbar"
					aria-label="Tiến độ miễn phí giao hàng"
					aria-valuemin={0}
					aria-valuemax={freeShipThreshold}
					aria-valuenow={Math.min(total, freeShipThreshold)}
				>
					<i
						style={{
							width: `${Math.min(100, (total / freeShipThreshold) * 100)}%`,
						}}
					/>
				</div>
				{!drawer && gap > 0 && suggestions.length > 0 && (
					<a className="lnk freeship-gap-link" href="#mua-them">
						Xem món giúp bạn được miễn phí giao
					</a>
				)}
			</div>
		));

	const orderButton = (dock: boolean) =>
		busy ? (
			// Same size as the button it stands in for, so the summary does not shrink.
			<span
				className="btn btn-buy button buy"
				aria-disabled="true"
				role="status"
			>
				Đang cập nhật…
			</span>
		) : invalid ? (
			dock ? (
				<a className="btn btn-line" href="#cart-items">
					Kiểm tra giỏ
				</a>
			) : (
				<p className="ferr field-error" role="alert">
					Vui lòng cập nhật số lượng các món đã chọn trước khi đặt.
				</p>
			)
		) : count === 0 ? (
			<button type="button" className="btn btn-buy button buy" disabled>
				{dock ? "Chọn món" : "Chọn món để đặt hàng"}
			</button>
		) : (
			<Link className="btn btn-buy button buy" href="/dat-hang">
				Đặt hàng ({count}){!dock && <Icon name="arrow" />}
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
		const unpriced = !!variant && variant.unitPrice <= 0;
		const out = !variant || variant.available <= 0 || unpriced;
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
			product.variants.some(
				(v) => v.id !== line.variantId && v.available > 0 && v.unitPrice > 0,
			);
		// Lab cart line (line2): tick, photo (with the discount), name and ×, colour · size button, tags or the stock
		// note, then quantity and the line total.
		return (
			<Fragment key={line.variantId}>
				{undoAt === index && undoBar}
				<article
					className={
						"line line2 cart-item" +
						(on ? "" : " is-off") +
						(out ? " gone is-out" : "")
					}
				>
					<Tick
						checked={on}
						disabled={out || busy}
						label={"Chọn mua " + name}
						onChange={(v) => pick([{ line, product }], v)}
					/>
					{image ? (
						<Link href={href} className="th cart-photo" onClick={onNavigate}>
							<Image src={image.url} alt={image.alt} fill sizes="100px" />
							{off > 0 && <span className="tagd2">−{off}%</span>}
						</Link>
					) : (
						<span className="th cart-photo">
							<span className="noimg sm" aria-hidden="true">
								ELIMAZ
							</span>
						</span>
					)}
					<div className="lbody">
						<div className="ltop">
							<h3 className="nm">
								{product ? (
									<Link href={href} onClick={onNavigate}>
										{product.name}
									</Link>
								) : (
									"Món này đã ngừng bán"
								)}
							</h3>
							<button
								type="button"
								className="tap rmv cart-remove"
								aria-label={"Bỏ " + name}
								disabled={busy}
								onClick={(e) => ask([{ line, product }], e.currentTarget)}
							>
								<Icon name="x" />
							</button>
						</div>
						{variant && (
							<button
								type="button"
								className="vbtn cart-variant"
								// Keeps the live name first ("Đổi màu/size …"); the visible text follows so the name still contains it.
								aria-label={`Đổi màu/size ${product?.name}: ${colorLabel(variant.color)} · Size ${variant.size}`}
								disabled={busy}
								onClick={(e) => open("edit", line, product, e.currentTarget)}
							>
								{colorLabel(variant.color)} · Size {variant.size}{" "}
								<Icon name="down" />
							</button>
						)}

						{!out &&
							(off > 0 || (variant && variant.available <= LOW_STOCK)) &&
							!short && (
								<div className="ltags cart-tags">
									{off > 0 && (
										<span className="ltag sale">
											Giảm {off}%
											{sale?.endsAt ? ` đến ${day(sale.endsAt)}` : ""}
										</span>
									)}
									{variant && variant.available <= LOW_STOCK && (
										<span className="ltag">Chỉ còn {variant.available}</span>
									)}
								</div>
							)}
						{!variant ? (
							<p className="msg cart-alert">
								Các món khác trong giỏ vẫn được giữ.
							</p>
						) : out ? (
							<p className="msg bad inl cart-alert">
								{unpriced
									? "Chưa mở bán."
									: `Hết màu ${colorLabel(variant.color)} · size ${variant.size}.`}
								{otherSizes && (
									<button
										type="button"
										className="lnk"
										disabled={busy}
										onClick={(e) =>
											open("edit", line, product, e.currentTarget)
										}
									>
										Chọn màu hoặc size khác
									</button>
								)}
							</p>
						) : short ? (
							<div className="warnbox cart-stock-warning" role="alert">
								<b>Kiểm tra trước khi đặt</b>
								<span className="field-error">
									Số lượng khả dụng đã thay đổi. Chỉ còn {variant.available} sản
									phẩm; bạn đang chọn {line.quantity}. Bạn có thể giảm số lượng
									hoặc bỏ món này. Thêm giỏ trước đó không giữ hàng.
								</span>
								<button
									type="button"
									className="btn btn-line sm"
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
							<div className="row cart-item-actions">
								<div className="qty quantity-control">
									<button
										type="button"
										className="tap"
										aria-label={"Giảm số lượng " + name}
										disabled={busy}
										onClick={(e) =>
											line.quantity <= 1
												? ask([{ line, product }], e.currentTarget)
												: void mutate(() => reduceInCart(line))
										}
									>
										<Icon name="minus" />
									</button>
									<span aria-label="Số lượng">{line.quantity}</span>
									<button
										type="button"
										className="tap"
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
										<Icon name="plus" />
									</button>
								</div>
								{variant && (
									<div className="lsum cart-line-total">
										<small>Thành tiền</small>
										<span className={"money" + (off > 0 ? " sale" : "")}>
											{money(now * line.quantity)}
										</span>
									</div>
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
	// Lab cart (cartFull): free-ship bar, select-all row, lines, "Tạm hết hàng", continue link, add-ons; the summary
	// on the right (laptops) and the total bar at the bottom (phones).
	return (
		<>
			{intro}
			<div
				className={
					drawer || !lines.length || status !== "ready"
						? "cart-contents"
						: "cwrap cart-layout"
				}
			>
				<h2 className="sr-only cart-focus-anchor" ref={heading} tabIndex={-1}>
					Sản phẩm trong giỏ
				</h2>
				<div>
					{!lines.length ? (
						<StateBlock
							icon="bag"
							title="Giỏ hàng còn trống"
							text="Khám phá sản phẩm mới và chọn món bạn yêu thích."
						>
							<Link
								href="/san-pham"
								className="btn btn-dark"
								onClick={onNavigate}
							>
								Khám phá sản phẩm
							</Link>
						</StateBlock>
					) : status === "loading" ? (
						<StateBlock
							icon="clock"
							role="status"
							title="Đang kiểm tra giỏ hàng…"
							text="Giá và tồn kho được cập nhật trước khi bạn đặt."
						/>
					) : status === "error" ? (
						<StateBlock
							icon="info"
							role="alert"
							title="Chưa tải được thông tin giỏ."
							text="Các lựa chọn vẫn được giữ."
						>
							<button type="button" className="btn btn-line" onClick={retry}>
								Thử lại
							</button>
						</StateBlock>
					) : (
						<>
							<p className="sr-only cart-item-count">{itemsLabel(lines)}</p>
							{freeship}
							{buyable.length > 0 && (
								<div className="ctool cart-select-row">
									<Tick
										checked={allPicked}
										mixed={picked.length > 0 && !allPicked}
										disabled={busy}
										onChange={() => pick(targets(buyable), !allPicked)}
									>
										<span>Chọn tất cả ({buyable.length})</span>
									</Tick>
									<button
										type="button"
										className="lnk cart-remove-picked"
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
									<p className="soldh cart-group-title">
										{soldOut.every((x) => x.variant && x.variant.unitPrice <= 0)
											? "Chưa mở bán"
											: soldOut.some(
														(x) => x.variant && x.variant.unitPrice <= 0,
													)
												? "Chưa đặt được"
												: soldOut.some((x) => !x.variant)
													? "Không đặt được"
													: "Tạm hết hàng"}{" "}
										({soldOut.length})
									</p>
								)}
								{soldOut.map(row)}
								{removed && undoAt >= lines.length && undoBar}
							</div>
							{!drawer && (
								<Link href="/san-pham" className="lnk back2 cart-continue">
									<Icon name="back" /> Tiếp tục mua sắm
								</Link>
							)}
							{error && (
								<p className="ferr field-error" role="alert">
									{error}
								</p>
							)}
							{suggestions.length > 0 && (
								<section
									className="addon cart-addons"
									id="mua-them"
									aria-labelledby="addons-heading"
								>
									{/* Option A (owner 06/11, mockup "bộ phối + mua thêm"): a plain heading, the gap in a small line, compact
									    row cards with one "Thêm" (AddonCard). */}
									<div className="sec-h">
										<div>
											<h2 className="h-disp" id="addons-heading">
												Món giúp bạn được miễn phí giao
											</h2>
											<p className="ao-gap">
												Còn thiếu <b className="money">{money(gap)}</b>
											</p>
										</div>
									</div>
									<div className="rail">
										{suggestions.map((p) => (
											<AddonCard key={p.id} product={p} />
										))}
									</div>
								</section>
							)}
						</>
					)}
				</div>
				{lines.length > 0 && status === "ready" && (
					<aside className="sum cart-summary" ref={summary}>
						<h2>Tóm tắt đơn hàng</h2>
						<div className="lp line-pair">
							<span>Tiền hàng ({count} món)</span>
							<span className="money">{money(listTotal)}</span>
						</div>
						{saved > 0 && (
							<div className="lp line-pair discount">
								<span>Giảm giá</span>
								<span className="money sale">−{money(saved)}</span>
							</div>
						)}
						<div className="lp line-pair">
							<span>Phí giao hàng</span>
							<span>
								{freeShipThreshold && count > 0 && gap === 0
									? "Miễn phí"
									: "Tính ở bước đặt hàng"}
							</span>
						</div>
						<div className="lp tot line-pair cart-subtotal">
							<span>Tạm tính</span>
							<span className="money">{money(total)}</span>
						</div>
						{saved > 0 && (
							<span className="save cart-saved">
								Bạn tiết kiệm {money(saved)}
							</span>
						)}
						{drawer ? (
							<Link
								className="btn btn-buy button buy"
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
								className="lnk center cart-support-link"
							>
								Cần tư vấn? Chat với ELIMAZ
							</a>
						)}
						{!drawer && (
							<span className="fine">
								{bankQr
									? payLine(true)
									: "Thanh toán khi nhận hàng · kiểm hàng trước khi trả tiền"}
							</span>
						)}
						{drawer && (
							<button type="button" className="lnk" onClick={onNavigate}>
								Tiếp tục mua sắm
							</button>
						)}
					</aside>
				)}
				{!drawer && lines.length > 0 && status === "ready" && (
					<div
						className={"tbar cart-total-bar" + (summaryHidden ? " show" : "")}
						ref={totalBar}
					>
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
						<div className="tb-i cart-total-text">
							<small>Tạm tính ({count} món)</small>
							<b className="money">{money(total)}</b>
							{saved > 0 && (
								<small className="sale cart-total-saved">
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
					className={editAt ? "dd" : ""}
					style={editAt}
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
					variant="dialog"
					title={
						confirm && confirm.length > 1
							? `Xóa ${confirm.length} sản phẩm đã chọn?`
							: "Xóa sản phẩm này khỏi giỏ?"
					}
					className={confirmAt ? "dd cart-confirm-pop" : ""}
					style={confirmAt}
					open={confirm !== null}
					onOpenChange={(open) => {
						if (!open) setConfirm(null);
					}}
					returnFocusRef={returnFocus}
				>
					{confirm && (
						<div className="cart-confirm">
							<div className="rmlist">
								{confirm.slice(0, 4).map(({ line, product }) => {
									const v = product?.variants.find(
										(x) => x.id === line.variantId,
									);
									const img = v
										? product?.galleryByColor[v.color]?.[0]
										: undefined;
									return (
										<div className="oi" key={line.variantId}>
											<span className="th">
												{img && (
													<Image src={img.url} alt="" fill sizes="56px" />
												)}
											</span>
											<span>
												<b>{product?.name ?? "Sản phẩm"}</b>
												<small>
													{v
														? `${colorLabel(v.color)} · Size ${v.size} · `
														: ""}
													SL {line.quantity}
												</small>
											</span>
										</div>
									);
								})}
								{confirm.length > 4 && (
									<p className="muted sm">
										và {confirm.length - 4} sản phẩm khác
									</p>
								)}
							</div>
							<div className="sh-acts cart-confirm-actions">
								{confirm.some((t) => t.product) && (
									<button
										type="button"
										className="btn btn-line"
										onClick={() => remove(confirm, true)}
									>
										<Icon name="heart" /> Chuyển vào Yêu thích
									</button>
								)}
								<button
									type="button"
									className="btn btn-dark"
									onClick={() => remove(confirm, false)}
								>
									Xóa
								</button>
								<button
									type="button"
									className="lnk wide cart-confirm-keep"
									onClick={() => setConfirm(null)}
								>
									Giữ lại trong giỏ
								</button>
							</div>
						</div>
					)}
				</Dialog>
			</div>
		</>
	);
}
