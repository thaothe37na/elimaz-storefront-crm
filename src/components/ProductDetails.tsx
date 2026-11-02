"use client";
import {
	Check,
	ChevronRight,
	ExternalLink,
	Minus,
	Plus,
	RefreshCw,
	ShoppingBag,
	Star,
	Zap,
	Truck,
	Undo2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "../features/analytics/track";
import { addToCart, buyNow, cartWriteMessage } from "../features/cart/store";
import type { DeliveryEstimate as DeliveryEstimateValue } from "../features/catalog/delivery";
import { brandName } from "../features/catalog/brand";
import { sizeChartFor, sizeHint } from "../features/catalog/size-charts";
import { soldLabel } from "../features/catalog/sold";
import { sortSizes } from "../features/catalog/sizes";
import { colorLabel, swatchStyle } from "../features/catalog/swatch";
import {
	chooseColor,
	resolveVariant,
} from "../features/catalog/variant-selection";
import type { PublicProduct } from "../features/commerce/contracts";
import { delivery, support, withFreeShip } from "../features/content/config";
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
import Image from "./Photo";
import { money } from "./ProductCard";
import { ProductGallery } from "./ProductGallery";
import { SizeChartTable } from "./SizeChartTable";
import { SizeGuide } from "./SizeGuide";
import Link from "./SmartLink";
import { WishlistButton } from "./WishlistButton";

/** Big-site pattern: no exact stock, only a hint when the chosen size is nearly gone. */
const LOW_STOCK = 3;
export function ProductDetails({
	product,
	categoryName,
	parentCategory,
	initialColor,
	freeShipThreshold,
	deliveryEstimate = null,
}: {
	product: PublicProduct;
	categoryName: string;
	/** The category's Nhanh parent (Áo nữ for Sơ mi nữ), shown before it in the breadcrumb. */
	parentCategory?: { id: string; name: string };
	initialColor?: string;
	/** Same threshold the server quote applies; the add-to-cart toast shows what is still missing. */
	freeShipThreshold?: number;
	/** Days from order to delivery from the shop's delivered orders (null until known). */
	deliveryEstimate?: DeliveryEstimateValue;
}) {
	const returnFocus = useRef<HTMLElement | null>(null);
	const sizeChoices = useRef<HTMLDivElement>(null),
		buyButton = useRef<HTMLButtonElement>(null);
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
	const fitShare = trueFitShare(reviews.summary);
	useEffect(() => {
		const button = buyButton.current;
		if (!button) return;
		const observer = new IntersectionObserver(([entry]) =>
			setShowDock(!entry.isIntersecting),
		);
		observer.observe(button);
		return () => observer.disconnect();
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
			setError("Chọn kích cỡ trước khi thêm vào giỏ.");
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
	// Colours as photos when every colour has its own photo (otherwise the named swatches stay: a shared model photo
	// would show the wrong colour).
	const colorPhotos = colors.map((c) => product.galleryByColor[c]?.[0]);
	const photoChoices =
		colors.length > 1 &&
		colorPhotos.every(Boolean) &&
		new Set(colorPhotos.map((p) => p?.url)).size === colors.length;
	return (
		<>
			<div className="shell-container product-page">
				<nav className="breadcrumbs" aria-label="Đường dẫn">
					<Link href="/">Trang chủ</Link>
					<span aria-hidden="true">/</span>
					{parentCategory && (
						<>
							<Link href={"/san-pham?categoryId=" + parentCategory.id}>
								{parentCategory.name}
							</Link>
							<span aria-hidden="true">/</span>
						</>
					)}
					<Link href={"/san-pham?categoryId=" + product.categoryId}>
						{categoryName}
					</Link>
					<span aria-hidden="true">/</span>
					<span>{product.code ?? product.name}</span>
				</nav>
				<div className="product-detail-layout">
					<ProductGallery
						product={product}
						color={color}
						onColor={changeColor}
					/>
					<section className="product-panel">
						{/* Brand from Nhanh "Thương hiệu" (owner 28/10: "lấy từ Nhanh"); none set = the shop's own label. */}
						<p className="product-code">{brandName(product)}</p>
						<h1>{product.name}</h1>
						{/* SHEIN-style meta line under the title: product code (tap to copy) · rating. */}
						<div className="product-meta">
							{(variant?.sku ?? product.code) && (
								<CopyCode code={(variant?.sku ?? product.code) as string} />
							)}
							{reviews.summary && reviews.summary.count > 0 && (
								<a className="product-rating" href="#danh-gia">
									<Star aria-hidden="true" fill="currentColor" />
									<strong>
										{reviews.summary.average?.toLocaleString("vi-VN", {
											maximumFractionDigits: 1,
										})}
									</strong>
									<span>({reviews.summary.count} đánh giá)</span>
								</a>
							)}
							{/* "Đã bán …" lives here, not on product cards (owner 28/10: the home looked crowded). */}
							{soldLabel(product.soldRecently) && (
								<span className="product-sold">
									{soldLabel(product.soldRecently)}
								</span>
							)}
						</div>
						{price !== undefined &&
							(sale ? (
								<>
									<p className="product-price sale-price">
										{money(sale.price)}
										<s className="price-compare">{money(price)}</s>
										<span className="discount-pill">
											−{percentOff(price, sale.price)}%
										</span>
									</p>
									<div className="pdp-sale-band">
										<strong>
											{sale.kind === "campaign" ? "ƯU ĐÃI" : "FLASH SALE"}
										</strong>
										<span>Tiết kiệm {money(price - sale.price)}</span>
										{countdown && <span>{countdown.label}</span>}
									</div>
								</>
							) : (
								<p className="product-price">{money(price)}</p>
							))}
						<div className="variant-section">
							<p>
								Màu sắc:{" "}
								<strong>{color ? colorLabel(color) : "Đang cập nhật"}</strong>
							</p>
							<div
								className={
									"color-choices" + (photoChoices ? " color-photos" : "")
								}
							>
								{colors.map((c, i) => (
									<button
										key={c}
										aria-label={"Chọn màu " + colorLabel(c)}
										aria-pressed={color === c}
										onClick={() => changeColor(c)}
									>
										{photoChoices && colorPhotos[i] ? (
											<Image
												src={colorPhotos[i].url}
												alt=""
												width={56}
												height={74}
											/>
										) : (
											<span className="swatch-color" style={swatchStyle(c)} />
										)}
										{colorLabel(c)}
									</button>
								))}
							</div>
						</div>
						<div className="variant-section">
							<div className="section-head">
								<p>
									Kích cỡ{size ? ": " + size : ""}
									{size && sizeHint(chart, size) && (
										<span className="size-hint">
											{" "}
											· {sizeHint(chart, size)}
										</span>
									)}
								</p>
								<button
									className="text-link"
									onClick={(e) => showInfo("size", e.currentTarget)}
								>
									Hướng dẫn chọn size
								</button>
							</div>
							<div className="size-choices" ref={sizeChoices}>
								{sizes.map((s) => {
									const sku = resolveVariant(product.variants, color, s);
									return (
										<button
											key={s}
											disabled={!sku}
											aria-label={"Chọn size " + s}
											aria-pressed={size === s}
											// Desktop: hovering a size shows its measurement before choosing.
											data-hint={
												sizeHint(chart, s)
													? `Size ${s}: ${sizeHint(chart, s)}${chart?.hint ? " · " + chart.hint : ""}`
													: undefined
											}
											className={sku?.available === 0 ? "sold-out" : ""}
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
							{variant?.available === 0 && (
								<p className="field-error">Kích cỡ này hiện hết hàng.</p>
							)}
							{variant &&
								variant.available > 0 &&
								variant.available <= LOW_STOCK && (
									<p className="low-stock" role="status">
										Chỉ còn {variant.available} sản phẩm
									</p>
								)}
							{fitShare && (
								<p className="fit-share">
									<strong>{fitShare.percent}%</strong> khách đánh giá thấy vừa
									size ({fitShare.total} lượt)
								</p>
							)}
							{content?.model && (
								<p className="model-note">{modelNote(content.model)}</p>
							)}
							<a
								className="size-help"
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
							>
								Chưa chắc kích cỡ? Nhờ ELIMAZ tư vấn
								<ChevronRight aria-hidden="true" />
							</a>
						</div>
						<div className="product-quantity">
							<span>Số lượng</span>
							<div className="quantity-control">
								<button
									className="icon-button"
									aria-label="Giảm số lượng"
									disabled={quantity <= 1}
									onClick={() => setQuantity((x) => x - 1)}
								>
									<Minus size={16} />
								</button>
								<span>{quantity}</span>
								<button
									className="icon-button"
									aria-label="Tăng số lượng"
									disabled={
										!variant || quantity >= Math.min(20, variant.available)
									}
									onClick={() => setQuantity((x) => x + 1)}
								>
									<Plus size={16} />
								</button>
							</div>
						</div>
						{error && (
							<p className="field-error" role="alert">
								{error}
							</p>
						)}
						<div className="buy-row">
							<button
								className={"button buy add-line" + (justAdded ? " is-added" : "")}
								ref={buyButton}
								aria-label="Thêm vào giỏ hàng"
								disabled={
									adding ||
									buying ||
									!product.variants.length ||
									variant?.available === 0
								}
								onClick={add}
							>
								{justAdded ? <Check size={18} /> : <ShoppingBag size={18} />}
								{adding
									? "Đang thêm…"
									: justAdded
										? "Đã thêm vào giỏ"
										: "Thêm vào giỏ"}
							</button>
							<button
								className="button buy buy-now"
								type="button"
								disabled={
									adding ||
									buying ||
									!product.variants.length ||
									variant?.available === 0
								}
								onClick={buy}
							>
								<Zap size={18} aria-hidden="true" />
								{buying ? "Đang chuyển…" : "Mua ngay"}
							</button>
							<WishlistButton
								slug={product.slug}
								variantId={product.variants[0]?.id}
								name={product.name}
								className="pdp-wishlist"
							/>
						</div>
						<DeliveryEstimate
							estimate={deliveryEstimate}
							freeShipThreshold={freeShipThreshold}
							onOpen={(trigger) => showInfo("shipping", trigger)}
						/>
						<div className="product-services">
							<button onClick={(e) => showInfo("returns", e.currentTarget)}>
								<Undo2 size={21} />
								<span>
									Đổi sản phẩm<small>Trong 7 ngày · Xem điều kiện</small>
								</span>
								<ChevronRight aria-hidden="true" />
							</button>
						</div>
						<div className="product-help">
							<strong>Tư vấn sản phẩm</strong>
							<p>Chọn màu, chọn size hoặc cần hỗ trợ về sản phẩm?</p>
							<div>
								<a
									href={support.zalo}
									target="_blank"
									rel="noopener noreferrer"
								>
									Chat Zalo
								</a>
							</div>
						</div>
					</section>
					<section className="product-information">
						<details className="disclosure" open>
							<summary>Thông tin sản phẩm</summary>
							<div>
								{product.description?.length ? (
									<div className="product-description">
										{product.description.map((line, i) => (
											<p key={`${i}-${line.slice(0, 16)}`}>{line}</p>
										))}
									</div>
								) : null}
								<dl>
									<div>
										<dt>Thương hiệu</dt>
										<dd>{brandName(product)}</dd>
									</div>
									{/* Nhanh "Xuất xứ"; only shown for products where staff have set it (owner 2026-10-27). */}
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
									{/* Nhanh "Khối lượng" and package size, when staff entered them (owner 29/10). */}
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
									{product.packageCm && (
										<div>
											<dt>Kích thước gói hàng</dt>
											<dd>
												{product.packageCm.length} × {product.packageCm.width} ×{" "}
												{product.packageCm.height} cm
											</dd>
										</div>
									)}
									{/* Specifications from Nhanh attributes (Chất liệu, Kiểu cổ…), in Nhanh's order. */}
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
								<details className="disclosure product-care-disclosure">
									<summary>Chất liệu & hướng dẫn bảo quản</summary>
									{content?.material || content?.care?.length ? (
										<div className="product-care">
											{content.material && (
												<p>
													<strong>Chất liệu:</strong> {content.material}
												</p>
											)}
											{content.care?.length ? (
												<ul>
													{content.care.map((line) => (
														<li key={line}>{line}</li>
													))}
												</ul>
											) : null}
										</div>
									) : (
										<p>
											Thông tin chất liệu của mẫu đang được cập nhật. Liên hệ
											ELIMAZ để được tư vấn chất liệu và bảo quản.
										</p>
									)}
								</details>
							</div>
						</details>
						<details className="disclosure">
							<summary>Bảng size</summary>
							<div>
								{chart ? (
									<SizeChartTable chart={chart} selected={size} />
								) : (
									<p>
										Đối chiếu bảng của đúng mẫu; số đo cơ thể khác số đo trang
										phục.
									</p>
								)}
								<button
									className="text-link"
									onClick={(e) => showInfo("size", e.currentTarget)}
								>
									Xem cách đo
								</button>
							</div>
						</details>
						<details className="disclosure">
							<summary>Hướng dẫn mua hàng và hỗ trợ</summary>
							<div className="product-purchase-guide">
								<details open>
									<summary>Đặt hàng và xác nhận</summary>
									<p>
										Chọn màu, kích cỡ, thêm vào giỏ và gửi thông tin nhận hàng.
										Kiểm tra phí theo địa chỉ và dịch vụ trước khi đặt.
									</p>
								</details>
								<details>
									<summary>Theo dõi đơn hàng</summary>
									<p>
										Dùng liên kết được cấp sau khi tiếp nhận đơn. Nếu cần hỗ
										trợ, nhắn {support.label}.
									</p>
								</details>
								<details>
									<summary>Yêu cầu đổi sản phẩm</summary>
									<p>
										Gửi mã đơn, sản phẩm và nhu cầu hỗ trợ. Nhân viên kiểm tra
										điều kiện trước khi xác nhận phương án.
									</p>
								</details>
							</div>
						</details>
					</section>
				</div>
			</div>
			{showDock && (
				<aside
					className="product-sticky-buy"
					aria-label="Mua sản phẩm đang xem"
				>
					<div>
						<small>
							{color}
							{size ? " / " + size : ""}
						</small>
						{price !== undefined && (
							<strong>{money(sale?.price ?? price)}</strong>
						)}
					</div>
					<button
						className={"button buy add-line" + (justAdded ? " is-added" : "")}
						type="button"
						onClick={add}
						disabled={
							adding ||
							buying ||
							!product.variants.length ||
							variant?.available === 0
						}
					>
						{justAdded ? <Check size={18} /> : <ShoppingBag size={18} />}
						<span className="dock-add-text">
							{adding
								? "Đang thêm…"
								: justAdded
									? "Đã thêm"
									: variant?.available === 0
										? "Tạm hết size"
										: "Thêm vào giỏ"}
						</span>
					</button>
					<button
						className="button buy buy-now"
						type="button"
						onClick={buy}
						disabled={
							adding ||
							buying ||
							!product.variants.length ||
							variant?.available === 0
						}
					>
						{buying ? "Đang chuyển…" : "Mua ngay"}
					</button>
				</aside>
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
						color={color}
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
		icon: Truck,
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
		icon: RefreshCw,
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
	const Icon = policy.icon;
	const title =
		withFreeShip(policy.title, freeShipThreshold) ??
		`Giao hàng trong ${deliveryDays}`;
	const sections = policy.sections.flatMap(
		([heading, raw, fallback]: readonly string[]) => {
			const copy = withFreeShip(raw, freeShipThreshold) ?? fallback;
			return copy === undefined ? [] : [[heading, copy] as const];
		},
	);
	return (
		<div className="policy-sheet">
			<div className="policy-sheet-lead">
				<Icon aria-hidden="true" />
				<div>
					<p className="kicker">ELIMAZ · THÔNG TIN MUA SẮM</p>
					<h3>{title}</h3>
				</div>
			</div>
			<div className="policy-sheet-content">
				{sections.map(([title, copy]) => (
					<section key={title}>
						<h3>{title}</h3>
						<p>{copy}</p>
					</section>
				))}
			</div>
			<Link
				className="text-link"
				href={policy.href}
				target="_blank"
				rel="noopener noreferrer"
			>
				Xem chính sách đầy đủ <ExternalLink aria-hidden="true" />
				<span className="sr-only"> (mở tab mới)</span>
			</Link>
			<button type="button" className="button full" onClick={onClose}>
				Tiếp tục xem sản phẩm
			</button>
		</div>
	);
}
