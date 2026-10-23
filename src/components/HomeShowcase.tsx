"use client";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import type { Category, PublicProduct } from "../features/commerce/contracts";
import { ProductCard } from "./ProductCard";
import Link from "./SmartLink";
export type HomeSlide = {
	image: { url: string; alt: string };
	eyebrow: string;
	title: string[];
	copy: string;
	href: string;
	cta: string;
	tone: string;
};
export function HomeHero({ slides }: { slides: HomeSlide[] }) {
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
		<section
			className="home-campaign"
			aria-label="À découvrir · ELIMAZ"
			aria-roledescription="carousel"
		>
			<div
				className="home-campaign-track"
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
						className={`home-campaign-slide ${slide.tone}`}
						aria-label={`${index + 1} trên ${slides.length}`}
						inert={index !== active}
					>
						<div className="home-campaign-image">
							<Image
								src={slide.image.url}
								alt={slide.image.alt}
								fill
								priority={index === 0}
								sizes="(min-width:1000px) 52vw, (min-width:640px) 57vw, 100vw"
							/>
						</div>
						<span className="home-campaign-letter" aria-hidden="true">
							E
						</span>
						<div className="home-campaign-copy">
							<p className="kicker">{slide.eyebrow}</p>
							{/* One block per line so each line wraps (balanced) on its own when the column is narrow. */}
							{index === 0 ? (
								<h1>
									<span>{slide.title[0]}</span> <span>{slide.title[1]}</span>
								</h1>
							) : (
								<h2>
									<span>{slide.title[0]}</span> <span>{slide.title[1]}</span>
								</h2>
							)}
							<p>{slide.copy}</p>
							<Link href={slide.href} className="button home-campaign-cta">
								{slide.cta}
								<ArrowRight size={17} />
							</Link>
						</div>
						<span className="home-campaign-index" aria-hidden="true">
							0{index + 1} / 0{slides.length}
						</span>
					</article>
				))}
			</div>
			<div className="home-campaign-controls">
				<button
					type="button"
					className="icon-button"
					aria-label="Banner trước"
					onClick={() => go(active - 1)}
				>
					<ArrowLeft size={16} />
				</button>
				<div className="home-campaign-dots">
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
				<button
					type="button"
					className="icon-button"
					aria-label="Banner tiếp theo"
					onClick={() => go(active + 1)}
				>
					<ArrowRight size={16} />
				</button>
			</div>
		</section>
	);
}
export function HomeProducts({
	items,
	categories,
}: {
	items: PublicProduct[];
	categories: Category[];
}) {
	const [category, setCategory] = useState("");
	const selected = items
		.filter((p) => !category || p.categoryId === category)
		.slice(0, 6);
	return (
		<section className="home-new" aria-labelledby="home-new-heading">
			<div className="section-head">
				<div>
					<p className="kicker">DÀNH CHO TỦ ĐỒ CỦA BẠN</p>
					<h2 id="home-new-heading">Thiết kế mới</h2>
				</div>
				<Link href="/san-pham" className="text-link">
					Xem tất cả <ArrowRight size={16} aria-hidden="true" />
				</Link>
			</div>
			<div
				className="home-product-tabs"
				aria-label="Chọn danh mục thiết kế mới"
			>
				{[{ id: "", name: "Tất cả" }, ...categories].map((c) => (
					<button
						key={c.id}
						type="button"
						aria-pressed={category === c.id}
						onClick={() => setCategory(c.id)}
					>
						{c.name === "Đồ ngủ cao cấp" ? "Đồ ngủ" : c.name}
					</button>
				))}
			</div>
			{selected.length ? (
				<div className="product-grid">
					{selected.map((p) => (
						<ProductCard key={p.id} product={p} />
					))}
				</div>
			) : (
				<div className="home-category-empty">
					<p>Danh mục đang được cập nhật.</p>
					<Link href={`/san-pham?categoryId=${category}`} className="text-link">
						Khám phá danh mục
					</Link>
				</div>
			)}
		</section>
	);
}
