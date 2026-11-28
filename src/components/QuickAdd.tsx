"use client";
import * as Primitive from "@radix-ui/react-dialog";
import { useRef, useState } from "react";
import { track } from "../features/analytics/track";
import { addToCart, cartWriteMessage } from "../features/cart/store";
import { sizeChartFor, sizeHint } from "../features/catalog/size-charts";
import { sortSizes } from "../features/catalog/sizes";
import { colorLabel } from "../features/catalog/swatch";
import { resolveVariant } from "../features/catalog/variant-selection";
import type { PublicProduct } from "../features/commerce/contracts";
import { usePromotions, variantSale } from "../features/promotions/client";
import { AddedToast } from "./AddedToast";
import { Icon } from "./lab/Icon";
import { Price } from "./lab/Price";
import Image from "./Photo";
import Link from "./SmartLink";

/** The shop's free-shipping threshold, published on <html> by the layout (absent = no free-shipping line). */
const freeShip = () => {
	const value = Number(document.documentElement.dataset.freeShip);
	return value > 0 ? value : undefined;
};

/**
 * "Thêm nhanh" (approved 2026-10-24): a bag button on the card photo opens colour (as photos) and size, then adds
 * to the cart without leaving the list. Phones get a bottom sheet, laptops a side panel (lab "Thanh lịch tối giản").
 * A model with one colour and one size in stock is added straight away.
 */
export function QuickAdd({
	product,
	initialColor,
	toast = true,
	label = "Thêm",
	className = "quick tap quick-add",
}: {
	product: PublicProduct;
	initialColor?: string;
	/** false inside the cart, which shows the new line itself. */
	toast?: boolean;
	/** Visible text; the card shows the icon only. */
	label?: string;
	className?: string;
}) {
	const colors = Object.keys(product.galleryByColor).filter((c) =>
		product.variants.some((v) => v.color === c),
	);
	const inStock = product.variants.filter((v) => v.available > 0);
	const [open, setOpen] = useState(false),
		[color, setColor] = useState(""),
		[size, setSize] = useState(""),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[added, setAdded] = useState<{
			variantId: string;
			quantity: number;
			at: number;
		} | null>(null),
		[anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const promotions = usePromotions();
	// The same chart as the product page: chosen by the product's category in the CRM, never guessed from its name.
	const chart = product.categoryName
		? sizeChartFor(product.categoryName)
		: undefined;
	const sizes = sortSizes([
		...new Set(
			product.variants.filter((v) => v.color === color).map((v) => v.size),
		),
	]);
	const variant = resolveVariant(product.variants, color, size);
	const shown = variant ?? product.variants.find((v) => v.color === color);
	const price = shown
		? (variantSale(promotions, shown)?.price ?? shown.unitPrice)
		: undefined;
	const photo = product.galleryByColor[color]?.[0];
	if (!inStock.length) return null;

	async function add(id: string) {
		setBusy(true);
		setError("");
		try {
			await addToCart({ variantId: id, quantity: 1 });
			const v = product.variants.find((x) => x.id === id);
			const each = variantSale(promotions, v)?.price ?? v?.unitPrice ?? 0;
			track("add_to_cart", {
				value: each,
				items: [
					{
						item_id: id,
						item_name: product.name,
						item_variant: v ? `${v.color} / ${v.size}` : undefined,
						price: each,
						quantity: 1,
					},
				],
			});
			setOpen(false);
			if (toast) setAdded({ variantId: id, quantity: 1, at: Date.now() });
		} catch (e) {
			setError(
				cartWriteMessage(e) ?? "Chưa thêm được vào giỏ. Vui lòng thử lại.",
			);
		} finally {
			setBusy(false);
		}
	}
	function start() {
		// One colour and one size in stock: added straight away, unless it has no price yet (0 ₫ is never sold).
		if (
			inStock.length === 1 &&
			colors.length <= 1 &&
			inStock[0].unitPrice > 0
		) {
			void add(inStock[0].id);
			return;
		}
		const first =
			initialColor &&
			product.variants.some((v) => v.color === initialColor && v.available)
				? initialColor
				: (inStock[0]?.color ?? colors[0] ?? "");
		setColor(first);
		setSize("");
		setError("");
		// As on the live site (owner 04/11, list item 64): from 1000px the panel opens over the card it came from.
		const rect = trigger.current
			?.closest(".product-card, .addon-card")
			?.getBoundingClientRect();
		setAnchor(
			rect && matchMedia("(min-width:1000px)").matches
				? {
						top: Math.max(16, Math.min(rect.top, innerHeight - 460)),
						left: Math.max(16, Math.min(rect.left, innerWidth - 376)),
					}
				: null,
		);
		setOpen(true);
	}
	return (
		<>
			<button
				ref={trigger}
				type="button"
				className={className}
				aria-label={`Thêm nhanh ${product.name} vào giỏ`}
				aria-haspopup="dialog"
				disabled={busy}
				onClick={start}
			>
				{className.includes("quick-add") ? (
					<span>
						<Icon name="quickbag" />
					</span>
				) : (
					<>
						<Icon name="quickbag" />
						<span>{label}</span>
					</>
				)}
			</button>
			{/* Quick add: photo, name, price and "Xem chi tiết" on top; colour photos with their names and sizes; "Thêm vào
			    giỏ hàng" at the bottom. A bottom sheet below 1000px; from 1000px a panel over the card (as live). */}
			<Primitive.Root open={open} onOpenChange={setOpen}>
				<Primitive.Portal>
					<Primitive.Overlay className="scrim quick-overlay" />
					<Primitive.Content
						className={
							"sheet k-sheet dialog-content dialog-quick" +
							(anchor ? " quick-anchored" : "")
						}
						aria-describedby={undefined}
						style={anchor ? { top: anchor.top, left: anchor.left } : undefined}
					>
						<header className="sh-h">
							<div className="qh">
								<span className="th">
									{photo && <Image src={photo.url} alt="" fill sizes="56px" />}
								</span>
								<span>
									<Primitive.Title asChild>
										<b>{product.name}</b>
									</Primitive.Title>
									{price !== undefined && (
										<span className="pr">
											<Price
												price={shown?.unitPrice ?? price}
												sale={
													price < (shown?.unitPrice ?? price)
														? price
														: undefined
												}
											/>
										</span>
									)}
									<Link
										className="lnk"
										href={
											"/san-pham/" +
											product.slug +
											(color ? "?mau=" + encodeURIComponent(color) : "")
										}
									>
										Xem chi tiết
									</Link>
								</span>
							</div>
							<Primitive.Close className="tap" aria-label="Đóng">
								<Icon name="x" />
							</Primitive.Close>
						</header>
						<div className="sh-b">
							<div className="opt-h">
								<span>
									Màu sắc: <b>{colorLabel(color)}</b>
								</span>
							</div>
							<div className="colors colors-named">
								{colors.map((c) => {
									const img = product.galleryByColor[c]?.[0];
									const any = product.variants.some(
										(v) => v.color === c && v.available > 0,
									);
									return (
										<button
											type="button"
											key={c}
											aria-pressed={color === c}
											aria-label={"Chọn màu " + colorLabel(c)}
											disabled={!any}
											onClick={() => {
												setColor(c);
												if (
													!resolveVariant(product.variants, c, size)?.available
												)
													setSize("");
											}}
										>
											<span className="th">
												{img && (
													<Image src={img.url} alt="" fill sizes="48px" />
												)}
											</span>
											<span className="nm">{colorLabel(c)}</span>
										</button>
									);
								})}
							</div>
							<div className="opt-h">
								<span>
									Kích cỡ:{" "}
									<b>
										{size ? (
											<>
												{size}
												{sizeHint(chart, size) && (
													<>
														{" · "}
														<span className="muted">
															{sizeHint(chart, size)}
														</span>
													</>
												)}
											</>
										) : (
											"Chọn kích cỡ"
										)}
									</b>
								</span>
							</div>
							<div className="sizes size-choices quick-sizes">
								{sizes.map((s) => {
									const v = resolveVariant(product.variants, color, s);
									return (
										<button
											type="button"
											key={s}
											className={v?.available ? "" : "so"}
											aria-pressed={size === s}
											aria-label={
												"Chọn size " + s + (v?.available ? "" : " (hết hàng)")
											}
											disabled={!v?.available}
											onClick={() => setSize(s)}
										>
											{s}
										</button>
									);
								})}
							</div>
							{error && (
								<p className="ferr field-error" role="alert">
									{error}
								</p>
							)}
						</div>
						<footer className="sh-f">
							<button
								type="button"
								className="btn btn-buy wide button buy"
								disabled={
									!variant?.available || busy || (variant?.unitPrice ?? 1) <= 0
								}
								onClick={() => variant && void add(variant.id)}
							>
								{!busy && !(variant && variant.unitPrice <= 0) && (
									<Icon name="bag" />
								)}
								{busy
									? "Đang thêm…"
									: variant && variant.unitPrice <= 0
										? "Chưa mở bán"
										: variant
											? "Thêm vào giỏ hàng"
											: "Chọn size để thêm"}
							</button>
						</footer>
					</Primitive.Content>
				</Primitive.Portal>
			</Primitive.Root>
			{added && (
				<AddedToast
					key={added.at}
					product={product}
					added={added}
					freeShipThreshold={freeShip()}
					onClose={() => setAdded(null)}
				/>
			)}
		</>
	);
}
