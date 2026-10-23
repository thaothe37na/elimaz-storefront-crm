"use client";
import { Banknote, Landmark, PackageCheck } from "lucide-react";
import { useEffect, useRef } from "react";
import { acceptedPayments, support } from "../features/content/config";
import type { SiteConfig } from "../server/site/config";
import { NewsletterForm } from "./NewsletterForm";
import Link from "./SmartLink";

// Approved footer (2026-10-23, after the SHEIN review): shopper-task link names in three columns, social + Zalo OA +
// accepted payments on the right, company details and the legal row at the bottom.
const groups = [
	{
		title: "Về ELIMAZ",
		links: [
			["Về ELIMAZ", "/thong-tin/ve-elimaz"],
			["Cẩm nang mặc đẹp", "/cam-nang"],
			["Bộ sưu tập", "/bo-suu-tap"],
			["Cơ hội nghề nghiệp", "/tuyen-dung"],
		],
	},
	{
		title: "Trợ giúp & hỗ trợ",
		links: [
			["Cách đặt hàng", "/thong-tin/giao-hang"],
			["Đổi trả sản phẩm", "/thong-tin/doi-san-pham"],
			["Cách theo dõi đơn hàng", "/tra-cuu"],
			["Hướng dẫn chọn size", "/thong-tin/chon-kich-co"],
			["Câu hỏi thường gặp", "/thong-tin/cau-hoi"],
		],
	},
	{
		title: "Chăm sóc khách hàng",
		links: [
			["Liên hệ ELIMAZ", "/thong-tin/lien-he"],
			["Phương thức thanh toán", "/thong-tin/thanh-toan"],
			["Kiểm hàng khi nhận", "/thong-tin/kiem-hang"],
			["Giải quyết khiếu nại", "/thong-tin/khieu-nai"],
		],
	},
];
const legal = [
	["Chính sách bảo mật & Cookie", "/thong-tin/bao-mat"],
	["Điều khoản và Điều kiện", "/thong-tin/dieu-khoan"],
	["Bảo vệ dữ liệu cá nhân", "/thong-tin/du-lieu-ca-nhan"],
	["Quyền sở hữu trí tuệ", "/thong-tin/so-huu-tri-tue"],
	["Sơ đồ trang", "/so-do-trang"],
];
const paymentIcon = { cash: Banknote, bank: Landmark, check: PackageCheck };
const socialIcon: Record<string, React.ReactNode> = {
	Facebook: (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1Z" />
		</svg>
	),
	TikTok: (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path d="M16.6 3h-3v12.2a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.6a5.7 5.7 0 1 0 4.8 5.6V9.1a7.3 7.3 0 0 0 4.2 1.3V7.4a4.2 4.2 0 0 1-4.2-4.4Z" />
		</svg>
	),
	Instagram: (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			aria-hidden="true"
		>
			<rect x="3" y="3" width="18" height="18" rx="5" />
			<circle cx="12" cy="12" r="4" />
			<circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
		</svg>
	),
};
const zaloMark = (
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="currentColor" />
		<text
			x="12"
			y="15.6"
			textAnchor="middle"
			fontFamily="Arial, sans-serif"
			fontWeight="700"
			fontSize="7.6"
			fill="#fff"
		>
			Zalo
		</text>
	</svg>
);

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
	// Link groups are open columns on desktop and folded sections on phones.
	useEffect(() => {
		const media = matchMedia("(min-width:1000px)");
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
				</div>
				<div className="footer-top">
					<div className="footer-links">
						{groups.map((g) => (
							<details key={g.title} className="footer-group">
								<summary>{g.title}</summary>
								<nav aria-label={g.title}>
									{[
										...g.links,
										...(g.title === "Về ELIMAZ"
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
					<div className="footer-side">
						<div>
							<p className="footer-title">Tìm ELIMAZ trên</p>
							<nav className="footer-social" aria-label="Mạng xã hội ELIMAZ">
								{site.social.map((s) => (
									<a
										key={s.label}
										href={s.href}
										target="_blank"
										rel="noopener noreferrer"
										aria-label={s.label + " ELIMAZ"}
									>
										{socialIcon[s.label]}
									</a>
								))}
								<a
									className="footer-zalo"
									href={support.zalo}
									target="_blank"
									rel="noopener noreferrer"
									aria-label="Zalo ELIMAZ"
								>
									{zaloMark}
								</a>
							</nav>
						</div>
						<div>
							<p className="footer-title">Nhận tin hàng mới</p>
							<a
								className="footer-zalo-follow"
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
							>
								{zaloMark}
								<span>
									<strong>Quan tâm Zalo OA ELIMAZ</strong>
									<small>Hàng mới và ưu đãi gửi thẳng vào Zalo</small>
								</span>
							</a>
							<NewsletterForm compact beside />
						</div>
						<div>
							<p className="footer-title">Chúng tôi chấp nhận</p>
							<ul className="footer-payments">
								{acceptedPayments.map((p) => {
									const Icon = paymentIcon[p.icon];
									return (
										<li key={p.label}>
											<Icon aria-hidden="true" />
											{p.label}
										</li>
									);
								})}
							</ul>
						</div>
					</div>
				</div>
				<div className="footer-company">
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
							Tư vấn và chăm sóc khách hàng:{" "}
							<a href={support.zalo} target="_blank" rel="noopener noreferrer">
								{support.label}
							</a>{" "}
							· {support.hours}
							{b.email && (
								<>
									{" · "}
									<a href={"mailto:" + b.email}>{b.email}</a>
								</>
							)}
						</span>
					</address>
					{site.moitUrl && (
						<a
							className="footer-moit"
							href={site.moitUrl}
							target="_blank"
							rel="noopener noreferrer"
						>
							{/* The badge file online.gov.vn issues on registration, served from /public (their old hotlink is 404). */}
							<img
								src="/icons/da-thong-bao-bct.png"
								alt="Đã thông báo Bộ Công Thương"
								width={130}
								height={49}
							/>
						</a>
					)}
				</div>
				<div className="footer-bottom">
					<span>
						© 2017–{new Date().getFullYear()} ELIMAZ. Bảo lưu mọi quyền.
					</span>
					<nav aria-label="Pháp lý">
						{legal.map(([name, url]) => (
							<Link key={name} href={url}>
								{name}
							</Link>
						))}
					</nav>
				</div>
			</div>
		</footer>
	);
}
