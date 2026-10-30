"use client";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { rankForYou } from "../features/catalog/for-you";
import type { PublicProduct } from "../features/commerce/contracts";
import { usePromotions, variantSale } from "../features/promotions/client";
import { useWishlist } from "../features/wishlist/store";
import Image from "./Photo";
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
	/** Admin banners: "campaign" and "trending" get the SHEIN-style promo look (red sale / black trending). */
	kind?: "campaign" | "trending" | "new" | "category" | "image";
	/** Image banners (owner 29/10): the designer's finished picture, shown whole as the slide, the slide a link. */
	picture?: {
		desktop: string;
		desktopSmall: string;
		mobile: string;
		alt: string;
	};
	/** Banner colour from the admin (auto: red sale, black trending, light otherwise). */
	theme?: "red" | "black" | "light";
	/** Big figure ("−20%") and the line under it ("đến hết 01/11", "30 ngày qua"). */
	badge?: string;
	note?: string;
	/** Admin banners: the products shown on desktop with today's price (campaign price when one applies). */
	items?: {
		slug: string;
		name: string;
		image: { url: string; alt: string };
		price: number;
		compare?: number;
	}[];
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
		? (variantSale(promotions, variant)?.price ?? variant.unitPrice)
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
 * One compact banner carousel across the page (owner 28/10: SHEIN-style, low enough that the first screen also shows
 * the categories and products; no tiles repeating the category menu). It moves on by itself every 3.5 seconds (owner
 * 28/10: "banner phải chạy carousel… chạy nhanh hơn chút"), restarting the count after any change. It does not stop
 * for a resting mouse (the owner read that as "không tự chạy"); it holds only while pressed or touched, while a
 * keyboard user is inside it, while the tab is hidden, and never moves for shoppers who turned motion off. Phones show two priced picks inside the banner on photo slides.
 */
const AUTOPLAY_MS = 3500;
export function HomeHero({ slides }: { slides: HeroSlide[] }) {
	const track = useRef<HTMLDivElement>(null);
	const [active, setActive] = useState(0);
	const [held, setHeld] = useState(false);
	const activeRef = useRef(0);
	activeRef.current = active;
	useEffect(() => {
		if (
			slides.length < 2 ||
			held ||
			matchMedia("(prefers-reduced-motion: reduce)").matches
		)
			return;
		const timer = setInterval(() => {
			if (!document.hidden) go(activeRef.current + 1);
		}, AUTOPLAY_MS);
		return () => clearInterval(timer);
	}, [slides.length, held, active]);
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
		<section
			className="home-hero"
			aria-label="Nổi bật tại ELIMAZ"
			onPointerDown={() => setHeld(true)}
			onPointerUp={() => setHeld(false)}
			onPointerCancel={() => setHeld(false)}
			onFocus={(e) => {
				if (e.target.matches(":focus-visible")) setHeld(true);
			}}
			onBlur={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget as Node | null))
					setHeld(false);
			}}
		>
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
					{slides.map((slide, index) =>
						slide.picture ? (
							<article
								key={slide.href + index}
								className="home-hero-slide is-picture"
								aria-label={`${index + 1} trên ${slides.length}`}
								inert={index !== active}
							>
								{index === 0 && (
									<h1 className="sr-only">{slide.picture.alt}</h1>
								)}
								<Link href={slide.href} className="home-hero-picture">
									<picture>
										<source
											media="(min-width: 1000px)"
											srcSet={`${slide.picture.desktopSmall} 1200w, ${slide.picture.desktop} 2400w`}
											sizes="1184px"
										/>
										{/* The designer's picture is already sized and re-encoded at upload; next/image would crop or re-encode it again. */}
										<img
											src={slide.picture.mobile}
											alt={slide.picture.alt}
											loading={index === 0 ? "eager" : "lazy"}
											fetchPriority={index === 0 ? "high" : "auto"}
											decoding="async"
										/>
									</picture>
								</Link>
							</article>
						) : (
							<article
								key={slide.href + index}
								className={`home-hero-slide${slide.theme === "red" || slide.theme === "black" ? ` is-promo is-${slide.theme}` : ""}`}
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
											<span>{slide.title[0]}</span>{" "}
											<span>{slide.title[1]}</span>
										</h1>
									) : (
										<h2>
											<span>{slide.title[0]}</span>{" "}
											<span>{slide.title[1]}</span>
										</h2>
									)}
									{slide.badge && (
										<p className="home-hero-badge">{slide.badge}</p>
									)}
									{slide.note && <p className="home-hero-note">{slide.note}</p>}
									<Link href={slide.href} className="home-hero-cta">
										{slide.cta} <ArrowRight size={16} aria-hidden="true" />
									</Link>
								</div>
								{/* Desktop: the category's photos side by side, uncropped, beside the copy (a portrait photo
							    stretched across a low banner showed only a collar). Admin banners show each product with
							    its price instead. */}
								{slide.items?.length ? (
									<div className="home-hero-gallery">
										{slide.items.map((i, rank) => (
											<Link
												key={i.slug}
												href={"/san-pham/" + i.slug}
												className="home-hero-item"
												aria-label={`${i.name}, ${money(i.price)}${i.compare ? `, giá gốc ${money(i.compare)}` : ""}`}
											>
												<Image src={i.image.url} alt="" fill sizes="240px" />
												{slide.kind === "trending" && (
													<span className="home-hero-rank" aria-hidden="true">
														{rank + 1}
													</span>
												)}
												{slide.kind === "campaign" && slide.badge && (
													<span className="home-hero-off" aria-hidden="true">
														{slide.badge}
													</span>
												)}
												<span className="home-hero-price" aria-hidden="true">
													<strong
														className={i.compare ? "sale-price" : undefined}
													>
														{money(i.price)}
													</strong>
													{i.compare && <s>{money(i.compare)}</s>}
												</span>
											</Link>
										))}
									</div>
								) : (
									<div className="home-hero-gallery" aria-hidden="true">
										{[
											slide.image,
											...slide.picks.map(
												(p) => Object.values(p.galleryByColor)[0]?.[0],
											),
										]
											.filter((i): i is { url: string; alt: string } => !!i)
											.slice(0, 3)
											.map((i) => (
												<span key={i.url}>
													<Image src={i.url} alt="" fill sizes="240px" />
												</span>
											))}
									</div>
								)}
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
						),
					)}
				</div>
				{slides.length > 1 && (
					<div className="home-hero-dots">
						{slides.map((slide, i) => (
							<button
								key={slide.href + i}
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
		</section>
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
