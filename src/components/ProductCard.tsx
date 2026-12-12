"use client";
import { useState } from "react";
import { cardSwatches, colorLabel } from "../features/catalog/swatch";
import type { PublicProduct } from "../features/commerce/contracts";
import {
	percentOff,
	usePromotions,
	variantSale,
} from "../features/promotions/client";
import { ColorThumb } from "./lab/ColorThumb";
import { Price } from "./lab/Price";
import Image from "./Photo";
import { QuickAdd } from "./QuickAdd";
import Link from "./SmartLink";
import { WishlistButton } from "./WishlistButton";

export { money } from "../features/format/money";
export function ProductCard({
	product,
	preferredColor,
	priority = false,
	stockNote = false,
}: {
	product: PublicProduct;
	preferredColor?: string;
	/** Flash sale cards (owner 04/11): "Chỉ còn n chiếc" under the price when the shown colour has 1–5 left. */
	stockNote?: boolean;
	/** First row of a listing: load eagerly so the largest image paints early (LCP). */
	priority?: boolean;
}) {
	const allColors = [
		...new Set([
			...product.variants.map((v) => v.color),
			...Object.keys(product.galleryByColor),
		]),
	];
	// Owner 04/11: only colours a shopper can actually pick here — in stock and with their own photo; a colour that
	// is sold out or has no photo is hidden rather than offered (tapping it looked like a fault).
	const pickable = allColors.filter(
		(c) =>
			!!product.galleryByColor[c]?.length &&
			product.variants.some((v) => v.color === c && v.available > 0),
	);
	const colors = pickable.length ? pickable : allColors.slice(0, 1);
	const [color, setColor] = useState(
		preferredColor && colors.includes(preferredColor)
			? preferredColor
			: (colors[0] ?? ""),
	);
	// Owner 04/11: a colour the CRM has no photo for keeps the model's own photo (dot still shows the colour), not the
	// "ảnh đang được bổ sung" placeholder.
	const ownPhotos = product.galleryByColor[color];
	const photos = ownPhotos?.length
		? ownPhotos
		: (Object.values(product.galleryByColor).find((g) => g.length) ?? []);
	const image = photos[0];
	// A photo that fails to load shows the same placeholder as a product without photos, not a broken box.
	const [broken, setBroken] = useState("");
	const variant = product.variants.find((v) => v.color === color);
	// Lab card: a model without a price yet (0 ₫ in the CRM) reads "Chưa mở bán" and has no quick add.
	const priced = !!variant && variant.unitPrice > 0;
	// Real stock of the shown colour (the CRM), for the flash-sale "Chỉ còn n chiếc" note.
	const left = product.variants
		.filter((v) => v.color === color)
		.reduce((n, v) => n + Math.max(0, v.available), 0);
	const anyPriced = product.variants.some((v) => v.unitPrice > 0);
	const promotions = usePromotions();
	const sale = variant ? variantSale(promotions, variant) : undefined;
	const href =
		"/san-pham/" +
		product.slug +
		(color ? "?mau=" + encodeURIComponent(color) : "");
	const second = photos[1];
	const swatches = cardSwatches(colors);
	const off =
		variant && sale && sale.price < variant.unitPrice
			? percentOff(variant.unitPrice, sale.price)
			: 0;
	// Lab "Thanh lịch tối giản" card (fcard): photo (second photo on hover) with the discount, heart and quick bag on
	// it, and the colours floating on the photo (owner 04/11); name; price.
	return (
		<article className="pc product-card">
			<div className="im">
				<Link href={href} className="product-picture" aria-label={product.name}>
					{image && broken !== image.url ? (
						<>
							<Image
								src={image.url}
								alt={image.alt}
								fill
								sizes="(min-width:760px) 25vw, 50vw"
								priority={priority}
								onError={() => setBroken(image.url)}
							/>
							{second && (
								<Image
									src={second.url}
									alt=""
									fill
									sizes="(min-width:760px) 25vw, 50vw"
									className="alt"
								/>
							)}
						</>
					) : (
						<span className="noimg no-image">
							<b>ELIMAZ</b>
							Ảnh sản phẩm đang được bổ sung
						</span>
					)}
				</Link>
				{off > 0 && <span className="tagd">−{off}%</span>}
				<WishlistButton
					slug={product.slug}
					variantId={product.variants[0]?.id}
					name={product.name}
					className="heart tap card-wishlist"
				/>
				{anyPriced && <QuickAdd product={product} initialColor={color} />}
				{/* Every colour of the model (one colour too) as a small round crop of its own photo (owner 04/11: a patterned
				    piece cannot be shown by a flat colour); a colour with no photo falls back to the dot from its CRM name
				    (features/catalog/swatch.ts). A tap shows the card — photo, price, link — in that colour. They float on
				    the photo, bottom left (owner 04/11), without a "N màu" count (owner 04/11: not needed). */}
				{colors.length > 1 && (
					<div
						className="sw sw-float"
						role="group"
						aria-label={`${colors.length} màu của ${product.name}`}
					>
						{/* 4+ colours: two crops and "+N", which opens the product with every colour (owner 06/11). */}
						{swatches.shown.map((c) => (
							<button
								key={c}
								className="swb swatch"
								type="button"
								aria-label={"Xem màu " + colorLabel(c)}
								aria-pressed={color === c}
								onClick={() => setColor(c)}
							>
								<ColorThumb
									color={c}
									src={product.galleryByColor[c]?.[0]?.url}
								/>
							</button>
						))}
						{swatches.more > 0 && (
							<Link
								href={href}
								className="swb sw-more"
								aria-label={`Xem đủ ${colors.length} màu`}
							>
								<i className="cthumb" aria-hidden="true">
									+{swatches.more}
								</i>
							</Link>
						)}
					</div>
				)}
			</div>
			<h3 className="nm">
				<Link href={href}>{product.name}</Link>
			</h3>
			<div className="pr">
				{priced ? (
					<Price price={variant.unitPrice} sale={sale?.price} />
				) : (
					<span className="muted">Chưa mở bán</span>
				)}
			</div>
			{stockNote && left > 0 && left <= 5 && (
				<p className="stk">Chỉ còn {left} chiếc</p>
			)}
		</article>
	);
}
