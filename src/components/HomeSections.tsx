"use client";
import { useEffect, useRef, useState } from "react";
import { rankForYou } from "../features/catalog/for-you";
import type { PublicProduct } from "../features/commerce/contracts";
import { usePromotions, variantSale } from "../features/promotions/client";
import { useWishlist } from "../features/wishlist/store";
import { Icon } from "./lab/Icon";
import { Price } from "./lab/Price";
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
		model?: { url: string; alt: string };
		price: number;
		compare?: number;
	}[];
};

/**
 * One compact banner carousel across the page (owner 28/10: SHEIN-style, low enough that the first screen also shows
 * the categories and products; no tiles repeating the category menu). It moves on by itself every 3.5 seconds (owner
 * 28/10: "banner phải chạy carousel… chạy nhanh hơn chút"), restarting the count after any change. It does not stop
 * for a resting mouse (the owner read that as "không tự chạy"); it holds only while pressed or touched, while a
 * keyboard user is inside it, while the tab is hidden, and never moves for shoppers who turned motion off.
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
	// Lab "Thanh lịch tối giản" banner (hero2): the slide's photos (laptop: three side by side) under the copy; admin
	// banners show their products with ranks (trending) or the campaign badge, and today's price.
	return (
		<section
			className={
				"hero2 home-hero" +
				(slides.some((x) => x.picture) ? " has-picture" : "")
			}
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
			<div className="hero2-banner" aria-roledescription="carousel">
				<div
					className="hero2-track home-hero-track"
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
								className="hero2-slide is-picture home-hero-slide"
								aria-label={`${index + 1} trên ${slides.length}`}
								inert={index !== active}
							>
								{index === 0 && (
									<h1 className="sr-only">{slide.picture.alt}</h1>
								)}
								<Link
									href={slide.href}
									className="hero2-picture home-hero-picture"
								>
									<picture>
										<source
											media="(min-width: 760px)"
											srcSet={`${slide.picture.desktopSmall} 1200w, ${slide.picture.desktop} 2400w`}
											sizes="100vw"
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
								className={`hero2-slide is-${slide.theme ?? "light"} home-hero-slide`}
								aria-label={`${index + 1} trên ${slides.length}`}
								inert={index !== active}
							>
								<div className="hero2-photos">
									{slide.items?.length
										? slide.items.map((i, rank) => (
												<Link
													key={i.slug}
													href={"/san-pham/" + i.slug}
													className="hero2-photo hero2-item home-hero-item"
													tabIndex={rank ? -1 : undefined}
													aria-label={`${slide.kind === "trending" ? `Top ${rank + 1}: ` : ""}${i.name}, ${money(i.price)}${i.compare ? ` ${money(i.compare)} (giá gốc)` : ""}`}
												>
													<Image
														src={(i.model ?? i.image).url}
														alt=""
														fill
														priority={index === 0 && rank === 0}
														sizes="(min-width:760px) 30vw, 100vw"
													/>
													{slide.kind === "trending" && (
														<span className="hero2-rank" aria-hidden="true">
															{rank + 1}
														</span>
													)}
													{slide.kind === "campaign" && slide.badge && (
														<span className="hero2-off" aria-hidden="true">
															{slide.badge}
														</span>
													)}
													{/* Owner 05/11: a quiet frosted label — short name and price — not a sale sticker. */}
													<span className="hero2-price" aria-hidden="true">
														<span className="hp-n">{i.name}</span>
														{/* Owner 05/11 "cho user thấy value": the saving, as a small red tag next to the price. */}
														{i.compare && i.compare > i.price && (
															<span className="hp-off">
																−{Math.round((1 - i.price / i.compare) * 100)}%
															</span>
														)}
														<Price
															price={i.compare ?? i.price}
															sale={i.compare ? i.price : undefined}
														/>
													</span>
												</Link>
											))
										: [
												slide.image,
												...slide.picks.map(
													(p) => Object.values(p.galleryByColor)[0]?.[0],
												),
											]
												.filter((i): i is { url: string; alt: string } => !!i)
												.slice(0, 3)
												.map((i, n) => (
													<span key={i.url} className="hero2-photo">
														<Image
															src={i.url}
															alt={n ? "" : i.alt}
															fill
															priority={index === 0 && n === 0}
															sizes="(min-width:760px) 34vw, 100vw"
														/>
													</span>
												))}
								</div>
								<div className="hero2-copy">
									<p className="hero2-kicker">{slide.kicker}</p>
									{index === 0 ? (
										<h1 className="h-disp">
											<span>{slide.title[0]}</span>
											{slide.title[1] && (
												<>
													{" "}
													<em>{slide.title[1]}</em>
												</>
											)}
										</h1>
									) : (
										<h2 className="h-disp">
											<span>{slide.title[0]}</span>
											{slide.title[1] && (
												<>
													{" "}
													<em>{slide.title[1]}</em>
												</>
											)}
										</h2>
									)}
									{/* Owner 05/11: the figure with its end date beside it ("−30%  đến 23:59 20/11"). */}
									{(slide.badge || slide.note) && (
										<div className="hero2-fig">
											{slide.badge && (
												<p className="hero2-badge">{slide.badge}</p>
											)}
											{slide.note && <p className="hero2-note">{slide.note}</p>}
										</div>
									)}
									<Link href={slide.href} className="hero2-cta">
										{slide.cta} <Icon name="arrow" />
									</Link>
								</div>
							</article>
						),
					)}
				</div>
				{slides.length > 1 && (
					<div className="hero2-dots home-hero-dots">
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
	const list = rankForYou(items, seen).slice(0, 12);
	// Owner 06/11 (mockup "sửa lỗi rà soát"): with nothing viewed or saved the ranking is the plain newest order — the
	// same products as "Thiết kế mới" above — so the block shows only once it differs for this shopper.
	if (!list.length || list.every((p, i) => p === items[i])) return null;
	return (
		<section
			className="sec wrapx home-for-you"
			aria-labelledby="home-for-you-heading"
		>
			<div className="sec-h">
				<div>
					<span className="eyebrow">Gợi ý cho bạn</span>
					<h2 className="h-disp" id="home-for-you-heading">
						Có thể bạn thích
					</h2>
				</div>
			</div>
			<div className="grid product-grid rows-2">
				{list.map((p) => (
					<ProductCard key={p.id} product={p} />
				))}
			</div>
			<div className="center">
				<Link href="/san-pham" className="btn btn-line">
					Xem thêm sản phẩm
				</Link>
			</div>
		</section>
	);
}
