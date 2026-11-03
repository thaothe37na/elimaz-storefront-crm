"use client";
import { useEffect, useState } from "react";
import { useProducts } from "../features/catalog/use-products";
import { usePromotions, variantSale } from "../features/promotions/client";
import Image from "./Photo";
import { Price } from "./lab/Price";
import { Shelf } from "./lab/Shelf";
import Link from "./SmartLink";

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
			className="sec wrapx related-products"
			aria-labelledby="recent-heading"
		>
			<div className="sec-h">
				<div>
					<span className="eyebrow">Bạn vừa xem</span>
					<h2 className="h-disp" id="recent-heading">
						Sản phẩm đã xem
					</h2>
				</div>
			</div>
			<Shelf items={products} href="/san-pham" label="Xem thêm sản phẩm" />
		</section>
	);
}

/**
 * "Xem tiếp" on the home (owner 29/10, mockup A): the last pieces this browser looked at, as small chips with today's
 * price, so a returning shopper picks up where they left off. Nothing shows on a first visit.
 */
export function HomeResume() {
	const [entries, setEntries] = useState<Entry[]>([]);
	useEffect(() => setEntries(read().slice(0, 6)), []);
	const { items, status } = useProducts(entries.map((x) => x.variantId));
	const promotions = usePromotions();
	const products = entries
		.map((x) => items.find((p) => p.slug === x.slug))
		.filter((p): p is NonNullable<typeof p> => Boolean(p));
	if (!entries.length || status !== "ready" || !products.length) return null;
	// Lab "Xem tiếp": small chips with photo, name and today's price.
	return (
		<nav className="resume wrapx home-resume" aria-label="Xem tiếp">
			<span className="eyebrow">Xem tiếp</span>
			<div className="chips">
				{products.map((p) => {
					const entry = entries.find((x) => x.slug === p.slug);
					const v =
						p.variants.find((x) => x.id === entry?.variantId) ?? p.variants[0];
					const img =
						(v && p.galleryByColor[v.color]?.[0]) ??
						Object.values(p.galleryByColor)[0]?.[0];
					const sale = v ? variantSale(promotions, v) : undefined;
					return (
						<Link
							key={p.id}
							className="rchip"
							href={`/san-pham/${p.slug}${v ? `?mau=${encodeURIComponent(v.color)}` : ""}`}
						>
							<span className="th">
								{img && <Image src={img.url} alt="" fill sizes="40px" />}
							</span>
							<span>
								<b>{p.name}</b>
								{v && <Price price={v.unitPrice} sale={sale?.price} />}
							</span>
						</Link>
					);
				})}
			</div>
		</nav>
	);
}
