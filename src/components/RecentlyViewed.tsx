"use client";
import { useEffect, useState } from "react";
import { useProducts } from "../features/catalog/use-products";
import { ProductCard } from "./ProductCard";

const KEY = "elimaz-recent-v1";
type Entry = { slug: string; variantId: string };
function read(): Entry[] {
	try {
		const value = JSON.parse(localStorage.getItem(KEY) ?? "[]");
		return Array.isArray(value)
			? value.filter(
					(x): x is Entry =>
						typeof x?.slug === "string" && typeof x?.variantId === "string",
				)
			: [];
	} catch {
		return [];
	}
}
/** "Sản phẩm đã xem": only product slugs and a variant id stay in this browser (no personal data). */
export function RecentlyViewed({ current }: { current: Entry }) {
	const [entries, setEntries] = useState<Entry[]>([]);
	const { slug, variantId } = current;
	useEffect(() => {
		const current = { slug, variantId };
		const previous = read().filter((x) => x.slug !== current.slug);
		setEntries(previous.slice(0, 4));
		try {
			localStorage.setItem(
				KEY,
				JSON.stringify([current, ...previous].slice(0, 8)),
			);
		} catch {
			/* Storage blocked: the list is a convenience only. */
		}
	}, [slug, variantId]);
	const { items, status } = useProducts(entries.map((x) => x.variantId));
	const products = entries
		.map((x) => items.find((p) => p.slug === x.slug))
		.filter((p): p is NonNullable<typeof p> => Boolean(p));
	if (!entries.length || status !== "ready" || !products.length) return null;
	return (
		<section
			className="shell-container related-products"
			aria-labelledby="recent-heading"
		>
			<div className="section-head">
				<h2 id="recent-heading">Sản phẩm đã xem</h2>
			</div>
			<div className="product-grid">
				{products.map((p) => (
					<ProductCard key={p.id} product={p} />
				))}
			</div>
		</section>
	);
}
