"use client";
import { Banknote } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { acceptedPayments, support } from "../features/content/config";
import type { SiteConfig } from "../server/site/config";
import { BrandLogo } from "./BrandLogo";
import { CookieSettingsLink } from "./CookieConsent";
import { FocusedFooter, focusedPath } from "./FocusedChrome";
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
const paymentIcon = { cash: Banknote };
// Official brand marks in their own colours (owner: "icon chuẩn"); Zalo uses the same file as the contact button.
const tiktokNote =
	"M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z";
const socialIcon: Record<string, React.ReactNode> = {
	Facebook: (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<circle cx="12" cy="12" r="12" fill="#0866FF" />
			<path
				fill="#fff"
				d="M15.12 15.47l.53-3.47h-3.33V9.75c0-.95.47-1.88 1.96-1.88h1.51V4.92s-1.37-.23-2.68-.23c-2.74 0-4.53 1.66-4.53 4.66V12H5.53v3.47h3.05v8.39a12 12 0 0 0 3.75 0v-8.39h2.79Z"
			/>
		</svg>
	),
	TikTok: (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<circle cx="12" cy="12" r="12" fill="#000" />
			<g transform="translate(5.6 5.4) scale(.54)">
				<path d={tiktokNote} fill="#25F4EE" transform="translate(-.9 -.7)" />
				<path d={tiktokNote} fill="#FE2C55" transform="translate(.9 .7)" />
				<path d={tiktokNote} fill="#fff" />
			</g>
		</svg>
	),
	Instagram: (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<defs>
				<radialGradient id="footer-ig" cx="30%" cy="107%" r="150%">
					<stop offset="0" stopColor="#fdf497" />
					<stop offset=".45" stopColor="#fd5949" />
					<stop offset=".6" stopColor="#d6249f" />
					<stop offset=".9" stopColor="#285AEB" />
				</radialGradient>
			</defs>
			<circle cx="12" cy="12" r="12" fill="url(#footer-ig)" />
			<rect
				x="6"
				y="6"
				width="12"
				height="12"
				rx="3.6"
				fill="none"
				stroke="#fff"
				strokeWidth="1.5"
			/>
			<circle
				cx="12"
				cy="12"
				r="2.9"
				fill="none"
				stroke="#fff"
				strokeWidth="1.5"
			/>
			<circle cx="15.6" cy="8.4" r=".9" fill="#fff" />
		</svg>
	),
};
const zaloMark = (
	<img src="/media/contact/zalo.webp" alt="" width={40} height={40} />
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
	const focused = focusedPath(usePathname());
	// Link groups are open columns on desktop and folded sections on phones (re-run when the full footer returns
	// after the cart/checkout).
	useEffect(() => {
		if (focused) return;
		const media = matchMedia("(min-width:1000px)");
		const sync = () => {
			root.current?.querySelectorAll("details").forEach((x) => {
				x.open = media.matches;
			});
		};
		sync();
		media.addEventListener("change", sync);
		return () => media.removeEventListener("change", sync);
	}, [focused]);
	if (focused) return <FocusedFooter />;
	return (
		<footer className="footer" ref={root}>
			<div className="footer-inner">
				<div className="footer-brand">
					<Link className="wordmark" href="/" aria-label="ELIMAZ — Trang chủ">
						<BrandLogo />
					</Link>
					<p>Feel free to buy · Thoải mái mua sắm.</p>
				</div>
				<div className="footer-top">
					<div className="footer-main">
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
									<a
										href={support.zalo}
										target="_blank"
										rel="noopener noreferrer"
									>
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
					</div>
					<div className="footer-side">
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
						{/* Social links and payment side by side under the newsletter (owner, 2026-10-24: smaller icons, tidier). */}
						<div className="footer-side-row">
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
						<CookieSettingsLink />
					</nav>
				</div>
			</div>
		</footer>
	);
}
