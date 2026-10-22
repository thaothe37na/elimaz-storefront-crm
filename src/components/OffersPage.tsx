"use client";
import { ArrowRight } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { useCountdown, usePromotions } from "../features/promotions/client";
import { Dialog } from "./Dialog";
import { ProductCard } from "./ProductCard";
import Link from "./SmartLink";

const dateTime = (iso: string) =>
	new Intl.DateTimeFormat("vi-VN", {
		day: "2-digit",
		month: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "Asia/Ho_Chi_Minh",
	})
		.format(new Date(iso))
		.replace(",", " ·");
/** Offers (design packet 10: Offers/FlashUpcoming/FlashActive/FlashEnded/PromoTerms). */
export function OffersPage({ fallback }: { fallback: PublicProduct[] }) {
	const promotions = usePromotions();
	const [terms, setTerms] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(id);
	}, []);
	const programs = promotions?.flags.flash ? promotions.programs : [];
	const active = programs.find(
		(p) => Date.parse(p.startsAt) <= now && now < Date.parse(p.endsAt),
	);
	const upcoming = programs
		.filter((p) => Date.parse(p.startsAt) > now)
		.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
	const ended = programs
		.filter((p) => Date.parse(p.endsAt) <= now)
		.sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt))[0];
	const program = active ?? upcoming ?? ended;
	const state = active
		? "active"
		: upcoming
			? "upcoming"
			: ended
				? "ended"
				: "none";
	const ids = program && state !== "ended" ? Object.keys(program.prices) : [];
	const { items, status } = useProducts(ids);
	const products = state === "ended" || state === "none" ? fallback : items;
	const countdown = useCountdown(active?.endsAt);
	const photo = products
		.map((p) => Object.values(p.galleryByColor)[0]?.[0])
		.find(Boolean);
	if (!promotions)
		return (
			<p className="loading-line" role="status">
				Đang tải ưu đãi…
			</p>
		);
	if (state === "none")
		return (
			<div className="state-page">
				<h1>Hiện chưa có chương trình ưu đãi</h1>
				<p>Theo dõi ELIMAZ để nhận thông tin khi có ưu đãi mới.</p>
				<Link className="button full" href="/san-pham">
					Khám phá sản phẩm
				</Link>
			</div>
		);
	return (
		<div className="offers-page">
			<div className="breadcrumbs">
				<Link href="/">Trang chủ</Link>
				<span aria-hidden="true">/</span>
				<span>Ưu đãi</span>
			</div>
			<section className="offers-hero">
				<div>
					<p className="kicker">
						{state === "active"
							? program?.name
							: state === "upcoming"
								? "SẮP DIỄN RA"
								: "ĐÃ KẾT THÚC"}
					</p>
					<h1>
						Thêm một lựa chọn,
						<br />
						thêm một ngày đẹp.
					</h1>
					{state === "active" && countdown && (
						<p className="offers-clock" aria-live="off">
							Kết thúc sau <strong>{countdown.text}</strong>
						</p>
					)}
					{state === "upcoming" && upcoming && (
						<p className="offers-clock">
							Bắt đầu: <strong>{dateTime(upcoming.startsAt)}</strong>
						</p>
					)}
					{state === "ended" && <p>Hẹn bạn ở ưu đãi tiếp theo.</p>}
					<a
						className="button"
						href={state === "ended" ? "/san-pham" : "#san-pham-uu-dai"}
					>
						{state === "active"
							? "Khám phá ưu đãi"
							: state === "upcoming"
								? "Xem sản phẩm"
								: "Khám phá hàng mới"}
					</a>
					<button
						type="button"
						ref={trigger}
						className="text-link"
						onClick={() => setTerms(true)}
					>
						Xem điều kiện chương trình
					</button>
				</div>
				{photo && (
					<div className="offers-hero-image">
						<Image
							src={photo.url}
							alt={photo.alt}
							fill
							sizes="(min-width:1000px) 40vw, 90vw"
						/>
					</div>
				)}
			</section>
			<section id="san-pham-uu-dai" aria-labelledby="offers-products">
				<div className="section-head">
					<h2 id="offers-products">
						{state === "ended"
							? "Sản phẩm gợi ý"
							: "Sản phẩm trong chương trình"}
					</h2>
					<Link href="/san-pham" className="text-link">
						Xem tất cả <ArrowRight aria-hidden="true" />
					</Link>
				</div>
				{status === "loading" && state !== "ended" ? (
					<p className="loading-line" role="status">
						Đang tải sản phẩm…
					</p>
				) : (
					<div className="product-grid">
						{products.slice(0, 8).map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				)}
			</section>
			<Dialog
				title="Điều kiện ưu đãi"
				open={terms}
				onOpenChange={setTerms}
				returnFocusRef={trigger}
				variant="policy"
			>
				<div className="policy-sheet">
					<div className="policy-sheet-lead">
						<div>
							<p className="kicker">ELIMAZ · ƯU ĐÃI</p>
							<h3>{program?.name}</h3>
						</div>
					</div>
					<div className="policy-sheet-content">
						{[
							"Áp dụng cho sản phẩm được đánh dấu trong chương trình.",
							`Giá ưu đãi chỉ có hiệu lực từ ${program ? dateTime(program.startsAt) : ""} đến ${program ? dateTime(program.endsAt) : ""}.`,
							"Giá và tình trạng hàng được kiểm tra khi bạn đặt.",
							"Không cộng dồn mã giảm giá khác trong chương trình này.",
						].map((line) => (
							<section key={line}>
								<p>{line}</p>
							</section>
						))}
					</div>
					<button
						type="button"
						className="button full"
						onClick={() => setTerms(false)}
					>
						Xem sản phẩm ưu đãi
					</button>
				</div>
			</Dialog>
		</div>
	);
}
