"use client";
import { useState } from "react";
import type { CartLine } from "../features/cart/model";
import { sortSizes } from "../features/catalog/sizes";
import { colorLabel, swatchStyle } from "../features/catalog/swatch";
import {
	chooseColor,
	resolveVariant,
} from "../features/catalog/variant-selection";
import type { PublicProduct } from "../features/commerce/contracts";
import Image from "./Photo";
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
	const variant = resolveVariant(product.variants, color, size);
	const existing =
		variant && variant.id !== line.variantId
			? (lines.find((l) => l.variantId === variant.id)?.quantity ?? 0)
			: 0;
	const combined = line.quantity + existing,
		available = variant?.available ?? 0;
	// Colours, sizes, notes, then "Cập nhật giỏ hàng" pinned at the bottom of the box.
	const colors = Object.keys(product.galleryByColor);
	const photos =
		colors.length > 1 &&
		colors.every((c) => product.galleryByColor[c]?.[0]) &&
		new Set(colors.map((c) => product.galleryByColor[c]?.[0]?.url)).size ===
			colors.length;
	return (
		<div className="cart-editor" aria-busy={busy}>
			{/* Owner 04/11: a small box right by the button, only the choices — the cart line already shows the photo,
			    name and price. The name stays for screen readers. */}
			<p className="sr-only">
				{product.name}
				{original
					? ` · đang chọn ${colorLabel(original.color)}, size ${original.size}`
					: ""}
			</p>
			<div className="opt-h">
				<span>
					Màu sắc: <b>{colorLabel(color)}</b>
				</span>
			</div>
			<div className={photos ? "colors" : "chips wrap"}>
				{colors.map((c) => (
					<button
						type="button"
						key={c}
						className={photos ? undefined : "chip"}
						aria-label={"Chọn màu " + colorLabel(c)}
						aria-pressed={color === c}
						onClick={() => {
							const next = chooseColor(product.variants, c, size);
							setColor(next.color);
							setSize(next.size);
						}}
					>
						{photos ? (
							<Image
								src={product.galleryByColor[c][0].url}
								alt=""
								fill
								sizes="56px"
							/>
						) : (
							<>
								<i className="swatch-dot" style={swatchStyle(c)} />
								{colorLabel(c)}
							</>
						)}
					</button>
				))}
			</div>
			<div className="opt-h">
				<span>
					Kích cỡ: <b>{size || "Chọn kích cỡ"}</b>
				</span>
			</div>
			<div className="sizes">
				{sortSizes(product.variants.map((v) => v.size)).map((s) => {
					const sku = resolveVariant(product.variants, color, s);
					return (
						<button
							key={s}
							type="button"
							aria-label={"Chọn size " + s}
							aria-pressed={size === s}
							disabled={!sku}
							className={sku?.available === 0 ? "so" : ""}
							onClick={() => setSize(s)}
						>
							{s}
						</button>
					);
				})}
			</div>
			{existing > 0 && (
				<p className="msg cart-merge-note">
					Lựa chọn này đã có trong giỏ; cập nhật sẽ gộp thành {combined} sản
					phẩm.
				</p>
			)}
			{variant && combined > available && (
				<p className="msg warn field-error">
					{/* 07/11 audit G3-06: "chỉ còn 0 sản phẩm" for a sold-out pick. */}
					{available > 0
						? `Lựa chọn này chỉ còn ${available} sản phẩm. Chọn màu hoặc kích cỡ khác.`
						: "Màu và size này đã hết. Chọn size hoặc màu khác."}
				</p>
			)}
			{variant && combined > 20 && (
				<p className="msg warn field-error">
					Mỗi lựa chọn tối đa 20 sản phẩm trong giỏ.
				</p>
			)}
			{disabled && (
				<p className="msg warn field-error">
					Giỏ đang được kiểm tra hoặc sản phẩm đã thay đổi.
				</p>
			)}
			{error && (
				<p role="alert" className="ferr field-error">
					{error}
				</p>
			)}
			<div className="sh-acts">
				<button
					className="btn btn-dark wide"
					type="button"
					disabled={
						busy ||
						disabled ||
						!variant ||
						combined > available ||
						combined > 20
					}
					onClick={() => variant && onSave(variant.id, variant.available)}
				>
					{busy ? "Đang cập nhật…" : "Cập nhật giỏ hàng"}
				</button>
			</div>
		</div>
	);
}
