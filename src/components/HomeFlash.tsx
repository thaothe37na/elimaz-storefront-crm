"use client";
import { useProducts } from "../features/catalog/use-products";
import { useCountdown, usePromotions } from "../features/promotions/client";
import { ProductCard } from "./ProductCard";
import Link from "./SmartLink";

/** The flash-sale program running now, if the flash feature is on. */
function useRunningFlash() {
	const promotions = usePromotions();
	const now = Date.now();
	return promotions?.flags.flash
		? promotions.programs.find(
				(p) => Date.parse(p.startsAt) <= now && now < Date.parse(p.endsAt),
			)
		: undefined;
}
/** Lab offer strip under the banner: the running sale and how long it lasts; only while one runs. */
export function HomeOffer() {
	const program = useRunningFlash();
	const countdown = useCountdown(program?.endsAt);
	if (!program) return null;
	return (
		<Link className="offer" href="/uu-dai">
			<span>
				Ưu đãi <b>{program.name}</b>
			</span>
			<span className="cd">{countdown?.label}</span>
		</Link>
	);
}
/** Home flash-sale module (lab "Thanh lịch tối giản"): only while a real program is running. */
export function HomeFlash() {
	const program = useRunningFlash();
	const { items } = useProducts(program ? Object.keys(program.prices) : []);
	const countdown = useCountdown(program?.endsAt);
	if (!program || !items.length) return null;
	const clock = (countdown?.text ?? "00 : 00 : 00").replaceAll(" : ", ":");
	return (
		<section
			className="sec wrapx flash home-flash"
			aria-labelledby="home-flash-heading"
		>
			<div className="flash-h">
				<div>
					<span className="eyebrow">Ưu đãi chọn lọc</span>
					<h2 className="h-disp" id="home-flash-heading">
						Flash sale
					</h2>
				</div>
				<div className="cdbox" aria-label={"Kết thúc sau " + clock}>
					<span>Kết thúc sau</span>
					<b>{clock}</b>
				</div>
			</div>
			<p className="note">
				{program.name}. Giá ưu đãi áp dụng trong thời gian chương trình và được
				kiểm tra lại khi đặt hàng.
			</p>
			<div className="grid product-grid">
				{items.slice(0, 4).map((p) => (
					<ProductCard key={p.id} product={p} />
				))}
			</div>
			<div className="center">
				<Link className="btn btn-line" href="/uu-dai">
					Xem tất cả ưu đãi
				</Link>
			</div>
		</section>
	);
}
