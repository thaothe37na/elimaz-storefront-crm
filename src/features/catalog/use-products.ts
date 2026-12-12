"use client";
import { useEffect, useState } from "react";
import { commerceRequest } from "../commerce/client";
import { cartProductsSchema, type PublicProduct } from "../commerce/contracts";

/** Parts of the id list within the cart-products limits: at most 30 ids and 4,000 characters of JSON. */
export function idChunks(ids: string[], limit = 3800, most = 30) {
	const parts: string[][] = [];
	let part: string[] = [];
	for (const id of ids) {
		if (
			part.length &&
			(part.length >= most || JSON.stringify([...part, id]).length > limit)
		) {
			parts.push(part);
			part = [];
		}
		part.push(id);
	}
	if (part.length) parts.push(part);
	return parts;
}
const covers = (items: PublicProduct[], ids: string[]) =>
	ids.every((id) => items.some((p) => p.variants.some((v) => v.id === id)));

/** The products holding these variant ids, fetched in parts within the cart-products limits, each product once. */
export async function productsForVariants(
	ids: string[],
	signal?: AbortSignal,
): Promise<PublicProduct[]> {
	const parts = await Promise.all(
		idChunks(ids).map((part) =>
			commerceRequest(
				"cart-products?" +
					new URLSearchParams({ variantIds: JSON.stringify(part) }),
				cartProductsSchema,
				{ method: "GET", signal },
			),
		),
	);
	const byId = new Map<string, PublicProduct>();
	for (const part of parts)
		for (const p of part.items) if (!byId.has(p.id)) byId.set(p.id, p);
	return [...byId.values()];
}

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
		// 07/11 sweep: a programme's variant list (hundreds of ids) made one 16 KB URL that the server refused (431), so
		// /uu-dai showed no products. The ids go in parts within the API's limits (30 ids, 4,000 characters) and merge.
		productsForVariants(ids, controller.signal)
			.then((items) => {
				if (controller.signal.aborted) return;
				setResult({ signature, items, status: "ready" });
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
