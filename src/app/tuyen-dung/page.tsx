import { CareerOpenings } from "../../components/CareerOpenings";
import Image from "../../components/Photo";
import { openings } from "../../features/content/careers";
import { readCommerce } from "../../server/commerce/read";
import { currentSite } from "../../server/site/current";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Tuyển dụng · Cơ hội nghề nghiệp",
	description:
		"Tuyển dụng ELIMAZ: cùng làm thời trang công sở nữ thoải mái hơn mỗi ngày. Xem vị trí đang tuyển và cách ứng tuyển.",
	alternates: { canonical: "/tuyen-dung" },
};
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
/** Careers page in the lab layout (lab "Thanh lịch tối giản" careersFull): a hero with three photos, then the values,
 * the open roles and how to apply; wording as approved 2026-10-23. */
export default function Page() {
	const support = currentSite().support;
	const photos = (() => {
		try {
			// first page on purpose: three photos from the newest models.
			return readCommerce()
				.catalog({ size: 100 })
				.items.filter((p) => p.mediaStatus === "AVAILABLE")
				.map((p) => Object.values(p.galleryByColor)[0]?.[0])
				.filter((x) => !!x)
				.slice(0, 3);
		} catch {
			return [];
		}
	})();
	return (
		<div className="careers-page">
			<section className="ohero">
				<div className="txt">
					<span className="eyebrow">Cơ hội nghề nghiệp</span>
					<h1 className="h-disp">
						Cùng ELIMAZ làm thời trang công sở <em>thoải mái hơn</em> mỗi ngày
					</h1>
					<p>
						ELIMAZ làm trang phục đi làm cho phụ nữ văn phòng và giáo viên: dễ
						mặc, giá dễ chọn, mua nhanh. Chúng tôi tìm những người muốn cùng làm
						điều đó tốt hơn mỗi tuần.
					</p>
					<div className="row2">
						<a className="btn btn-dark" href="#vi-tri">
							Xem vị trí đang tuyển
						</a>
						<a
							className="btn btn-line"
							href={support.zalo}
							target="_blank"
							rel="noopener noreferrer"
						>
							Gửi CV qua Zalo
						</a>
					</div>
				</div>
				{photos.length > 0 && (
					<div className="pics">
						{photos.map((photo, i) => (
							<div key={photo.url}>
								<Image
									src={photo.url}
									alt=""
									fill
									priority={i === 0}
									sizes="(min-width:760px) 18vw, 33vw"
								/>
							</div>
						))}
					</div>
				)}
			</section>
			<div className="narrow2 careers-body">
				<section aria-labelledby="careers-values">
					<div className="sec-h">
						<div>
							<span className="eyebrow">Văn hóa</span>
							<h2 className="h-disp" id="careers-values">
								Điều ELIMAZ theo đuổi
							</h2>
						</div>
					</div>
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
					<div className="sec-h">
						<div>
							<span className="eyebrow">Đang mở</span>
							<h2 className="h-disp" id="careers-openings">
								Vị trí đang tuyển
							</h2>
						</div>
						{openings.length > 0 && (
							<span className="muted">{openings.length} vị trí</span>
						)}
					</div>
					<CareerOpenings openings={openings} />
				</section>
				<section aria-labelledby="careers-steps">
					<div className="sec-h">
						<div>
							<span className="eyebrow">Ứng tuyển</span>
							<h2 className="h-disp" id="careers-steps">
								Quy trình ứng tuyển
							</h2>
						</div>
					</div>
					<ol className="howto">
						{steps.map(([title, copy]) => (
							<li key={title}>
								<b>{title}</b>
								{copy}
							</li>
						))}
					</ol>
				</section>
				<div className="helpbox">
					<span>
						<h2>Chưa thấy vị trí phù hợp?</h2>
						Gửi CV cho ELIMAZ. Khi có vị trí hợp với bạn, chúng tôi sẽ liên hệ.
					</span>
					<a
						className="btn btn-line sm"
						href={support.zalo}
						target="_blank"
						rel="noopener noreferrer"
					>
						Gửi CV qua Zalo
					</a>
				</div>
			</div>
		</div>
	);
}
