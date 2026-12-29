"use client";
import { useRouter } from "next/navigation";
import {
	Fragment,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { track } from "../features/analytics/track";
import { addToCart, buyNow, cartWriteMessage } from "../features/cart/store";
import { brandName } from "../features/catalog/brand";
import type { DeliveryEstimate as DeliveryEstimateValue } from "../features/catalog/delivery";
import { measureText } from "../features/catalog/measure";
import { sizeChartFor, sizeHint } from "../features/catalog/size-charts";
import { sortSizes } from "../features/catalog/sizes";
import { soldLabel } from "../features/catalog/sold";
import { colorLabel, swatchStyle } from "../features/catalog/swatch";
import {
	chooseColor,
	resolveVariant,
} from "../features/catalog/variant-selection";
import type { PublicProduct } from "../features/commerce/contracts";
import { delivery, withFreeShip } from "../features/content/config";
import { contentFor, modelNote } from "../features/content/products";
import {
	percentOff,
	useCountdown,
	usePromotions,
	variantSale,
} from "../features/promotions/client";
import { trueFitShare, useReviewSummary } from "../features/reviews/summary";
import { AddedToast } from "./AddedToast";
import { CopyCode } from "./CopyCode";
import { DeliveryEstimate } from "./DeliveryEstimate";
import { Dialog } from "./Dialog";
import {
	FlashPanel,
	FlashSheet,
	flashButton,
	useProductFlash,
} from "./FlashBuy";
import { Crumbs } from "./lab/Crumbs";
import { Icon } from "./lab/Icon";
import { Price } from "./lab/Price";
import { ProductTitle } from "./lab/ProductTitle";
import Image from "./Photo";
import { money } from "./ProductCard";
import { ProductArticle } from "./ProductArticle";
import { ProductGallery } from "./ProductGallery";
import { SizeChartTable } from "./SizeChartTable";
import { SizeGuide } from "./SizeGuide";
import Link from "./SmartLink";
import { WishlistButton } from "./WishlistButton";
import { useSupport } from "./SupportContext";

const NEED_SIZE = "Chọn kích cỡ trước khi thêm vào giỏ.";

/** Big-site pattern: no exact stock, only a hint when the chosen size is nearly gone. */
const LOW_STOCK = 3;
export function ProductDetails({
	product,
	article = "",
	categoryName,
	parentCategory,
	initialColor,
	freeShipThreshold,
	deliveryEstimate = null,
	flashSale = false,
}: {
	product: PublicProduct;
	/** The CRM article's safe HTML ("" when none, or when its lines are already in product.description). */
	article?: string;
	categoryName: string;
	/** The category's CRM parent (Áo nữ for Sơ mi nữ), shown before it in the breadcrumb. */
	parentCategory?: { id: string; name: string };
	initialColor?: string;
	/** Same threshold the server quote applies; the add-to-cart toast shows what is still missing. */
	freeShipThreshold?: number;
	/** Days from order to delivery from the shop's delivered orders (null until known). */
	deliveryEstimate?: DeliveryEstimateValue;
	/** Flash sale through the CRM is on (Task 217): the flash panel and the single "Mua ngay giá flash" button. */
	flashSale?: boolean;
}) {
	const support = useSupport();
	const returnFocus = useRef<HTMLElement | null>(null);
	const sizeChoices = useRef<HTMLDivElement>(null);
	const [showDock, setShowDock] = useState(false),
		[adding, setAdding] = useState(false),
		[added, setAdded] = useState<{
			variantId: string;
			quantity: number;
			/** Each add restarts the toast (and its 5 s bar). */
			at: number;
		} | null>(null),
		// "Đã thêm vào giỏ" on the button for a moment after each add (approved 2026-10-24).
		[justAdded, setJustAdded] = useState(false);
	const addingRef = useRef(false);
	const [buying, setBuying] = useState(false),
		router = useRouter();
	useEffect(() => {
		if (!justAdded) return;
		const timer = setTimeout(() => setJustAdded(false), 1200);
		return () => clearTimeout(timer);
	}, [justAdded]);
	const closeAdded = useCallback(() => setCart(false), []);
	const chart = sizeChartFor(categoryName);
	const reviews = useReviewSummary(product.slug);
	const buyRow = useRef<HTMLDivElement>(null);
	const quantityLabel = useId();
	const fitShare = trueFitShare(reviews.summary);
	useEffect(() => {
		const row = buyRow.current;
		if (!row) return;
		// The bar shows whenever the buy row is not fully on screen — above it, or still below it — so price and
		// "Mua ngay" are always in sight. Phones too since 17/11 (owner, mockup "thanh mua ở màn hình đầu"): in the
		// Facebook app the first screen held only the photo, the buy buttons sat about two screens down.
		// Read on scroll, not by an intersection observer: a quick fling crosses no edge.
		let frame = 0;
		const check = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const r = row.getBoundingClientRect();
				setShowDock(r.top < 0 || r.bottom > innerHeight);
			});
		};
		check();
		addEventListener("scroll", check, { passive: true });
		addEventListener("resize", check);
		return () => {
			cancelAnimationFrame(frame);
			removeEventListener("scroll", check);
			removeEventListener("resize", check);
		};
	}, []);
	// The clicked control, not document.activeElement: Safari does not focus buttons on mouse click.
	function showInfo(
		value: "size" | "shipping" | "returns",
		opener?: EventTarget | null,
	) {
		returnFocus.current =
			opener instanceof HTMLElement
				? opener
				: document.activeElement instanceof HTMLElement
					? document.activeElement
					: null;
		setInfo(value);
	}
	const colors = Object.keys(product.galleryByColor);
	const [color, setColor] = useState(
			colors.includes(initialColor ?? "") ? initialColor! : (colors[0] ?? ""),
		),
		[size, setSize] = useState(""),
		[quantity, setQuantity] = useState(1),
		[error, setError] = useState(""),
		[cart, setCart] = useState(false),
		[info, setInfo] = useState<"size" | "shipping" | "returns" | null>(null);
	const variant = resolveVariant(product.variants, color, size);
	const price =
		variant?.unitPrice ??
		product.variants.find((v) => v.color === color)?.unitPrice;
	const promotions = usePromotions();
	const sale = variantSale(
		promotions,
		variant ?? product.variants.find((v) => v.color === color),
	);
	const countdown = useCountdown(sale?.endsAt);
	const unit = sale?.price ?? price ?? 0;
	// Once per product page, not per colour or price tick.
	useEffect(() => {
		track("view_item", {
			value: unit,
			items: [
				{
					item_id: product.code ?? product.id,
					item_name: product.name,
					price: unit,
					quantity: 1,
				},
			],
		});
	}, [product.id]);
	const sizes = sortSizes(product.variants.map((v) => v.size));
	const content = contentFor(product.code);
	const specs = product.specs ?? [];
	const measure = measureText(product.measureCm);
	function changeColor(c: string) {
		const next = chooseColor(product.variants, c, size);
		setColor(next.color);
		setSize(next.size);
		setQuantity(1);
		setError("");
	}
	// "Mua ngay" (owner 02/11/2026): the same checks as adding, then straight to checkout with only this line ticked.
	async function buy() {
		if (addingRef.current) return;
		if (!ready()) return;
		if (!variant) return;
		addingRef.current = true;
		setBuying(true);
		try {
			await buyNow({ variantId: variant.id, quantity });
			const each = variantSale(promotions, variant)?.price ?? variant.unitPrice;
			track("add_to_cart", {
				value: each * quantity,
				items: [
					{
						item_id: variant.id,
						item_name: product.name,
						item_variant: `${variant.color} / ${variant.size}`,
						price: each,
						quantity,
					},
				],
			});
			router.push("/dat-hang");
		} catch (error) {
			setError(
				cartWriteMessage(error) ??
					"Không thể cập nhật giỏ. Kiểm tra dung lượng lưu trữ hoặc số lượng.",
			);
			addingRef.current = false;
			setBuying(false);
		}
	}
	/** Size chosen and enough stock; otherwise says what is missing and returns false. */
	function ready() {
		if (!size) {
			setError(NEED_SIZE);
			const first = sizeChoices.current?.querySelector<HTMLButtonElement>(
				"button:not(:disabled)",
			);
			first?.focus({ preventScroll: true });
			sizeChoices.current?.scrollIntoView({
				block: "center",
				behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
					? "instant"
					: "smooth",
			});
			return false;
		}
		if (!variant || variant.available < quantity) {
			setError("Sản phẩm chưa đủ số lượng đã chọn.");
			return false;
		}
		return true;
	}
	async function add() {
		if (addingRef.current) return;
		if (!ready() || !variant) return;
		addingRef.current = true;
		setAdding(true);
		try {
			await addToCart({ variantId: variant.id, quantity });
			const each = variantSale(promotions, variant)?.price ?? variant.unitPrice;
			track("add_to_cart", {
				value: each * quantity,
				items: [
					{
						item_id: variant.id,
						item_name: product.name,
						item_variant: `${variant.color} / ${variant.size}`,
						price: each,
						quantity,
					},
				],
			});
			setAdded({ variantId: variant.id, quantity, at: Date.now() });
			setJustAdded(true);
			setError("");
			setCart(true);
		} catch (error) {
			setError(
				cartWriteMessage(error) ??
					"Không thể cập nhật giỏ. Kiểm tra dung lượng lưu trữ hoặc số lượng.",
			);
		} finally {
			addingRef.current = false;
			setAdding(false);
		}
	}
	// Colours as photos (lab), a single colour included, when every colour has its own photo (otherwise the named
	// swatches stay: a shared model photo would show the wrong colour).
	const colorPhotos = colors.map((c) => product.galleryByColor[c]?.[0]);
	const photoChoices =
		colors.length > 0 &&
		colorPhotos.every(Boolean) &&
		new Set(colorPhotos.map((p) => p?.url)).size === colors.length;
	// A colour with no price yet in the CRM (0 ₫) is shown but not sold (owner 04/11), as the lab card reads it.
	const unpriced = price !== undefined && price <= 0;
	const disabled =
		adding ||
		buying ||
		!product.variants.length ||
		variant?.available === 0 ||
		unpriced;
	const soldOutSize = variant?.available === 0;
	const addLabel = unpriced
		? "Chưa mở bán"
		: soldOutSize
			? "Tạm hết size"
			: adding
				? "Đang thêm…"
				: justAdded
					? "Đã thêm vào giỏ"
					: "Thêm vào giỏ";
	const off = sale && price !== undefined ? percentOff(price, sale.price) : 0;
	// Flash sale (Task 217, mockup 216): while a flash price shows, one button and no cart, no quantity (QĐ6).
	const flash = useProductFlash(flashSale, product, color, variant);
	const flashBtn = flashButton(flash);
	const flashPrice = flash.mode === "running" || flash.mode === "upcoming";
	// The sheet keeps the sale and item it was opened for: a poll that turns the piece "Hết suất" must not close it
	// while it shows the answer.
	const [flashTarget, setFlashTarget] = useState<{
		sale: Extract<typeof flash, { sale: unknown }>["sale"];
		item: Extract<typeof flash, { item: unknown }>["item"];
		variant: NonNullable<typeof variant>;
	} | null>(null);
	const flashOpener = useRef<HTMLElement | null>(null);
	function flashBuy(opener: EventTarget | null) {
		if (flash.mode !== "running") return;
		if (!size || !variant) {
			ready();
			setError("Chọn kích cỡ trước khi mua.");
			return;
		}
		flashOpener.current = opener instanceof HTMLElement ? opener : null;
		setError("");
		setFlashTarget({ sale: flash.sale, item: flash.item, variant });
	}
	// Lab "Thanh lịch tối giản" product page (productFull): photos beside the details; the phone buy bar slides in once
	// the buy buttons scroll away.
	return (
		<>
			<div className="product-page">
				<Crumbs
					trail={[
						["Trang chủ", "/"],
						...(parentCategory
							? [
									[
										parentCategory.name,
										"/san-pham?categoryId=" + parentCategory.id,
									] as [string, string],
								]
							: []),
						[categoryName, "/san-pham?categoryId=" + product.categoryId],
						[product.code ?? product.name],
					]}
				/>
				<div className="pwrap product-detail-layout">
					<div>
						<ProductGallery
							product={product}
							color={color}
							onColor={changeColor}
							discount={
								(flash.mode === "running" || flash.mode === "upcoming"
									? Math.round(
											(1 - flash.item.salePrice / flash.item.regularPrice) *
												100,
										)
									: off) || undefined
							}
						/>
					</div>
					<section className="pinfo product-panel">
						<div>
							{/* Brand from the "Thương hiệu" attribute (owner 28/10); none set = the shop's own label. */}
							<span className="eyebrow product-code">
								{brandName(product)} · {categoryName}
							</span>
							<ProductTitle name={product.name} />
							{/* SHEIN-style meta line under the title: product code (tap to copy) · rating · sold. */}
							<div className="pmeta product-meta">
								{/* 07/11 audit G2-07: the model's code, not the raw size code ("EB27.260710_XANH LAVY-M"). */}
								{(product.code ?? variant?.sku) && (
									<CopyCode code={(product.code ?? variant?.sku) as string} />
								)}
								{reviews.summary && reviews.summary.count > 0 && (
									<a className="product-rating" href="#danh-gia">
										{/* Owner 04/11: five stars, the score and the count, not one lone star. */}
										<span className="stars" aria-hidden="true">
											{[1, 2, 3, 4, 5].map((i) => (
												<Icon
													key={i}
													name="star"
													className={
														i <= Math.round(reviews.summary?.average ?? 0)
															? "ico"
															: "ico off"
													}
												/>
											))}
										</span>
										<b>
											{reviews.summary.average?.toLocaleString("vi-VN", {
												minimumFractionDigits: 1,
												maximumFractionDigits: 1,
											})}
										</b>
										<span className="cnt">
											{reviews.summary.count} đánh giá
											{reviews.summary.demo ? " mẫu" : ""}
										</span>
									</a>
								)}
								{/* "Đã bán …" lives here, not on product cards (owner 28/10: the home looked crowded). */}
								{soldLabel(product.soldRecently) && (
									<span className="product-sold">
										{soldLabel(product.soldRecently)}
									</span>
								)}
							</div>
						</div>
						{unpriced && (
							<div className="price product-price">
								<span className="muted">Chưa mở bán</span>
							</div>
						)}
						{flashPrice && <FlashPanel flash={flash} />}
						{price !== undefined && !unpriced && !flashPrice && (
							<div
								className={"price product-price" + (sale ? " sale-price" : "")}
							>
								{/* Owner 06/11 fix A: the struck price and the % tag travel together, so a long price never leaves
								    the tag alone on a line; on one line the order stays sale price · struck price · tag. */}
								{sale && sale.price < price ? (
									<>
										<span className="money sale">{money(sale.price)}</span>{" "}
										<span className="pd-was">
											<s className="was">{money(price)}</s>
											{off > 0 && (
												<span className="pct discount-pill">−{off}%</span>
											)}
										</span>
									</>
								) : (
									<>
										<Price price={price} sale={sale?.price} />
										{off > 0 && (
											<span className="pct discount-pill">−{off}%</span>
										)}
									</>
								)}
								{/* Owner 06/11 chose option B: no pink card; one small line under the price with the offer and
								    its time left in red, the saving in grey (no "·": it hung at a line end when the line wrapped). */}
								{sale && (
									<p className="pdp-sale-band sale-line">
										<span className="t">
											{countdown && <Icon name="clock" />}
											{sale.kind === "campaign" ? "Ưu đãi" : "Flash sale"}
											{countdown &&
												" " +
													countdown.label.charAt(0).toLowerCase() +
													countdown.label.slice(1)}
										</span>
										<span className="save">
											Tiết kiệm {money(price - sale.price)}
										</span>
									</p>
								)}
							</div>
						)}
						{/* Sold out, limit reached, paused: the regular price and buttons stay, the flash panel under it. */}
						{!flashPrice && <FlashPanel flash={flash} />}
						<div className="variant-section">
							<div className="opt-h">
								<p>
									Màu sắc:{" "}
									<strong>{color ? colorLabel(color) : "Đang cập nhật"}</strong>
								</p>
							</div>
							{/* Owner 04/11: each colour is a small 3:4 photo of the piece in that colour with its name under it
							    (a coloured dot when the CRM has no photo for it); the chosen one has a dark frame. */}
							<div className="colors pcolors">
								{colors.map((c, i) => (
									<button
										key={c}
										type="button"
										aria-label={"Chọn màu " + colorLabel(c)}
										aria-pressed={color === c}
										onClick={() => changeColor(c)}
									>
										<span className="ph">
											{photoChoices && colorPhotos[i] ? (
												<Image
													src={colorPhotos[i].url}
													alt=""
													fill
													sizes="64px"
												/>
											) : (
												<i className="swatch-dot" style={swatchStyle(c)} />
											)}
										</span>
										<span className="nm">{colorLabel(c)}</span>
									</button>
								))}
							</div>
						</div>
						<div className="variant-section">
							<div className="opt-h">
								<span>
									Kích cỡ:{" "}
									{size ? (
										<b>
											{size}
											{sizeHint(chart, size) && (
												<span className="muted size-hint">
													{" "}
													· {sizeHint(chart, size)}
												</span>
											)}
										</b>
									) : (
										// Owner 06/11: "Chọn kích cỡ" in bold read like a chosen value.
										<span className="pick-none">chưa chọn</span>
									)}
								</span>
								<button
									type="button"
									className="lnk"
									onClick={(e) => showInfo("size", e.currentTarget)}
								>
									Hướng dẫn chọn size
								</button>
							</div>
							<div
								className={
									"sizes size-choices" +
									// Owner 17/11: buying without a size outlines every size in red until one is chosen.
									(!size && error === NEED_SIZE ? " need-size" : "")
								}
								ref={sizeChoices}
								style={{ marginTop: 6 }}
							>
								{sizes.map((s) => {
									const sku = resolveVariant(product.variants, color, s);
									return (
										<button
											key={s}
											type="button"
											disabled={!sku}
											aria-label={"Chọn size " + s}
											aria-pressed={size === s}
											data-hint={
												sizeHint(chart, s)
													? `Size ${s}: ${sizeHint(chart, s)}${chart?.hint ? " · " + chart.hint : ""}`
													: undefined
											}
											title={
												sizeHint(chart, s)
													? `Size ${s}: ${sizeHint(chart, s)}${chart?.hint ? " · " + chart.hint : ""}`
													: undefined
											}
											className={sku?.available === 0 ? "so sold-out" : ""}
											onClick={() => {
												setSize(s);
												setQuantity(1);
												setError("");
											}}
										>
											{s}
										</button>
									);
								})}
							</div>
							<p className="hint field-error" role="alert">
								{error}
							</p>
							{soldOutSize && (
								<p className="msg bad">
									Kích cỡ này hiện hết hàng. Nhắn Zalo để hỏi ngày có lại.
								</p>
							)}
							{variant &&
								variant.available > 0 &&
								variant.available <= LOW_STOCK && (
									<p className="msg warn low-stock" role="status">
										Chỉ còn {variant.available} sản phẩm
									</p>
								)}
							{(fitShare || content?.model) && (
								<p className="msg fit-share">
									<Icon name="check" />
									<span>
										{fitShare && (
											<>
												{fitShare.percent}% khách đánh giá thấy vừa size (
												{fitShare.total} lượt)
											</>
										)}
										{fitShare && content?.model && " · "}
										{content?.model && modelNote(content.model)}
									</span>
								</p>
							)}
						</div>
						{/* Lab .buybox: quantity with the buttons (phone: its own line above them; wide laptops: one row). */}
						<div className="buybox product-quantity">
							<span className="ql" id={quantityLabel}>
								Số lượng
							</span>
							{flashPrice ? (
								<span className="fs-qty">1 suất</span>
							) : (
								<div
									className="qty quantity-control"
									role="group"
									aria-labelledby={quantityLabel}
								>
									<button
										type="button"
										className="tap"
										aria-label="Giảm số lượng"
										disabled={quantity <= 1}
										onClick={() => setQuantity((x) => x - 1)}
									>
										<Icon name="minus" />
									</button>
									<span>{quantity}</span>
									<button
										type="button"
										className="tap"
										aria-label="Tăng số lượng"
										disabled={
											!variant || quantity >= Math.min(20, variant.available)
										}
										onClick={() => setQuantity((x) => x + 1)}
									>
										<Icon name="plus" />
									</button>
								</div>
							)}
							<div
								className={"buyrow2 buy-row" + (flashPrice ? " fs-one" : "")}
								ref={buyRow}
							>
								<button
									type="button"
									className={
										"btn btn-line-buy button buy add-line" +
										(justAdded ? " is-added" : "")
									}
									aria-label="Thêm vào giỏ hàng"
									disabled={disabled}
									onClick={add}
								>
									<Icon name={justAdded ? "check" : "bag"} />
									{/* Owner 05/11: on narrow phones the half-width button reads "Đã thêm" (it overflowed). */}
									{justAdded && !adding && !unpriced && !soldOutSize ? (
										<span>
											Đã thêm<span className="add-tail"> vào giỏ</span>
										</span>
									) : (
										addLabel
									)}
								</button>
								{flashBtn ? (
									<button
										className="btn btn-buy button buy buy-now flash-buy"
										type="button"
										disabled={flashBtn.disabled}
										onClick={(e) => flashBuy(e.currentTarget)}
									>
										{flashBtn.label}
									</button>
								) : (
									<button
										className="btn btn-buy button buy buy-now"
										type="button"
										disabled={disabled}
										onClick={buy}
									>
										{buying ? "Đang chuyển…" : "Mua ngay"}
									</button>
								)}
							</div>
							{/* Owner 08/11 (chốt): the heart is its own grid cell of the buy box: beside "Số lượng" below
							    1000px, so the two buy buttons share the whole row; after them on laptops, as before. */}
							<WishlistButton
								slug={product.slug}
								variantId={product.variants[0]?.id}
								name={product.name}
								className="btn btn-line tap heart-b pdp-wishlist"
								bare
							/>
						</div>
						{flashBtn && <p className="fs-buy-note">{flashBtn.note}</p>}
						<a
							className="lnk zl size-help"
							href={support.zalo}
							target="_blank"
							rel="noopener noreferrer"
						>
							<Icon name="chat" /> Chưa chắc kích cỡ? Nhờ ELIMAZ tư vấn
						</a>
						<div className="perks2">
							<DeliveryEstimate
								estimate={deliveryEstimate}
								freeShipThreshold={freeShipThreshold}
								onOpen={(trigger) => showInfo("shipping", trigger)}
							/>
							<button
								type="button"
								onClick={(e) => showInfo("returns", e.currentTarget)}
							>
								<Icon name="swap" />
								<span>
									<b>Đổi sản phẩm</b>
									<small>Trong 7 ngày · Xem điều kiện</small>
								</span>
								<Icon name="right" />
							</button>
						</div>
						<div className="helpbox product-help">
							<span>
								<b>Tư vấn sản phẩm</b>
								Chọn màu, chọn size hoặc cần hỗ trợ về sản phẩm?
							</span>
							<a
								className="btn btn-line sm"
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
							>
								<Icon name="chat" /> Chat Zalo
							</a>
						</div>
						<div className="product-information">
							<details className="acc" open>
								<summary>
									Thông tin sản phẩm <Icon name="down" />
								</summary>
								{/* Owner 04/11: the CRM's description lines read as a short list of points, not loose paragraphs. */}
								{product.description?.length ? (
									<ul className="pdesc-list">
										{product.description.map((line, i) => (
											<li key={`${i}-${line.slice(0, 16)}`}>{line}</li>
										))}
									</ul>
								) : null}
								<dl className="spec">
									<div>
										<dt>Thương hiệu</dt>
										<dd>{brandName(product)}</dd>
									</div>
									{/* CRM "Xuất xứ"; only shown for products where staff have set it (owner 2026-10-27). */}
									{product.origin && (
										<div>
											<dt>Xuất xứ</dt>
											<dd>{product.origin}</dd>
										</div>
									)}
									{product.code && (
										<div>
											<dt>Mã sản phẩm</dt>
											<dd>{product.code}</dd>
										</div>
									)}
									<div>
										<dt>Danh mục</dt>
										<dd>{categoryName}</dd>
									</div>
									{/* CRM "Khối lượng" (owner 29/10) and "Kích thước" as the garment's measurements (owner 17/11). */}
									{product.weightGrams && (
										<div>
											<dt>Khối lượng</dt>
											<dd>
												{product.weightGrams
													.map((g) => `${g.toLocaleString("vi-VN")} g`)
													.join(" – ")}
											</dd>
										</div>
									)}
									{measure && (
										<div>
											<dt>Số đo sản phẩm</dt>
											<dd>{measure}</dd>
										</div>
									)}
									{/* Specifications from the CRM attributes (Chất liệu, Kiểu cổ…), in the CRM's order. */}
									{specs.map((s) => (
										<div key={s.key}>
											<dt>{s.name}</dt>
											<dd>{s.values.join(", ")}</dd>
										</div>
									))}
									<div>
										<dt>Màu sắc</dt>
										<dd>
											{colors.map(colorLabel).join(" / ") || "Đang cập nhật"}
										</dd>
									</div>
									<div>
										<dt>Kích cỡ</dt>
										<dd>{sizes.join(" / ") || "Đang cập nhật"}</dd>
									</div>
								</dl>
								{article && <ProductArticle html={article} />}
								{/* Owner 04/11: shown only when the CRM has material or care lines (no "đang cập nhật" filler). */}
								{content?.material || content?.care?.length ? (
									<details className="acc sub product-care-disclosure">
										<summary>
											Chất liệu & hướng dẫn bảo quản <Icon name="down" />
										</summary>
										{content.material && (
											<p>
												<b>Chất liệu:</b> {content.material}
											</p>
										)}
										{content.care?.length ? (
											<p>
												{content.care.map((line, i) => (
													<Fragment key={line}>
														{i > 0 && <br />}
														{line}
													</Fragment>
												))}
											</p>
										) : null}
									</details>
								) : null}
							</details>
							<details className="acc">
								<summary>
									Bảng size <Icon name="down" />
								</summary>
								{chart ? (
									<SizeChartTable chart={chart} selected={size} />
								) : (
									<p>
										Đối chiếu bảng của đúng mẫu; số đo cơ thể khác số đo trang
										phục.
									</p>
								)}
								<p>
									<button
										type="button"
										className="lnk"
										onClick={(e) => showInfo("size", e.currentTarget)}
									>
										Xem cách đo
									</button>
								</p>
							</details>
							<details className="acc">
								<summary>
									Hướng dẫn mua hàng và hỗ trợ <Icon name="down" />
								</summary>
								{/* Owner 04/11 "trình bày đẹp": three numbered steps instead of one run-on paragraph. */}
								<ol className="help-steps">
									<li>
										<b>Đặt hàng và xác nhận</b>
										<span>
											Chọn màu, kích cỡ, thêm vào giỏ và gửi thông tin nhận
											hàng. Kiểm tra phí theo địa chỉ và dịch vụ trước khi đặt.
										</span>
									</li>
									<li>
										<b>Theo dõi đơn hàng</b>
										<span>
											Dùng liên kết được cấp sau khi tiếp nhận đơn. Nếu cần hỗ
											trợ, nhắn {support.label}.
										</span>
									</li>
									<li>
										<b>Yêu cầu đổi sản phẩm</b>
										<span>
											Gửi mã đơn, sản phẩm và nhu cầu hỗ trợ. Nhân viên kiểm tra
											điều kiện trước khi xác nhận phương án.
										</span>
									</li>
								</ol>
							</details>
						</div>
					</section>
				</div>
			</div>
			<aside
				className={
					"dock dock2 product-sticky-buy" +
					(showDock ? " show" : "") +
					(flashPrice ? " fs-one" : "")
				}
				aria-label="Mua sản phẩm đang xem"
				aria-hidden={!showDock || undefined}
				inert={!showDock || undefined}
			>
				<a
					className="chat"
					href={support.zalo}
					target="_blank"
					rel="noopener noreferrer"
					aria-label="Chat Zalo với ELIMAZ"
				>
					<Icon name="chat" />
				</a>
				{/* Laptops (owner 04/11): a small photo, the name on one line, and the price with the chosen size under it. */}
				<span className="dk-th" aria-hidden="true">
					{product.galleryByColor[color]?.[0] && (
						<Image
							src={product.galleryByColor[color][0].url}
							alt=""
							fill
							sizes="44px"
						/>
					)}
				</span>
				<div className="dk-i">
					<span className="dk-n">{product.name}</span>
					<span className="dk-meta">
						{price !== undefined &&
							(unpriced ? (
								<b className="money">Chưa mở bán</b>
							) : (
								<b className={"money" + (sale || flashPrice ? " sale" : "")}>
									{money(
										flash.mode === "running" || flash.mode === "upcoming"
											? flash.item.salePrice
											: (sale?.price ?? price) * quantity,
									)}
								</b>
							))}
						<small>
							{size ? `${colorLabel(color)} · Size ${size}` : "Chưa chọn size"}
						</small>
					</span>
				</div>
				<button
					className={
						"btn btn-line-buy button buy add-line" +
						(justAdded ? " is-added" : "")
					}
					type="button"
					onClick={add}
					disabled={disabled}
				>
					<Icon name={justAdded ? "check" : "bag"} />
					<span className="dock-add-text">
						{unpriced
							? "Chưa mở bán"
							: soldOutSize
								? "Tạm hết size"
								: adding
									? "Đang thêm…"
									: justAdded
										? "Đã thêm"
										: "Thêm vào giỏ"}
					</span>
				</button>
				{flashBtn ? (
					<button
						className="btn btn-buy button buy buy-now flash-buy"
						type="button"
						onClick={(e) => flashBuy(e.currentTarget)}
						disabled={flashBtn.disabled}
					>
						{flashBtn.label}
					</button>
				) : (
					<button
						className="btn btn-buy button buy buy-now"
						type="button"
						onClick={buy}
						disabled={disabled}
					>
						{buying ? "Đang chuyển…" : "Mua ngay"}
					</button>
				)}
			</aside>
			{flashTarget && (
				<FlashSheet
					open
					onOpenChange={(open) => {
						if (!open) setFlashTarget(null);
					}}
					product={product}
					variant={flashTarget.variant}
					sale={flashTarget.sale}
					item={flashTarget.item}
					onLimit={flash.markLimit}
					onRegular={() => void buy()}
					returnFocusRef={flashOpener}
				/>
			)}
			{cart && added && (
				<AddedToast
					key={added.at}
					product={product}
					added={added}
					freeShipThreshold={freeShipThreshold}
					onClose={closeAdded}
				/>
			)}
			<Dialog
				title={
					info === "size"
						? "Hướng dẫn size"
						: info === "shipping"
							? "Thông tin giao hàng"
							: "Thông tin đổi sản phẩm"
				}
				variant={info === "size" ? "standard" : "policy"}
				open={info !== null}
				returnFocusRef={returnFocus}
				onOpenChange={(open) => {
					if (!open) setInfo(null);
				}}
			>
				{info === "size" ? (
					<SizeGuide
						key={color}
						product={product}
						category={categoryName}
						onClose={() => setInfo(null)}
					/>
				) : (
					<PolicySheet
						kind={info === "shipping" ? "shipping" : "returns"}
						freeShipThreshold={freeShipThreshold}
						onClose={() => setInfo(null)}
					/>
				)}
			</Dialog>
		</>
	);
}
const deliveryDays = `${delivery.minDays}–${delivery.maxDays} ngày`;
const policies = {
	shipping: {
		title: "Miễn phí giao hàng từ {freeShip}",
		href: "/thong-tin/giao-hang",
		sections: [
			[
				"Thời gian và phí giao",
				`Giao toàn quốc trong ${deliveryDays} kể từ ngày đặt. Đơn từ {freeShip} được miễn phí giao hàng; đơn dưới ngưỡng, ELIMAZ xác nhận phí trước khi giao.`,
				// Without a free-shipping threshold
				`Giao toàn quốc trong ${deliveryDays} kể từ ngày đặt. Phí giao được ELIMAZ xác nhận với bạn trước khi giao.`,
			],
			[
				"Chuẩn bị đơn",
				"Sau khi tiếp nhận, ELIMAZ kiểm tra hàng và liên hệ xác nhận. Tiến độ được cập nhật tại trang theo dõi đơn.",
			],
			["Cần tư vấn?", "Nhắn Zalo ELIMAZ, 8:30–17:30 từ thứ Hai đến Chủ nhật."],
		],
	},
	returns: {
		title: "Đổi sản phẩm trong 7 ngày",
		href: "/thong-tin/doi-san-pham",
		sections: [
			["Thời hạn", "Với đơn online, 7 ngày tính từ ngày giao hàng thành công."],
			[
				"Điều kiện sản phẩm",
				"Giữ nguyên tem nhãn và tình trạng ban đầu; chưa sử dụng, giặt hoặc chỉnh sửa.",
			],
			[
				"Cách yêu cầu đổi",
				"Liên hệ ELIMAZ kèm mã đơn và màu/size mong muốn trước khi gửi hàng. Phương án và chi phí nếu có được xác nhận trước.",
			],
		],
	},
} as const;
function PolicySheet({
	kind,
	freeShipThreshold,
	onClose,
}: {
	kind: keyof typeof policies;
	freeShipThreshold?: number;
	onClose: () => void;
}) {
	const policy = policies[kind];
	const title =
		withFreeShip(policy.title, freeShipThreshold) ??
		`Giao hàng trong ${deliveryDays}`;
	const sections = policy.sections.flatMap(
		([heading, raw, fallback]: readonly string[]) => {
			const copy = withFreeShip(raw, freeShipThreshold) ?? fallback;
			return copy === undefined ? [] : [[heading, copy] as const];
		},
	);
	// Lab shipping / exchange sheet: eyebrow, big title, short sections, the full policy and "back to the product".
	return (
		<>
			<span className="eyebrow">ELIMAZ · Thông tin mua sắm</span>
			<h3 className="h-disp big">{title}</h3>
			{sections.map(([heading, copy]) => (
				<Fragment key={heading}>
					<h3>{heading}</h3>
					<p>{copy}</p>
				</Fragment>
			))}
			<div className="sh-acts">
				<Link
					className="btn btn-line"
					href={policy.href}
					target="_blank"
					rel="noopener noreferrer"
				>
					Xem chính sách đầy đủ
					<span className="sr-only"> (mở tab mới)</span>
				</Link>
				<button type="button" className="btn btn-dark" onClick={onClose}>
					Tiếp tục xem sản phẩm
				</button>
			</div>
		</>
	);
}
