"use client";
import { useState } from "react";
import { toggleWishlist, useWishlist } from "../features/wishlist/store";
import { Icon } from "./lab/Icon";
export function WishlistButton({
	slug,
	variantId,
	name,
	className = "",
	withLabel = false,
	bare = false,
}: {
	slug: string;
	variantId?: string;
	name: string;
	className?: string;
	withLabel?: boolean;
	/** The icon alone (lab product page heart button). */
	bare?: boolean;
}) {
	const list = useWishlist();
	const [error, setError] = useState(false);
	const saved = list.some((x) => x.slug === slug);
	if (!variantId) return null;
	return (
		<button
			type="button"
			className={`wishlist-button ${className}${saved ? " on" : ""}`}
			aria-pressed={saved}
			aria-label={(saved ? "Bỏ yêu thích " : "Yêu thích ") + name}
			title={error ? "Chưa lưu được, thử lại" : undefined}
			onClick={async () => {
				setError(false);
				try {
					await toggleWishlist({ slug, variantId });
				} catch {
					setError(true);
				}
			}}
		>
			{/* Lab hearts: the card's sits in a white circle (span), the product page's is a plain outlined button. */}
			{bare ? (
				<Icon name="heart" />
			) : withLabel ? (
				<>
					<Icon name="heart" />
					<span>{saved ? "Đã yêu thích" : "Yêu thích"}</span>
				</>
			) : (
				<span>
					<Icon name="heart" />
				</span>
			)}
		</button>
	);
}
