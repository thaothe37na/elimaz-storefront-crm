"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { buyNowAll } from "../features/cart/store";

/** "Đặt lại": the order's pieces back in the cart, ticked, and on to the checkout (prices and stock as of now). */
export function Reorder({
	lines,
}: {
	lines: { variantId: string; quantity: number }[];
}) {
	const router = useRouter();
	const [state, setState] = useState<"" | "busy" | "failed">("");
	return (
		<button
			type="button"
			className="btn btn-dark"
			disabled={state === "busy"}
			onClick={async () => {
				setState("busy");
				try {
					await buyNowAll(
						lines.map(({ variantId, quantity }) => ({ variantId, quantity })),
					);
					router.push("/dat-hang");
				} catch {
					setState("failed");
				}
			}}
		>
			{state === "failed" ? "Chưa đặt lại được, thử lại" : "Đặt lại"}
		</button>
	);
}
