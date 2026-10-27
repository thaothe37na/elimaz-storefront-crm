"use client";
import { useState } from "react";
import { soldLabel } from "../features/catalog/sold";
import { colorLabel, swatchStyle } from "../features/catalog/swatch";
import type { PublicProduct } from "../features/commerce/contracts";
import { isNew } from "../features/content/products";
import {
	percentOff,
	usePromotions,
	variantSale,
} from "../features/promotions/client";
import Image from "./Photo";
import { QuickAdd } from "./QuickAdd";
import Link from "./SmartLink";
import { WishlistButton } from "./WishlistButton";
export const money = (amount: number) =>
	new Intl.NumberFormat("vi-VN", {
		style: "currency",
		currency: "VND",
		maximumFractionDigits: 0,
	}).format(amount);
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
	const promotions = usePromotions();
	const sale = variant ? variantSale(promotions, variant) : undefined;
	const href =
		"/san-pham/" +
		product.slug +
		(color ? "?mau=" + encodeURIComponent(color) : "");
	return (
		<article className="product-card">
			<div className="product-media">
				<Link href={href} className="product-picture" aria-label={product.name}>
					{image && broken !== image.url ? (
						<Image
							src={image.url}
							alt={image.alt}
							fill
							sizes="(min-width:1000px) 25vw, 50vw"
							priority={priority}
							onError={() => setBroken(image.url)}
						/>
					) : (
						<span className="no-image">
							<strong>ELIMAZ</strong>
							Ảnh sản phẩm đang được bổ sung
						</span>
					)}
				</Link>
				<WishlistButton
					slug={product.slug}
					variantId={product.variants[0]?.id}
					name={product.name}
					className="card-wishlist"
				/>
				<QuickAdd product={product} initialColor={color} />
			</div>
			<div
				className="swatch-row"
				role="group"
				aria-label={"Màu của " + product.name}
			>
				{colors.map((c) => (
					<button
						key={c}
						className="swatch"
						type="button"
						aria-label={"Xem màu " + colorLabel(c)}
						aria-pressed={color === c}
						onClick={() => setColor(c)}
					>
						<span className="swatch-color" style={swatchStyle(c)} />
					</button>
				))}
				{/* "MỚI" sits beside the colour count, not on the photo: Nhanh photos carry the product code in that corner
				    (owner 28/10: the badge over it read "E MỚI 56"). */}
				{(isNew(product) || colors.length > 0) && (
					<span className="card-tags">
						{isNew(product) && <span className="badge-new">MỚI</span>}
						{colors.length > 0 && (
							<small className="color-count">{colors.length} màu</small>
						)}
					</span>
				)}
			</div>
			<h3>
				<Link href={href}>{product.name}</Link>
			</h3>
			{soldLabel(product.soldRecently) && (
				<p className="card-sold">{soldLabel(product.soldRecently)}</p>
			)}
			{variant && sale ? (
				<p className="price sale-price">
					{money(sale.price)} <s>{money(variant.unitPrice)}</s>
				</p>
			) : variant ? (
				<p className="price">{money(variant.unitPrice)}</p>
			) : (
				<p className="muted text-xs">Chưa mở bán</p>
			)}
		</article>
	);
}
