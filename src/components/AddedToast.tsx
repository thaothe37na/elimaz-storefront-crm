"use client";
import { CircleCheck, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useCart } from "../features/cart/store";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { salePrice, usePromotions } from "../features/promotions/client";
import { money } from "./ProductCard";
import Link from "./SmartLink";

/**
 * Approved add-to-cart feedback (2026-10-24, replaces the blocking "Thêm giỏ thành công" panel): a card under the
 * header with what was added, the free-shipping gap and "Xem giỏ hàng". No overlay and no scroll lock, so the page
 * and header never move. It closes itself when the bar along its bottom runs out (5 s; pointer or focus inside
 * pauses it), with × or with Escape.
 */
export function AddedToast({
	product,
	added,
	freeShipThreshold,
	onClose,
}: {
	product: PublicProduct;
	added: { variantId: string; quantity: number };
	freeShipThreshold?: number;
	onClose: () => void;
}) {
	const lines = useCart();
	const { items, status } = useProducts(lines.map((l) => l.variantId));
	const promotions = usePromotions();
	const variant = product.variants.find((v) => v.id === added.variantId);
	const photo = variant
		? product.galleryByColor[variant.color]?.[0]
		: undefined;
	const priceOf = (id: string, list: number) =>
		salePrice(promotions, id)?.price ?? list;
	let subtotal = 0,
		complete = status === "ready";
	for (const line of lines) {
		const v = items
			.flatMap((p) => p.variants)
			.find((x) => x.id === line.variantId);
		if (!v) complete = false;
		else subtotal += priceOf(v.id, v.unitPrice) * line.quantity;
	}
	const count = lines.reduce((n, l) => n + l.quantity, 0);
	// Just under the header wherever the page is scrolled (the phone header shows only its search bar once scrolled).
	const [top, setTop] = useState<number>();
	useEffect(() => {
		const bottom = document
			.querySelector(".site-header")
			?.getBoundingClientRect().bottom;
		setTop(Math.max(8, (bottom ?? 0) + 8));
	}, []);
	// Closes after 5 s of not being looked at: pointer or focus inside pauses the countdown (the bar along the bottom
	// only shows it; reduced-motion settings that stop animations must not keep the card open forever).
	const [paused, setPaused] = useState(false);
	const left = useRef(5000);
	useEffect(() => {
		if (paused) return;
		const started = Date.now();
		const timer = setTimeout(onClose, left.current);
		return () => {
			clearTimeout(timer);
			left.current = Math.max(0, left.current - (Date.now() - started));
		};
	}, [paused, onClose]);
	useEffect(() => {
		const key = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	}, [onClose]);
	return (
		<section
			className="added-toast"
			style={{ top }}
			onPointerEnter={() => setPaused(true)}
			onPointerLeave={() => setPaused(false)}
			onFocus={() => setPaused(true)}
			onBlur={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget as Node | null))
					setPaused(false);
			}}
			role="status"
			aria-label="Đã thêm vào giỏ hàng"
		>
			<p className="added-toast-head">
				<CircleCheck aria-hidden="true" />
				Đã thêm vào giỏ hàng
				<button type="button" aria-label="Đóng thông báo" onClick={onClose}>
					<X aria-hidden="true" />
				</button>
			</p>
			<div className="added-toast-item">
				<span className="added-toast-photo">
					{photo && <Image src={photo.url} alt="" fill sizes="62px" />}
				</span>
				<div>
					<strong>{product.name}</strong>
					{variant && (
						<span>
							{variant.color} · Size {variant.size} · SL {added.quantity}
						</span>
					)}
					{variant && <b>{money(priceOf(variant.id, variant.unitPrice))}</b>}
				</div>
			</div>
			{freeShipThreshold && complete && (
				<p className="added-toast-ship">
					{subtotal >= freeShipThreshold ? (
						"Đơn của bạn được miễn phí giao hàng"
					) : (
						<>
							Mua thêm <strong>{money(freeShipThreshold - subtotal)}</strong> để
							được miễn phí giao hàng
						</>
					)}
					<span aria-hidden="true">
						<span
							style={{
								width: `${Math.min(100, (subtotal / freeShipThreshold) * 100)}%`,
							}}
						/>
					</span>
				</p>
			)}
			<Link href="/gio-hang" className="button full" onClick={onClose}>
				Xem giỏ hàng ({count})
			</Link>
			<span
				className="added-toast-timer"
				aria-hidden="true"
				style={{ animationPlayState: paused ? "paused" : "running" }}
			/>
		</section>
	);
}
