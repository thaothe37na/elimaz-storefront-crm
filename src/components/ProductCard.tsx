"use client";
import { useState } from "react";
import { colorLabel, swatchStyle } from "../features/catalog/swatch";
import type { PublicProduct } from "../features/commerce/contracts";
import {
	percentOff,
	usePromotions,
	variantSale,
} from "../features/promotions/client";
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
}: {
	product: PublicProduct;
	preferredColor?: string;
	/** First row of a listing: load eagerly so the largest image paints early (LCP). */
	priority?: boolean;
}) {
	const colors = [
		...new Set([
			...product.variants.map((v) => v.color),
			...Object.keys(product.galleryByColor),
		]),
	];
	const [color, setColor] = useState(
		preferredColor && colors.includes(preferredColor)
			? preferredColor
			: (colors[0] ?? ""),
	);
	const image = product.galleryByColor[color]?.[0];
	// A photo that fails to load shows the same placeholder as a product without photos, not a broken box.
	const [broken, setBroken] = useState("");
	const variant = product.variants.find((v) => v.color === color);
	// Lab card: a model without a price yet (0 ₫ in Nhanh) reads "Chưa mở bán" and has no quick add.
	const priced = !!variant && variant.unitPrice > 0;
	const anyPriced = product.variants.some((v) => v.unitPrice > 0);
	const promotions = usePromotions();
	const sale = variant ? variantSale(promotions, variant) : undefined;
	const href =
		"/san-pham/" +
		product.slug +
		(color ? "?mau=" + encodeURIComponent(color) : "");
	const photos = product.galleryByColor[color] ?? [];
	const second = photos[1];
	const off =
		variant && sale && sale.price < variant.unitPrice
			? percentOff(variant.unitPrice, sale.price)
			: 0;
	// Lab "Thanh lịch tối giản" card (fcard): photo (second photo on hover) with the discount, heart and quick bag on
	// it; name in two lines; price; the first two colours and how many there are.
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
			{colors.length > 0 && (
				<div className="sw" role="group" aria-label={"Màu của " + product.name}>
					{colors.slice(0, 2).map((c) => (
						<button
							key={c}
							className="swb swatch"
							type="button"
							aria-label={"Xem màu " + colorLabel(c)}
							aria-pressed={color === c}
							onClick={() => setColor(c)}
						>
							<i style={swatchStyle(c)} />
						</button>
					))}
					<span>{colors.length} màu</span>
				</div>
			)}
		</article>
	);
}
