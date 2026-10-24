import { CareerOpenings } from "../../components/CareerOpenings";
import Image from "../../components/Photo";
import Link from "../../components/SmartLink";
import { openings } from "../../features/content/careers";
import { support } from "../../features/content/config";
import { readCommerce } from "../../server/commerce/read";
export const dynamic = "force-dynamic";
export const metadata = { title: "Cơ hội nghề nghiệp" };
const values = [
	[
		"Khách hàng trước tiên",
		"Mỗi việc bắt đầu từ người mặc: đồ có thoải mái cả ngày không, mua có nhanh và dễ không.",
	],
	[
		"Gọn và nhanh",
		"Đội ngũ nhỏ, trao đổi trực tiếp, quyết định nhanh. Mẫu sơ mi mới ra mỗi tuần.",
	],
	[
		"Tự động hóa",
		"Để công cụ làm việc lặp lại, con người dành thời gian cho việc tạo ra giá trị.",
	],
];
const steps = [
	["Gửi CV", "Qua Zalo ELIMAZ"],
	["Trao đổi", "ELIMAZ liên hệ nếu hồ sơ phù hợp"],
	["Phỏng vấn", "Gặp trực tiếp tại văn phòng Hà Nội"],
	["Nhận việc", "Thống nhất ngày bắt đầu"],
];
/** Approved careers page (2026-10-23), inspired by careers.shein.com and kept to what ELIMAZ can say today. */
export default function Page() {
	const photo = (() => {
		try {
			const items = readCommerce()
				.catalog({ size: 100 })
				.items.filter((p) => p.mediaStatus === "AVAILABLE");
			const p = items.find((x) => x.code === "EA26.148") ?? items[0];
			return p ? Object.values(p.galleryByColor)[0]?.[0] : undefined;
		} catch {
			return undefined;
		}
	})();
	return (
		<div className="careers-page">
			<div className="shell-container careers-head">
				<div className="breadcrumbs">
					<Link href="/">Trang chủ</Link>
					<span aria-hidden="true">/</span>
					<span>Cơ hội nghề nghiệp</span>
				</div>
				<section className="careers-hero">
					<div>
						<p className="kicker">CƠ HỘI NGHỀ NGHIỆP</p>
						<h1>
							Cùng ELIMAZ làm thời trang công sở <em>thoải mái hơn</em> mỗi ngày
						</h1>
						<p>
							ELIMAZ làm trang phục đi làm cho phụ nữ văn phòng và giáo viên: dễ
							mặc, giá dễ chọn, mua nhanh. Chúng tôi tìm những người muốn cùng
							làm điều đó tốt hơn mỗi tuần.
						</p>
						<div className="careers-actions">
							<a className="button" href="#vi-tri">
								Xem vị trí đang tuyển
							</a>
							<a
								className="button secondary"
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
							>
								Gửi CV qua Zalo
							</a>
						</div>
					</div>
					{photo && (
						<div className="careers-hero-image">
							<Image
								src={photo.url}
								alt=""
								fill
								priority
								sizes="(min-width:1000px) 45vw, 100vw"
							/>
						</div>
					)}
				</section>
			</div>
			<div className="careers-teams" aria-hidden="true">
				<span>BÁN HÀNG</span>
				<i>·</i>
				<span>THIẾT KẾ</span>
				<i>·</i>
				<span>MARKETING</span>
				<i>·</i>
				<span>VẬN HÀNH</span>
			</div>
			<div className="shell-container careers-body">
				<section aria-labelledby="careers-values">
					<h2 id="careers-values">Điều ELIMAZ theo đuổi</h2>
					<div className="careers-values">
						{values.map(([title, copy], i) => (
							<article key={title}>
								<span>0{i + 1}</span>
								<h3>{title}</h3>
								<p>{copy}</p>
							</article>
						))}
					</div>
				</section>
				<section id="vi-tri" aria-labelledby="careers-openings">
					<div className="section-head">
						<h2 id="careers-openings">Vị trí đang tuyển</h2>
						{openings.length > 0 && <span>{openings.length} vị trí</span>}
					</div>
					<CareerOpenings openings={openings} />
				</section>
				<section aria-labelledby="careers-steps">
					<h2 id="careers-steps">Quy trình ứng tuyển</h2>
					<ol className="careers-steps">
						{steps.map(([title, copy]) => (
							<li key={title}>
								<strong>{title}</strong>
								<span>{copy}</span>
							</li>
						))}
					</ol>
				</section>
				<section className="careers-cta">
					<div>
						<h2>Chưa thấy vị trí phù hợp?</h2>
						<p>
							Gửi CV cho ELIMAZ. Khi có vị trí hợp với bạn, chúng tôi sẽ liên
							hệ.
						</p>
					</div>
					<a
						className="button"
						href={support.zalo}
						target="_blank"
						rel="noopener noreferrer"
					>
						Gửi CV qua Zalo
					</a>
				</section>
			</div>
		</div>
	);
}
