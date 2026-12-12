"use client";
import { useEffect, useRef, useState } from "react";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { useCountdown, usePromotions } from "../features/promotions/client";
import { Dialog } from "./Dialog";
import { Crumbs } from "./lab/Crumbs";
import { StateBlock } from "./lab/StateBlock";
import Image from "./Photo";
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
	// The page shows 12 products: the first 90 of the programme's variant ids (three requests) cover them, rather than
	// asking for every variant of a large programme (07/11 sweep).
	const ids =
		program && state !== "ended"
			? Object.keys(program.prices).slice(0, 90)
			: [];
	const { items, status } = useProducts(ids);
	const products = state === "ended" || state === "none" ? fallback : items;
	const countdown = useCountdown(active?.endsAt);
	if (!promotions)
		return (
			<p className="muted loading-line" role="status">
				Đang tải ưu đãi…
			</p>
		);
	if (state === "none")
		return (
			<>
				<Crumbs trail={[["Trang chủ", "/"], ["Ưu đãi"]]} />
				<StateBlock
					icon="gift"
					level={1}
					title="Hiện chưa có chương trình ưu đãi"
					text="Theo dõi ELIMAZ để nhận thông tin khi có ưu đãi mới."
				>
					<Link className="btn btn-dark" href="/san-pham">
						Khám phá sản phẩm
					</Link>
				</StateBlock>
			</>
		);
	return (
		<div className="offers-page">
			<Crumbs trail={[["Trang chủ", "/"], ["Ưu đãi"]]} />
			<section className="ohero offers-hero">
				<div className="txt">
					<span className="eyebrow">
						{state === "active"
							? program?.name
							: state === "upcoming"
								? "SẮP DIỄN RA"
								: "ĐÃ KẾT THÚC"}
					</span>
					<h1 className="h-disp">
						Thêm một lựa chọn,
						<br />
						<em>thêm một ngày đẹp.</em>
					</h1>
					{state === "active" && countdown && (
						<div className="cdbox big offers-clock" aria-live="off">
							<span>Kết thúc sau</span>
							<b>{countdown.label.replace("Kết thúc sau ", "")}</b>
						</div>
					)}
					{state === "upcoming" && upcoming && (
						<div className="cdbox big offers-clock">
							<span>Bắt đầu</span>
							<b>{dateTime(upcoming.startsAt)}</b>
						</div>
					)}
					{state === "ended" && <p>Hẹn bạn ở ưu đãi tiếp theo.</p>}
					<div className="row2">
						<a
							className="btn btn-buy"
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
							className="btn btn-line"
							onClick={() => setTerms(true)}
						>
							Xem điều kiện chương trình
						</button>
					</div>
				</div>
				{products.length > 0 && (
					<div className="pics">
						{products.slice(0, 3).map((p) => {
							const pic = Object.values(p.galleryByColor)[0]?.[0];
							return (
								<div key={p.id}>
									{pic && (
										<Image
											src={pic.url}
											alt={pic.alt}
											fill
											sizes="(min-width:760px) 16vw, 30vw"
										/>
									)}
								</div>
							);
						})}
					</div>
				)}
			</section>
			<section
				className="sec wrapx"
				id="san-pham-uu-dai"
				aria-labelledby="offers-products"
			>
				<div className="sec-h">
					<div>
						<span className="eyebrow">
							{state === "ended"
								? "Có thể bạn thích"
								: (program?.name ?? "Ưu đãi")}
						</span>
						<h2 className="h-disp" id="offers-products">
							{state === "ended"
								? "Sản phẩm gợi ý"
								: "Sản phẩm trong chương trình"}
						</h2>
					</div>
					<Link href="/san-pham">Xem tất cả</Link>
				</div>
				{status === "loading" && state !== "ended" ? (
					<p className="muted loading-line" role="status">
						Đang tải sản phẩm…
					</p>
				) : products.length ? (
					<div className="grid product-grid rows-2">
						{products.slice(0, 12).map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				) : (
					// 07/11 audit G3-11: the heading stood over an empty space.
					<p className="muted offers-none">
						Chưa có sản phẩm hiển thị trong chương trình này.{" "}
						<Link className="lnk" href="/san-pham">
							Xem tất cả sản phẩm
						</Link>
					</p>
				)}
			</section>
			<Dialog
				title="Điều kiện ưu đãi"
				open={terms}
				onOpenChange={setTerms}
				returnFocusRef={trigger}
				variant="policy"
			>
				<span className="eyebrow">ELIMAZ · Ưu đãi</span>
				<h3 className="h-disp big">{program?.name}</h3>
				<ol className="howto">
					{[
						"Áp dụng cho sản phẩm được đánh dấu trong chương trình.",
						`Giá ưu đãi chỉ có hiệu lực từ ${program ? dateTime(program.startsAt) : ""} đến ${program ? dateTime(program.endsAt) : ""}.`,
						"Giá và tình trạng hàng được kiểm tra khi bạn đặt.",
						"Không cộng dồn mã giảm giá khác trong chương trình này.",
					].map((line) => (
						<li key={line}>{line}</li>
					))}
				</ol>
				<div className="sh-acts">
					<button
						type="button"
						className="btn btn-dark"
						onClick={() => setTerms(false)}
					>
						Xem sản phẩm ưu đãi
					</button>
				</div>
			</Dialog>
		</div>
	);
}
