"use client";
import type { PublicProduct } from "../features/commerce/contracts";
import { usePromotions, variantSale } from "../features/promotions/client";
import { Price } from "./lab/Price";
import Image from "./Photo";
import { QuickAdd } from "./QuickAdd";
import Link from "./SmartLink";

/**
 * "Mua thêm để được miễn phí giao" in the cart, option A (owner 06/11, mockup "bộ phối + mua thêm"): a compact row —
 * small photo, one-line name, price and one "Thêm" (no heart or quick bag, which doubled the button). Photo and name
 * open the product. Lab markup `.ao` (docs/design/lab/src/full.js).
 */
export function AddonCard({ product }: { product: PublicProduct }) {
	const promotions = usePromotions();
	// The first colour a shopper can pick (in stock, with a photo), as on the product card.
	const color =
		Object.keys(product.galleryByColor).find(
			(c) =>
				!!product.galleryByColor[c]?.length &&
				product.variants.some((v) => v.color === c && v.available > 0),
		) ??
		product.variants[0]?.color ??
		"";
	const photo = (
		product.galleryByColor[color]?.length
			? product.galleryByColor[color]
			: (Object.values(product.galleryByColor).find((g) => g.length) ?? [])
	)[0];
	const variant = product.variants.find((v) => v.color === color);
	const sale = variant ? variantSale(promotions, variant) : undefined;
	const href =
		"/san-pham/" +
		product.slug +
		(color ? "?mau=" + encodeURIComponent(color) : "");
	return (
		<div className="ao addon-card">
			<Link href={href} className="th" aria-label={product.name}>
				{photo && <Image src={photo.url} alt="" fill sizes="72px" />}
			</Link>
			<span className="ao-i">
				<Link href={href} className="nm">
					{product.name}
				</Link>
				<span className="pr">
					<Price price={variant?.unitPrice ?? 0} sale={sale?.price} />
				</span>
				<QuickAdd
					product={product}
					initialColor={color}
					toast={false}
					className="btn btn-line sm addon-add"
					label="Thêm"
				/>
			</span>
		</div>
	);
}
