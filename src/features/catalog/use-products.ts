"use client";
import { useEffect, useState } from "react";
import { commerceRequest } from "../commerce/client";
import { cartProductsSchema, type PublicProduct } from "../commerce/contracts";

const covers = (items: PublicProduct[], ids: string[]) =>
	ids.every((id) => items.some((p) => p.variants.some((v) => v.id === id)));

/**
 * Products for a set of variant ids (cart, checkout, add-to-cart toast). When the set changes to ids that are already
 * known (an item removed, a colour/size changed within the same model) the last good data stays on screen while the
 * fresh copy loads in the background: the cart never collapses into "Đang kiểm tra giỏ hàng…" on every edit.
 */
export function useProducts(variantIds: string[]) {
	const signature = JSON.stringify([...new Set(variantIds)].sort());
	const [result, setResult] = useState<{
			signature: string;
			items: PublicProduct[];
			status: "loading" | "ready" | "error";
		}>({ signature: "", items: [], status: "loading" }),
		[revision, setRevision] = useState(0);
	useEffect(() => {
		const ids = JSON.parse(signature) as string[];
		if (!ids.length) return;
		const controller = new AbortController();
		commerceRequest(
			"cart-products?" + new URLSearchParams({ variantIds: signature }),
			cartProductsSchema,
			{ method: "GET", signal: controller.signal },
		)
			.then((data) => {
				if (!controller.signal.aborted)
					setResult({ signature, items: data.items, status: "ready" });
			})
			.catch(() => {
				if (controller.signal.aborted) return;
				// A failed background refresh keeps what is already shown.
				setResult((old) =>
					old.status === "ready" && covers(old.items, ids)
						? { ...old, signature }
						: { signature, items: [], status: "error" },
				);
			});
		return () => controller.abort();
	}, [signature, revision]);
	const ids = JSON.parse(signature) as string[];
	const current = result.signature === signature;
	const known =
		!current && result.status === "ready" && covers(result.items, ids);
	return {
		items: current
			? result.items
			: known
				? result.items.filter((p) => p.variants.some((v) => ids.includes(v.id)))
				: [],
		status:
			variantIds.length === 0
				? ("ready" as const)
				: current
					? result.status
					: known
						? ("ready" as const)
						: ("loading" as const),
		retry: () => {
			setResult((old) => ({ ...old, status: "loading" }));
			setRevision((x) => x + 1);
		},
	};
}
