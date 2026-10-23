import { Info } from "lucide-react";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ContactForm } from "../../../components/ContactForm";
import { FaqBrowser } from "../../../components/FaqBrowser";
import Link from "../../../components/SmartLink";
import { pages, pendingPages, support } from "../../../features/content/config";
import { readCommerce } from "../../../server/commerce/read";

const titles: Record<string, string> = {
	"cau-hoi": "Câu hỏi thường gặp",
	"ve-elimaz": "Về ELIMAZ",
	"lien-he": "Liên hệ ELIMAZ",
	"chon-kich-co": "Chọn kích cỡ",
};
export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	return {
		title:
			pages[slug]?.title ??
			pendingPages[slug]?.title ??
			titles[slug] ??
			"Thông tin",
	};
}
function HelpPanel() {
	return (
		<div className="help-panel">
			<h3>Cần tư vấn về đơn hàng?</h3>
			<p>
				Liên hệ {support.displayPhone} · {support.hours}.
			</p>
			<Link className="text-link" href="/thong-tin/lien-he">
				Liên hệ ELIMAZ
			</Link>
			<Link className="text-link" href="/thong-tin/cau-hoi">
				Câu hỏi thường gặp
			</Link>
		</div>
	);
}
function photo(code: string) {
	try {
		const product = readCommerce()
			.catalog({ size: 100 })
			.items.find((p) => p.code === code && p.mediaStatus === "AVAILABLE");
		return product ? Object.values(product.galleryByColor)[0]?.[0] : undefined;
	} catch {
		return undefined;
	}
}
export default async function Page({
	params,
	searchParams,
}: {
	params: Promise<{ slug: string }>;
	searchParams: Promise<{ nhom?: string }>;
}) {
	const { slug } = await params;
	if (slug === "cau-hoi") {
		const { nhom } = await searchParams;
		return (
			<div className="shell-container reading-page">
				<p className="kicker">CÂU HỎI THƯỜNG GẶP</p>
				<h1>Bạn cần hỗ trợ gì?</h1>
				<FaqBrowser initialGroup={nhom} />
				<div className="help-panel">
					<h3>Chưa thấy câu trả lời phù hợp?</h3>
					<p>ELIMAZ hỗ trợ theo đơn và mẫu cụ thể của bạn.</p>
					<Link className="button secondary" href="/thong-tin/lien-he">
						Liên hệ ELIMAZ
					</Link>
				</div>
			</div>
		);
	}
	if (slug === "lien-he")
		return (
			<div className="shell-container reading-page contact-page">
				<p className="kicker">ELIMAZ · LIÊN HỆ</p>
				<h1>ELIMAZ luôn lắng nghe</h1>
				<div className="contact-options">
					<a href={"tel:" + support.phone}>
						<strong>Gọi ELIMAZ</strong>
						<span>{support.displayPhone}</span>
						<small>8:30–17:30 · Thứ Hai–Chủ nhật</small>
					</a>
					<a href={support.zalo} target="_blank" rel="noopener noreferrer">
						<strong>Trò chuyện qua Zalo</strong>
						<span>Tư vấn sản phẩm và đơn hàng</span>
					</a>
				</div>
				<p className="muted">
					Bạn cần hỗ trợ chọn size hoặc tìm thông tin đơn hàng?
				</p>
				<ContactForm />
				<div className="help-panel">
					<h3>Hỗ trợ theo đơn hàng</h3>
					<p>Mở đơn đã đặt để gửi yêu cầu hủy hoặc hỗ trợ kèm đúng mã đơn.</p>
					<Link className="button secondary" href="/tra-cuu">
						Tra cứu đơn hàng
					</Link>
				</div>
			</div>
		);
	if (slug === "chon-kich-co")
		return (
			<article className="shell-container reading-page">
				<h1>Chọn kích cỡ</h1>
				{[
					["Vòng ngực", "Giữ thước ngang quanh phần đầy nhất của ngực."],
					["Vòng eo", "Đo tại eo tự nhiên, không siết chặt thước."],
					["Vòng hông", "Đo quanh phần đầy nhất của hông."],
				].map(([h, p]) => (
					<section className="reading-section" key={h}>
						<h2>{h}</h2>
						<p>{p}</p>
					</section>
				))}
				<p className="notice">
					Kích cỡ có thể khác nhau theo thiết kế. Liên hệ để được tư vấn theo
					sản phẩm.
				</p>
				<a
					className="button secondary"
					href={support.zalo}
					target="_blank"
					rel="noopener noreferrer"
				>
					Nhờ ELIMAZ tư vấn
				</a>
			</article>
		);
	if (slug === "ve-elimaz") {
		const hero = photo("EA26.149"),
			art = [photo("EA26.150"), photo("ECV26.002")].filter(
				(p): p is NonNullable<typeof p> => Boolean(p),
			);
		return (
			<div className="shell-container about-page">
				<p className="kicker">ELIMAZ / THỜI TRANG CÔNG SỞ NỮ</p>
				<section className="about-hero">
					<div>
						<h1>
							Feel free to buy.
							<br />
							Thoải mái mua sắm.
						</h1>
						<p>
							ELIMAZ làm thời trang công sở cho chị em văn phòng và giáo viên:
							giá dễ chọn, chất liệu dễ mặc, sơ mi mẫu mới mỗi tuần.
						</p>
						<Link className="button" href="/san-pham">
							Khám phá sản phẩm
						</Link>
					</div>
					{hero && (
						<div className="about-hero-image">
							<Image
								src={hero.url}
								alt={hero.alt}
								fill
								sizes="(min-width:1000px) 50vw, 100vw"
							/>
						</div>
					)}
				</section>
				<section className="about-statement">
					<h2>
						Từ nhịp làm việc
						<br />
						đến những buổi hẹn nhẹ nhàng.
					</h2>
					<p>
						Các thiết kế ELIMAZ được giới thiệu theo hướng dễ mặc và dễ kết hợp:
						từ đi làm, gặp gỡ đối tác đến những buổi hẹn sau giờ làm.
					</p>
				</section>
				<div className="about-values">
					{[
						[
							"Chỉn chu",
							"Bắt đầu từ những mẫu sơ mi, quần và chân váy trong danh mục hiện có.",
						],
						[
							"Có điểm nhấn",
							"Khám phá đường nét và màu sắc theo từng mẫu, chọn điều phù hợp với bạn.",
						],
						[
							"Đồng hành",
							"Cần tư vấn màu, kích cỡ hoặc đơn hàng? ELIMAZ hỗ trợ qua hotline và Zalo.",
						],
					].map(([h, p]) => (
						<section key={h}>
							<h3>{h}</h3>
							<p>{p}</p>
						</section>
					))}
				</div>
				<section className="collection-entry about-lookbook">
					<div className="collection-artwork">
						{art.map((image) => (
							<div key={image.url}>
								<Image
									src={image.url}
									alt={image.alt}
									fill
									sizes="(min-width:1000px) 25vw, 50vw"
								/>
							</div>
						))}
					</div>
					<div className="collection-entry-copy">
						<p className="kicker">CÁC LỰA CHỌN CỦA ELIMAZ</p>
						<h2>
							Khám phá tủ đồ
							<br />
							theo cách riêng.
						</h2>
						<Link className="button secondary" href="/bo-suu-tap">
							Xem bộ sưu tập
						</Link>
					</div>
				</section>
				<div className="help-panel">
					<h3>Liên hệ ELIMAZ</h3>
					<p>
						{support.displayPhone} · {support.hours}.
					</p>
					<Link className="text-link" href="/thong-tin/giao-hang">
						Thông tin giao hàng
					</Link>
					<Link className="text-link" href="/thong-tin/doi-san-pham">
						Đổi sản phẩm trong 7 ngày
					</Link>
				</div>
			</div>
		);
	}
	const pending = pendingPages[slug];
	if (pending)
		return (
			<div className="shell-container state-page">
				<div className="breadcrumbs">
					<Link href="/">Trang chủ</Link>
					<span aria-hidden="true">/</span>
					<span>Thông tin mua sắm</span>
				</div>
				<Info aria-hidden="true" className="state-icon" />
				<p className="kicker">{pending.title}</p>
				<h1>Thông tin đang được cập nhật</h1>
				<p>{pending.lead}</p>
				<div className="help-panel">
					<h3>Thông tin đã có</h3>
					{pending.known.map((line) => (
						<p key={line}>{line}</p>
					))}
				</div>
				<Link className="button secondary full" href="/thong-tin/lien-he">
					Liên hệ ELIMAZ
				</Link>
				<Link className="button secondary full" href="/san-pham">
					Quay lại mua sắm
				</Link>
			</div>
		);
	const page = pages[slug];
	if (!page) notFound();
	return (
		<div className="shell-container policy-page">
			<div className="breadcrumbs">
				<Link href="/">Trang chủ</Link>
				<span aria-hidden="true">/</span>
				<span>Thông tin mua sắm</span>
			</div>
			<h1>{page.title}</h1>
			<div className="policy-layout">
				<nav aria-label="Mục lục">
					{page.sections.map((section, i) => (
						<a key={section.title} href={`#muc-${i + 1}`}>
							{section.title}
						</a>
					))}
				</nav>
				<article>
					{page.sections.map((section, i) =>
						i < 2 ? (
							<section key={section.title} id={`muc-${i + 1}`}>
								<h2>{section.title}</h2>
								{section.paragraphs.map((p) => (
									<p key={p}>{p}</p>
								))}
							</section>
						) : (
							<details
								className="disclosure"
								key={section.title}
								id={`muc-${i + 1}`}
							>
								<summary>{section.title}</summary>
								<div>
									{section.paragraphs.map((p) => (
										<p key={p}>{p}</p>
									))}
								</div>
							</details>
						),
					)}
					<HelpPanel />
				</article>
			</div>
		</div>
	);
}
