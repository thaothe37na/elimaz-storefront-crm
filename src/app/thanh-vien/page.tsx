import { notFound } from "next/navigation";
import Link from "../../components/SmartLink";
import { loyaltyEarnRule, loyaltyTiers } from "../../features/content/loyalty";
import { promoFlags } from "../../server/promotions/source";
import { currentSite } from "../../server/site/current";
export const metadata = { title: "Thành viên ELIMAZ" };
export const dynamic = "force-dynamic";
export default function Page() {
	const support = currentSite().support;
	const flags = promoFlags();
	if (!flags.loyalty) notFound();
	return (
		<article className="narrow2 reading-page loyalty-page">
			<p className="eyebrow">THÀNH VIÊN ELIMAZ</p>
			<h1 className="h-disp">Tích điểm khi mua sắm cùng ELIMAZ</h1>
			<p className="muted">
				Điểm thành viên gắn với số điện thoại mua hàng và được hệ thống bán hàng
				của ELIMAZ ghi nhận sau khi đơn hoàn tất.
			</p>
			<section className="reading-section">
				<h2>Cách tích điểm</h2>
				<p>
					{loyaltyEarnRule ||
						"Tỷ lệ tích điểm đang được ELIMAZ hoàn thiện và sẽ được công bố tại đây."}
				</p>
			</section>
			<section className="reading-section">
				<h2>Dùng điểm khi đặt hàng</h2>
				<p>
					{flags.pointValue
						? `Mỗi điểm tương ứng ${flags.pointValue.toLocaleString("vi-VN")}đ trừ vào tiền hàng khi đặt trên website, sau khi tài khoản đã xác minh số điện thoại.`
						: "Quy đổi điểm khi đặt hàng trên website sẽ được thông báo khi sẵn sàng."}
				</p>
			</section>
			<section className="reading-section">
				<h2>Hạng thành viên</h2>
				{loyaltyTiers.length ? (
					<div className="loyalty-tiers">
						{loyaltyTiers.map((tier) => (
							<div className="loyalty-tier" key={tier.name}>
								<h3>{tier.name}</h3>
								<p className="muted">{tier.condition}</p>
								<ul>
									{tier.benefits.map((b) => (
										<li key={b}>{b}</li>
									))}
								</ul>
							</div>
						))}
					</div>
				) : (
					<p>Hạng và quyền lợi đang được ELIMAZ hoàn thiện.</p>
				)}
			</section>
			<section className="reading-section">
				<h2>Xem điểm thành viên</h2>
				<p>
					Để bảo vệ điểm thành viên, website chỉ hiện điểm khi tài khoản đã xác
					minh số điện thoại. Tính năng xác minh đang được hoàn thiện; trong lúc
					chờ, bạn có thể hỏi điểm qua {support.label}.
				</p>
			</section>
			<div className="helpbox help-panel">
				<h2>Cần tra điểm ngay?</h2>
				<p>{support.hours}</p>
				<a
					className="btn btn-line"
					href={support.zalo}
					target="_blank"
					rel="noopener noreferrer"
				>
					Hỏi ELIMAZ qua Zalo
				</a>
				<Link className="lnk" href="/tai-khoan">
					Về tài khoản
				</Link>
			</div>
		</article>
	);
}
