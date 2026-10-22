"use client";
import { ArrowRight } from "lucide-react";
import { useProducts } from "../features/catalog/use-products";
import { useCountdown, usePromotions } from "../features/promotions/client";
import { ProductCard } from "./ProductCard";
import Link from "./SmartLink";
/** Home flash-sale module (design retail-flash): only while a real program is running. */
export function HomeFlash() {
	const promotions = usePromotions();
	const now = Date.now();
	const program = promotions?.flags.flash
		? promotions.programs.find(
				(p) => Date.parse(p.startsAt) <= now && now < Date.parse(p.endsAt),
			)
		: undefined;
	const { items } = useProducts(program ? Object.keys(program.prices) : []);
	const countdown = useCountdown(program?.endsAt);
	if (!program || !items.length) return null;
	const [h, m, s] = (countdown?.text ?? "00 : 00 : 00").split(" : ");
	return (
		<section className="home-flash" aria-labelledby="home-flash-heading">
			<div className="flash-heading">
				<div>
					<p className="kicker">ƯU ĐÃI CHỌN LỌC</p>
					<h2 id="home-flash-heading">Flash sale</h2>
				</div>
				<div
					className="flash-clock"
					aria-label={"Kết thúc sau " + (countdown?.text ?? "")}
				>
					<span>{h}</span>
					<b>:</b>
					<span>{m}</span>
					<b>:</b>
					<span>{s}</span>
				</div>
			</div>
			<p className="flash-note">
				{program.name}. Giá ưu đãi áp dụng trong thời gian chương trình và được
				kiểm tra lại khi đặt hàng.
			</p>
			<div className="product-grid">
				{items.slice(0, 4).map((p) => (
					<ProductCard key={p.id} product={p} />
				))}
			</div>
			<Link className="flash-all" href="/uu-dai">
				Xem tất cả ưu đãi <ArrowRight aria-hidden="true" />
			</Link>
		</section>
	);
}
