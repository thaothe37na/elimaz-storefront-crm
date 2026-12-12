"use client";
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
	// Lab price check (pricerev): what changed per piece, then agree or go back to the cart.
	return (
		<section
			className="pricerev checkout-price-review"
			ref={panel}
			role="region"
			tabIndex={-1}
			aria-label="Kiểm tra giá cập nhật"
		>
			<b>Giá sản phẩm đã cập nhật</b>
			<span>Kiểm tra giá hiện tại trước khi đặt hàng.</span>
			{changes.map((change) => {
				const product = products.find((p) =>
						p.variants.some((v) => v.id === change.variantId),
					),
					variant = product?.variants.find((v) => v.id === change.variantId);
				const diff = change.currentPrice - change.previousPrice;
				return (
					<div className="prow" key={change.variantId}>
						<span>
							{product?.name ?? "Thiết kế ELIMAZ"}
							{variant && (
								<small>
									{variant.color} · Size {variant.size} · SL {change.quantity}
								</small>
							)}
						</span>
						<span>
							<small>Giá đã xem</small>
							{money(change.previousPrice)}
						</span>
						<span>
							<small>Giá hiện tại</small>
							<b>{money(change.currentPrice)}</b>
							<small>
								{diff > 0 ? "+" : ""}
								{money(diff)} / sản phẩm
							</small>
						</span>
					</div>
				);
			})}
			<div className="row2">
				<button
					type="button"
					className="btn btn-dark"
					disabled={disabled}
					onClick={onAccept}
				>
					Đồng ý giá cập nhật
				</button>
				<Link href="/gio-hang" className="btn btn-line">
					Quay lại giỏ
				</Link>
			</div>
		</section>
	);
}
