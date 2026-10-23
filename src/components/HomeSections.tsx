"use client";
import { ArrowRight, Repeat, Truck } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useCart } from "../features/cart/store";
import { rankForYou } from "../features/catalog/for-you";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { salePrice, usePromotions } from "../features/promotions/client";
import { useWishlist } from "../features/wishlist/store";
import { money, ProductCard } from "./ProductCard";
import Link from "./SmartLink";

export type HeroSlide = {
	image: { url: string; alt: string };
	kicker: string;
	title: string[];
	href: string;
	cta: string;
	/** Two products of the slide's category, shown with their price inside the banner on phones. */
	picks: PublicProduct[];
};

/** Thumbnail, name and current price (flash price when one runs; checkout re-prices on the server). */
export function MiniProduct({
	product,
	className = "mini-product",
	sizes = "(min-width:1000px) 12vw, 30vw",
}: {
	product: PublicProduct;
	className?: string;
	sizes?: string;
}) {
	const promotions = usePromotions();
	const color = Object.keys(product.galleryByColor)[0] ?? "";
	const image = product.galleryByColor[color]?.[0];
	const variant =
		product.variants.find((v) => v.color === color) ?? product.variants[0];
	const price = variant
		? (salePrice(promotions, variant.id)?.price ?? variant.unitPrice)
		: undefined;
	return (
		<Link
			className={className}
			href={
				"/san-pham/" +
				product.slug +
				(color ? "?mau=" + encodeURIComponent(color) : "")
			}
		>
			<span className="mini-product-image">
				{image && <Image src={image.url} alt="" fill sizes={sizes} />}
			</span>
			<span className="mini-product-name">{product.name}</span>
			{price !== undefined && <strong>{money(price)}</strong>}
		</Link>
	);
}

/**
 * Approved homepage banner (2026-10-23 prototype): a short swipeable banner so categories and products reach the
 * first phone screen. Phones show two priced picks inside the banner; desktop shows "Mẫu mới ra mắt" beside it.
 */
export function HomeHero({
	slides,
	newest,
}: {
	slides: HeroSlide[];
	newest: PublicProduct[];
}) {
	const track = useRef<HTMLDivElement>(null);
	const [active, setActive] = useState(0);
	function go(index: number) {
		const node = track.current;
		if (!node) return;
		node.scrollTo({
			left: ((index + slides.length) % slides.length) * node.clientWidth,
			behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
				? "instant"
				: "smooth",
		});
	}
	return (
		<section className="home-hero" aria-label="Nổi bật tại ELIMAZ">
			<div className="home-hero-banner" aria-roledescription="carousel">
				<div
					className="home-hero-track"
					ref={track}
					onScroll={(e) => {
						const node = e.currentTarget;
						setActive(
							Math.max(
								0,
								Math.min(
									slides.length - 1,
									Math.round(node.scrollLeft / node.clientWidth),
								),
							),
						);
					}}
				>
					{slides.map((slide, index) => (
						<article
							key={slide.href}
							className="home-hero-slide"
							aria-label={`${index + 1} trên ${slides.length}`}
							inert={index !== active}
						>
							<Image
								src={slide.image.url}
								alt={slide.image.alt}
								fill
								priority={index === 0}
								sizes="(min-width:1000px) 60vw, 100vw"
							/>
							<div className="home-hero-copy">
								<p className="kicker">{slide.kicker}</p>
								{index === 0 ? (
									<h1>
										<span>{slide.title[0]}</span> <span>{slide.title[1]}</span>
									</h1>
								) : (
									<h2>
										<span>{slide.title[0]}</span> <span>{slide.title[1]}</span>
									</h2>
								)}
								<Link href={slide.href} className="home-hero-cta">
									{slide.cta} <ArrowRight size={16} aria-hidden="true" />
								</Link>
							</div>
							{slide.picks.length > 0 && (
								<div className="home-hero-picks">
									{slide.picks.map((p) => (
										<MiniProduct
											key={p.id}
											product={p}
											className="mini-product hero-pick"
											sizes="80px"
										/>
									))}
								</div>
							)}
						</article>
					))}
				</div>
				{slides.length > 1 && (
					<div className="home-hero-dots">
						{slides.map((slide, i) => (
							<button
								key={slide.href}
								type="button"
								aria-label={`Xem banner ${i + 1}`}
								aria-current={i === active ? "true" : undefined}
								onClick={() => go(i)}
							>
								<span />
							</button>
						))}
					</div>
				)}
			</div>
			{newest.length > 0 && (
				<div className="home-hero-shelf">
					<p>
						<span>Mẫu mới ra mắt</span>
						<Link href="/san-pham" className="text-link">
							Xem tất cả <ArrowRight size={14} aria-hidden="true" />
						</Link>
					</p>
					<div>
						{newest.map((p) => (
							<MiniProduct key={p.id} product={p} />
						))}
					</div>
				</div>
			)}
		</section>
	);
}

/** Free shipping counted from this shopper's cart, like the cart page; "Đổi size 7 ngày" beside it. */
export function HomeShipping({ threshold }: { threshold?: number }) {
	const cart = useCart();
	const { items, status } = useProducts(cart.map((l) => l.variantId));
	const promotions = usePromotions();
	const [hydrated, setHydrated] = useState(false);
	useEffect(() => setHydrated(true), []);
	let total = 0,
		missing = false;
	for (const line of cart) {
		const variant = items
			.flatMap((p) => p.variants)
			.find((v) => v.id === line.variantId);
		if (!variant) missing = true;
		else
			total +=
				(salePrice(promotions, variant.id)?.price ?? variant.unitPrice) *
				line.quantity;
	}
	const counted = hydrated && cart.length > 0 && status === "ready" && !missing;
	return (
		<div className="home-shipping">
			{threshold ? (
				<div className="home-shipping-text">
					<Truck aria-hidden="true" />
					<div>
						<p>
							{!counted ? (
								<>
									<strong>Miễn phí giao hàng</strong> cho đơn từ{" "}
									{money(threshold)}
								</>
							) : total >= threshold ? (
								<>
									Đơn của bạn được <strong>miễn phí giao hàng</strong>
								</>
							) : (
								<>
									Mua thêm <strong>{money(threshold - total)}</strong> để được{" "}
									<strong>miễn phí giao hàng</strong>
								</>
							)}
						</p>
						{counted && (
							<span
								className="home-shipping-bar"
								role="progressbar"
								aria-label="Tiến độ miễn phí giao hàng"
								aria-valuemin={0}
								aria-valuemax={threshold}
								aria-valuenow={Math.min(total, threshold)}
							>
								<span
									style={{
										width: `${Math.min(100, (total / threshold) * 100)}%`,
									}}
								/>
							</span>
						)}
					</div>
				</div>
			) : (
				<span />
			)}
			<Link href="/thong-tin/doi-san-pham" className="home-shipping-swap">
				<Repeat aria-hidden="true" />
				Đổi size 7 ngày
			</Link>
		</div>
	);
}

const RECENT_KEY = "elimaz-recent-v1";
function recentSlugs(): string[] {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
		return Array.isArray(value)
			? value.flatMap((x) => (typeof x?.slug === "string" ? [x.slug] : []))
			: [];
	} catch {
		return [];
	}
}

export function HomeForYou({ items }: { items: PublicProduct[] }) {
	const wishlist = useWishlist();
	const [recent, setRecent] = useState<string[]>([]);
	useEffect(() => setRecent(recentSlugs()), []);
	const seen = [...recent, ...wishlist.map((w) => w.slug)];
	const list = rankForYou(items, seen).slice(0, 8);
	if (!list.length) return null;
	return (
		<section className="home-for-you" aria-labelledby="home-for-you-heading">
			<div className="section-head">
				<h2 id="home-for-you-heading">Có thể bạn thích</h2>
			</div>
			<div className="product-grid">
				{list.map((p) => (
					<ProductCard key={p.id} product={p} />
				))}
			</div>
			<Link href="/san-pham" className="button secondary home-for-you-more">
				Xem thêm sản phẩm
			</Link>
		</section>
	);
}
