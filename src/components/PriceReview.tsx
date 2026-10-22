"use client";
import Image from "next/image";
import { useEffect, useRef } from "react";
import type { PriceChange } from "../features/checkout/price-review";
import type { PublicProduct } from "../features/commerce/contracts";
import { money } from "./ProductCard";
import Link from "./SmartLink";
export function PriceReview({
	changes,
	products,
	disabled,
	onAccept,
}: {
	changes: PriceChange[];
	products: PublicProduct[];
	disabled: boolean;
	onAccept: () => void;
}) {
	const panel = useRef<HTMLElement>(null);
	useEffect(() => {
		panel.current?.focus();
	}, [changes]);
	return (
		<section
			className="checkout-price-review"
			ref={panel}
			role="region"
			tabIndex={-1}
			aria-label="Kiểm tra giá cập nhật"
		>
			<h2>Giá sản phẩm đã cập nhật</h2>
			<p>Kiểm tra giá hiện tại trước khi đặt hàng.</p>
			<div>
				{changes.map((change) => {
					const product = products.find((p) =>
							p.variants.some((v) => v.id === change.variantId),
						),
						variant = product?.variants.find((v) => v.id === change.variantId),
						photo =
							product && variant
								? product.galleryByColor[variant.color]?.[0]
								: undefined;
					return (
						<article key={change.variantId}>
							<div className="price-review-product">
								{photo && (
									<Image src={photo.url} alt="" width={64} height={86} />
								)}
								<div>
									<h3>{product?.name ?? "Thiết kế ELIMAZ"}</h3>
									{variant && (
										<p>
											{variant.color} / {variant.size} · SL {change.quantity}
										</p>
									)}
								</div>
							</div>
							<dl>
								<div>
									<dt>Giá đã xem / sản phẩm</dt>
									<dd>{money(change.previousPrice)}</dd>
								</div>
								<div>
									<dt>Giá hiện tại / sản phẩm</dt>
									<dd>{money(change.currentPrice)}</dd>
								</div>
								<div>
									<dt>Chênh lệch / sản phẩm</dt>
									<dd>
										{change.currentPrice > change.previousPrice ? "+" : ""}
										{money(change.currentPrice - change.previousPrice)}
									</dd>
								</div>
							</dl>
						</article>
					);
				})}
			</div>
			<div className="price-review-actions">
				<button
					type="button"
					className="button"
					disabled={disabled}
					onClick={onAccept}
				>
					Đồng ý giá cập nhật
				</button>
				<Link href="/gio-hang" className="text-link">
					Quay lại giỏ
				</Link>
			</div>
		</section>
	);
}
