"use client";
import * as Primitive from "@radix-ui/react-dialog";
import { ShoppingBag, X } from "lucide-react";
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
import Image from "./Photo";
import { money } from "./ProductCard";
import Link from "./SmartLink";

/** Cart with a plus in the basket (SHEIN's quick-add mark, approved 2026-10-24). */
function CartPlus() {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M2.5 3h2.2l2.4 11.2a1.6 1.6 0 0 0 1.6 1.3h8.9a1.6 1.6 0 0 0 1.6-1.2L21 6.5H6" />
			<circle cx="9" cy="20" r="1.3" />
			<circle cx="17.5" cy="20" r="1.3" />
			<path d="M13 8.2v4.6M10.7 10.5h4.6" />
		</svg>
	);
}
/** The shop's free-shipping threshold, published on <html> by the layout (absent = no free-shipping line). */
const freeShip = () => {
	const value = Number(document.documentElement.dataset.freeShip);
	return value > 0 ? value : undefined;
};

/**
 * "Thêm nhanh" (approved 2026-10-24): a bag button on the card photo opens colour (as photos) and size, then adds
 * to the cart without leaving the list. Phones get a bottom sheet; from 1000px the panel opens over the card. A
 * model with one colour and one size in stock is added straight away.
 */
export function QuickAdd({
	product,
	initialColor,
	toast = true,
	label = "Thêm",
	className = "quick-add",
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
	// The same chart as the product page: chosen by the product's category in Nhanh, never guessed from its name.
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
		if (inStock.length === 1 && colors.length <= 1) {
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
				<CartPlus />
				{className !== "quick-add" && <span>{label}</span>}
			</button>
			<Primitive.Root open={open} onOpenChange={setOpen}>
				<Primitive.Portal>
					<Primitive.Overlay className="dialog-overlay quick-overlay" />
					<Primitive.Content
						className="dialog-content dialog-quick"
						aria-describedby={undefined}
						style={anchor ? { top: anchor.top, left: anchor.left } : undefined}
					>
						<div className="quick-head">
							{photo && <Image src={photo.url} alt="" width={64} height={86} />}
							<div>
								<Primitive.Title className="quick-title">
									{product.name}
								</Primitive.Title>
								{price !== undefined && (
									<p className="quick-price">{money(price)}</p>
								)}
								<Link
									className="text-link"
									href={
										"/san-pham/" +
										product.slug +
										(color ? "?mau=" + encodeURIComponent(color) : "")
									}
								>
									Xem chi tiết
								</Link>
							</div>
							<Primitive.Close className="icon-button" aria-label="Đóng">
								<X aria-hidden="true" />
							</Primitive.Close>
						</div>
						<p className="quick-label">
							Màu sắc: <b>{colorLabel(color)}</b>
						</p>
						<div className="quick-colors">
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
											if (!resolveVariant(product.variants, c, size)?.available)
												setSize("");
										}}
									>
										{img && (
											<Image src={img.url} alt="" width={44} height={58} />
										)}
										<span>{colorLabel(c)}</span>
									</button>
								);
							})}
						</div>
						<p className="quick-label">
							Kích cỡ
							{size && (
								<>
									: <b>{size}</b>
								</>
							)}
							{size && sizeHint(chart, size) && <> · {sizeHint(chart, size)}</>}
						</p>
						<div className="size-choices quick-sizes">
							{sizes.map((s) => {
								const v = resolveVariant(product.variants, color, s);
								return (
									<button
										type="button"
										key={s}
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
							<p className="field-error" role="alert">
								{error}
							</p>
						)}
						<button
							type="button"
							className="button buy w-full"
							disabled={!variant?.available || busy}
							onClick={() => variant && void add(variant.id)}
						>
							<ShoppingBag aria-hidden="true" />
							{busy
								? "Đang thêm…"
								: variant
									? "Thêm vào giỏ hàng"
									: "Chọn size để thêm"}
						</button>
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
