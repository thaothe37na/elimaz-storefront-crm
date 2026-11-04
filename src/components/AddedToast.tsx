"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCart } from "../features/cart/store";
import { colorLabel } from "../features/catalog/swatch";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { usePromotions, variantSale } from "../features/promotions/client";
import { Icon } from "./lab/Icon";
import { Price } from "./lab/Price";
import Image from "./Photo";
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
		variantSale(
			promotions,
			[...items, product].flatMap((p) => p.variants).find((v) => v.id === id),
		)?.price ?? list;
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
	// Lab "Thanh lịch tối giản" toast (ftoast): under the header, no overlay.
	// Rendered on <body> (owner 05/11): inside a moving or clipped card (Flash sale) a fixed box was cut off.
	return createPortal(
		<section
			className="ftoast added-toast"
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
			<div className="tt-h">
				<b>
					<Icon name="check" /> Đã thêm vào giỏ hàng
				</b>
				<button
					type="button"
					className="tap"
					aria-label="Đóng thông báo"
					onClick={onClose}
				>
					<Icon name="x" />
				</button>
			</div>
			<div className="tt-i">
				<span className="th">
					{photo && <Image src={photo.url} alt="" fill sizes="56px" />}
				</span>
				<span>
					<b>{product.name}</b>
					{variant && (
						<small>
							{colorLabel(variant.color)} · Size {variant.size} · SL{" "}
							{added.quantity}
						</small>
					)}
					{variant && (
						<Price
							price={variant.unitPrice}
							sale={priceOf(variant.id, variant.unitPrice)}
						/>
					)}
				</span>
			</div>
			{/* Owner 04/11: one quiet line, no bar and no lone tick. */}
			{freeShipThreshold && complete && (
				<p
					className={
						"tt-s added-toast-ship" +
						(subtotal >= freeShipThreshold ? " ok" : "")
					}
				>
					<Icon name="truck" />
					{subtotal >= freeShipThreshold ? (
						<span>
							Đơn đã được <b>miễn phí giao hàng</b>
						</span>
					) : (
						<span>
							Mua thêm <b>{money(freeShipThreshold - subtotal)}</b> để được miễn
							phí giao hàng
						</span>
					)}
				</p>
			)}
			<div className="tt-a">
				<Link href="/gio-hang" className="btn btn-line" onClick={onClose}>
					Xem giỏ hàng ({count})
				</Link>
				<Link href="/dat-hang" className="btn btn-buy" onClick={onClose}>
					Đặt hàng
				</Link>
			</div>
			<i
				className="tt-timer added-toast-timer"
				aria-hidden="true"
				style={{ animationPlayState: paused ? "paused" : "running" }}
			/>
		</section>,
		document.body,
	);
}
