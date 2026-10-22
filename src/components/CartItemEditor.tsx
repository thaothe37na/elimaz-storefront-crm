"use client";
import { sortSizes } from "../features/catalog/sizes";
import { colorLabel, swatchStyle } from "../features/catalog/swatch";
import Image from "next/image";
import { useState } from "react";
import type { CartLine } from "../features/cart/model";
import type { PublicProduct } from "../features/commerce/contracts";
import {
	chooseColor,
	resolveVariant,
} from "../features/catalog/variant-selection";
import { money } from "./ProductCard";
export function CartItemEditor({
	product,
	line,
	lines,
	disabled,
	busy,
	error,
	onSave,
	onCancel,
}: {
	product: PublicProduct;
	line: CartLine;
	lines: CartLine[];
	disabled: boolean;
	busy: boolean;
	error: string;
	onSave: (variantId: string, available: number) => void;
	onCancel: () => void;
}) {
	const original = product.variants.find((v) => v.id === line.variantId);
	const [color, setColor] = useState(original?.color ?? ""),
		[size, setSize] = useState(original?.size ?? "");
	const variant = resolveVariant(product.variants, color, size),
		photo = product.galleryByColor[color]?.[0];
	const existing =
		variant && variant.id !== line.variantId
			? (lines.find((l) => l.variantId === variant.id)?.quantity ?? 0)
			: 0;
	const combined = line.quantity + existing,
		available = variant?.available ?? 0;
	return (
		<div className="cart-editor" aria-busy={busy}>
			<div className="cart-editor-product">
				{photo && (
					<Image src={photo.url} alt={photo.alt} width={96} height={128} />
				)}
				<div>
					<h3>{product.name}</h3>
					{original && (
						<p>
							{original.color} / {original.size}
						</p>
					)}
					{variant && <strong>{money(variant.unitPrice)}</strong>}
					<p>Số lượng: {line.quantity}</p>
				</div>
			</div>
			<div className="variant-section">
				<p>Màu sắc</p>
				<div className="color-choices">
					{Object.keys(product.galleryByColor).map((c) => (
						<button
							type="button"
							key={c}
							aria-label={"Chọn màu " + colorLabel(c)}
							aria-pressed={color === c}
							onClick={() => {
								const next = chooseColor(product.variants, c, size);
								setColor(next.color);
								setSize(next.size);
							}}
						>
							<span className="swatch-color" style={swatchStyle(c)} />
							{colorLabel(c)}
						</button>
					))}
				</div>
			</div>
			<div className="variant-section">
				<p>Kích cỡ</p>
				<div className="size-choices">
					{sortSizes(product.variants.map((v) => v.size)).map((s) => {
						const sku = resolveVariant(product.variants, color, s);
						return (
							<button
								key={s}
								type="button"
								aria-label={"Chọn size " + s}
								aria-pressed={size === s}
								disabled={!sku}
								className={sku?.available === 0 ? "sold-out" : ""}
								onClick={() => setSize(s)}
							>
								{s}
							</button>
						);
					})}
				</div>
			</div>
			{existing > 0 && (
				<p className="cart-merge-note">
					Lựa chọn này đã có trong giỏ; cập nhật sẽ gộp thành {combined} sản
					phẩm.
				</p>
			)}
			{variant && combined > available && (
				<p className="field-error">
					Lựa chọn này chỉ còn {available} sản phẩm. Chọn màu hoặc kích cỡ khác.
				</p>
			)}
			{variant && combined > 20 && (
				<p className="field-error">
					Mỗi lựa chọn tối đa 20 sản phẩm trong giỏ.
				</p>
			)}
			{disabled && (
				<p className="field-error">
					Giỏ đang được kiểm tra hoặc sản phẩm đã thay đổi.
				</p>
			)}
			{error && (
				<p role="alert" className="field-error">
					{error}
				</p>
			)}
			<button
				className="button"
				type="button"
				disabled={
					busy || disabled || !variant || combined > available || combined > 20
				}
				onClick={() => variant && onSave(variant.id, variant.available)}
			>
				{busy ? "Đang cập nhật…" : "Cập nhật giỏ hàng"}
			</button>
		</div>
	);
}
