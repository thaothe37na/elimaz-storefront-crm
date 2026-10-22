"use client";
import { Heart } from "lucide-react";
import { useState } from "react";
import { toggleWishlist, useWishlist } from "../features/wishlist/store";
export function WishlistButton({
	slug,
	variantId,
	name,
	className = "",
	withLabel = false,
}: {
	slug: string;
	variantId?: string;
	name: string;
	className?: string;
	withLabel?: boolean;
}) {
	const list = useWishlist();
	const [error, setError] = useState(false);
	const saved = list.some((x) => x.slug === slug);
	if (!variantId) return null;
	return (
		<button
			type="button"
			className={`wishlist-button ${className}`}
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
			<Heart aria-hidden="true" fill={saved ? "currentColor" : "none"} />
			{withLabel && <span>{saved ? "Đã yêu thích" : "Yêu thích"}</span>}
		</button>
	);
}
