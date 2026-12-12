"use client";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useCountdown } from "../features/promotions/client";
import { Dialog } from "./Dialog";
import { Crumbs } from "./lab/Crumbs";
import Image from "./Photo";

/** "20:00 · 11/12" in Vietnam time. */
function dateTime(iso: string) {
	const part = Object.fromEntries(
		new Intl.DateTimeFormat("en-GB", {
			day: "2-digit",
			month: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
			timeZone: "Asia/Ho_Chi_Minh",
		})
			.formatToParts(new Date(iso))
			.map((p) => [p.type, p.value]),
	);
	return `${part.hour}:${part.minute} · ${part.day}/${part.month}`;
}
export type CampaignView = {
	name: string;
	percent: number;
	startsAt: string;
	endsAt: string;
	allowCoupon: boolean;
	models: number;
	photos: { url: string; alt: string }[];
};
/**
 * Top of one campaign's own page (owner 05/11): the /uu-dai banner (design packet 10) for this campaign — its name,
 * "Giảm N%", the clock, the terms. Before it starts the page says when, and prices stay as they are until then.
 */
export function CampaignHero({ campaign }: { campaign: CampaignView }) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(id);
	}, []);
	const upcoming = now < Date.parse(campaign.startsAt);
	const countdown = useCountdown(upcoming ? undefined : campaign.endsAt);
	const [terms, setTerms] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	return (
		<>
			<Crumbs
				trail={[["Trang chủ", "/"], ["Ưu đãi", "/uu-dai"], [campaign.name]]}
			/>
			{/* Owner 05/11 picked option C: name, "−N%", time left and one dark button beside four photos. */}
			<section className="camp-hero">
				<div className="wrapx camp-in">
					<div className="camp-t">
						<span className="eyebrow">
							{upcoming ? "Sắp diễn ra" : "Đang diễn ra"} · {campaign.models}{" "}
							mẫu
						</span>
						<h1 className="h-disp">{campaign.name}</h1>
						<div className="camp-row">
							<span className="camp-tag">−{campaign.percent}%</span>
							{upcoming ? (
								<span className="offers-clock">
									Bắt đầu <b>{dateTime(campaign.startsAt)}</b>
								</span>
							) : (
								countdown && (
									<span className="offers-clock" aria-live="off">
										Kết thúc sau{" "}
										<b>
											{countdown.left >= 86_400_000
												? `${Math.floor(countdown.left / 86_400_000)} ngày`
												: countdown.text}
										</b>
									</span>
								)
							)}
						</div>
						{upcoming && (
							<p className="camp-note">
								Giá ưu đãi áp dụng từ lúc bắt đầu. Bạn có thể xem trước sản
								phẩm.
							</p>
						)}
						<div className="camp-row row2">
							<a className="btn btn-dark" href="#san-pham-uu-dai">
								{upcoming ? "Xem trước" : "Xem"} {campaign.models} mẫu ưu đãi
							</a>
							<button
								type="button"
								ref={trigger}
								className="camp-terms"
								onClick={() => setTerms(true)}
							>
								Điều kiện chương trình
							</button>
						</div>
					</div>
					{campaign.photos.length > 0 && (
						<div
							className="pics"
							style={
								{
									"--n": Math.min(4, campaign.photos.length),
								} as CSSProperties
							}
						>
							{campaign.photos.slice(0, 4).map((pic, i) => (
								<div key={pic.url + i}>
									<Image
										src={pic.url}
										alt={pic.alt}
										fill
										priority={i === 0}
										sizes="(min-width:760px) 118px, 25vw"
									/>
								</div>
							))}
						</div>
					)}
				</div>
			</section>
			<span id="san-pham-uu-dai" className="camp-anchor" />
			<Dialog
				title="Điều kiện ưu đãi"
				open={terms}
				onOpenChange={setTerms}
				returnFocusRef={trigger}
				variant="policy"
			>
				<span className="eyebrow">ELIMAZ · Ưu đãi</span>
				<h3 className="h-disp big">{campaign.name}</h3>
				<ol className="howto">
					{[
						`Giảm ${campaign.percent}% cho các sản phẩm trong trang này.`,
						`Giá ưu đãi chỉ có hiệu lực từ ${dateTime(campaign.startsAt)} đến ${dateTime(campaign.endsAt)}.`,
						"Giá và tình trạng hàng được kiểm tra khi bạn đặt.",
						campaign.allowCoupon
							? "Được dùng thêm mã giảm giá khi đặt hàng."
							: "Không cộng dồn mã giảm giá khác trong chương trình này.",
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
		</>
	);
}
