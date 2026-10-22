"use client";
import { useEffect, useState } from "react";
import { commerceRequest } from "../commerce/client";
import { cartProductsSchema, type PublicProduct } from "../commerce/contracts";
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
				if (!controller.signal.aborted)
					setResult({ signature, items: [], status: "error" });
			});
		return () => controller.abort();
	}, [signature, revision]);
	const current = result.signature === signature;
	return {
		items: current ? result.items : [],
		status:
			variantIds.length === 0
				? ("ready" as const)
				: current
					? result.status
					: ("loading" as const),
		retry: () => {
			setResult((old) => ({ ...old, status: "loading" }));
			setRevision((x) => x + 1);
		},
	};
}
