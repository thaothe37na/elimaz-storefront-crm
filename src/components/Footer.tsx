"use client";
import { useEffect, useRef } from "react";
import { support } from "../features/content/config";
import type { SiteConfig } from "../server/site/config";
import { NewsletterForm } from "./NewsletterForm";
import Link from "./SmartLink";

const groups = [
	{
		title: "Khám phá",
		links: [
			["Sản phẩm", "/san-pham"],
			["Danh mục", "/danh-muc"],
			["Bộ sưu tập", "/bo-suu-tap"],
			["Cẩm nang", "/cam-nang"],
			["Yêu thích", "/yeu-thich"],
		],
	},
	{
		title: "Hỗ trợ",
		links: [
			["Tra cứu đơn", "/tra-cuu"],
			["Chọn kích cỡ", "/thong-tin/chon-kich-co"],
			["Câu hỏi thường gặp", "/thong-tin/cau-hoi"],
			["Liên hệ", "/thong-tin/lien-he"],
		],
	},
	{
		title: "Thông tin",
		links: [
			["Giao hàng & đặt hàng", "/thong-tin/giao-hang"],
			["Đổi trả", "/thong-tin/doi-san-pham"],
			["Thu tiền", "/thong-tin/thanh-toan"],
			["Kiểm hàng", "/thong-tin/kiem-hang"],
			["Khiếu nại", "/thong-tin/khieu-nai"],
		],
	},
];
export function Footer({
	site,
	programs = {},
}: {
	site: SiteConfig;
	/** Feature-flagged entries (spec 22): shown only while the programme is switched on. */
	programs?: { offers?: boolean; loyalty?: boolean };
}) {
	const b = site.business;
	const pending = "đang cập nhật";
	const root = useRef<HTMLElement>(null);
	useEffect(() => {
		const media = matchMedia("(min-width:640px)");
		const sync = () => {
			root.current?.querySelectorAll("details").forEach((x) => {
				x.open = media.matches;
			});
		};
		sync();
		media.addEventListener("change", sync);
		return () => media.removeEventListener("change", sync);
	}, []);
	return (
		<footer className="footer" ref={root}>
			<div className="footer-inner">
				<div className="footer-brand">
					<Link className="wordmark" href="/">
						ELIMAZ
					</Link>
					<p>Feel free to buy · Thoải mái mua sắm.</p>
					{site.social.length > 0 && (
						<nav className="footer-social" aria-label="Mạng xã hội ELIMAZ">
							{site.social.map((s) => (
								<a
									key={s.label}
									href={s.href}
									target="_blank"
									rel="noopener noreferrer"
								>
									{s.label}
								</a>
							))}
							<a href={support.zalo} target="_blank" rel="noopener noreferrer">
								Zalo
							</a>
						</nav>
					)}
				</div>
				<div className="footer-links">
					{groups.map((g) => (
						<details key={g.title} className="footer-group">
							<summary>{g.title}</summary>
							<nav aria-label={g.title}>
								{[
									...g.links,
									...(g.title === "Khám phá"
										? [
												...(programs.offers ? [["Ưu đãi", "/uu-dai"]] : []),
												...(programs.loyalty
													? [["Thành viên", "/thanh-vien"]]
													: []),
											]
										: []),
								].map(([name, url]) => (
									<Link key={name} href={url}>
										{name}
									</Link>
								))}
							</nav>
						</details>
					))}
				</div>
				<div className="footer-newsletter">
					<NewsletterForm compact />
				</div>
				<nav className="footer-legal" aria-label="Pháp lý">
					<Link href="/thong-tin/bao-mat">Bảo mật</Link>
					<Link href="/thong-tin/dieu-khoan">Điều khoản</Link>
					<span>© ELIMAZ</span>
				</nav>
				<address className="footer-business">
					<strong>{b.name ?? "Tên doanh nghiệp " + pending}</strong>
					<span>
						Mã số doanh nghiệp: {b.taxCode ?? pending}
						{b.registrationDate || b.registrationPlace
							? ` · Cấp ngày ${b.registrationDate ?? pending}${b.registrationPlace ? ` tại ${b.registrationPlace}` : ""}`
							: ""}
					</span>
					{b.legalRepresentative && (
						<span>Người đại diện: {b.legalRepresentative}</span>
					)}
					<span>Địa chỉ: {b.address ?? pending}</span>
					<span>
						Tư vấn{" "}
						<a href={support.zalo} target="_blank" rel="noopener noreferrer">
							{support.label}
						</a>
						{b.email && (
							<>
								{" · "}
								<a href={"mailto:" + b.email}>{b.email}</a>
							</>
						)}
					</span>
					{site.moitUrl && (
						<a
							className="footer-moit"
							href={site.moitUrl}
							target="_blank"
							rel="noopener noreferrer"
						>
							<img
								src="https://online.gov.vn/Content/EndUser/LogoCCDVSaleNoti/logoSaleNoti.png"
								alt="Đã thông báo Bộ Công Thương"
								width={120}
								height={45}
							/>
						</a>
					)}
				</address>
			</div>
		</footer>
	);
}
