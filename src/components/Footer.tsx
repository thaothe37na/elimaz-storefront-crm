"use client";
import { Banknote, QrCode } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { acceptedPayments } from "../features/content/config";
import type { SiteConfig } from "../server/site/config";
import { CookieSettingsLink } from "./CookieConsent";
import { FocusedFooter, focusedPath } from "./FocusedChrome";
import { Icon } from "./lab/Icon";
import { NewsletterForm } from "./NewsletterForm";
import Link from "./SmartLink";
import { useBankQr, useSupport } from "./SupportContext";

// The image from the Bộ Công Thương embed code (online.gov.vn, 19/11/2026).
const MOIT_BADGE_SRC =
	"https://fileserver.online.gov.vn/uploads/Resources/iconxacnhan/DaThongBao.png";

// Footer "Thanh lịch tối giản" (design lab, owner 03/11/2026): brand, three link groups (folded on phones), news sign-up
// with the live Zalo OA card, social marks and payment; company details; copyright and the legal pages.
const groups = [
	{
		title: "Về ELIMAZ",
		links: [
			["Về ELIMAZ", "/thong-tin/ve-elimaz"],
			["Cẩm nang mặc đẹp", "/cam-nang"],
			["Cơ hội nghề nghiệp", "/tuyen-dung"],
		],
	},
	{
		title: "Trợ giúp & hỗ trợ",
		links: [
			["Câu hỏi thường gặp", "/thong-tin/cau-hoi"],
			["Tra cứu đơn hàng", "/tra-cuu"],
			["Hướng dẫn chọn size", "/thong-tin/chon-kich-co"],
			["Kiểm hàng khi nhận", "/thong-tin/kiem-hang"],
			["Liên hệ", "/thong-tin/lien-he"],
			["Góp ý cho ELIMAZ", "/gop-y"],
		],
	},
	{
		// Owner 07/11/2026: the shopping policies under one heading, in the order of the owner's sample.
		title: "Hỗ trợ mua hàng",
		links: [
			["Chính sách bảo mật", "/thong-tin/bao-mat"],
			["Quy trình tiếp nhận & giải quyết khiếu nại", "/thong-tin/khieu-nai"],
			["Chính sách giá", "/thong-tin/chinh-sach-gia"],
			["Chính sách thanh toán", "/thong-tin/thanh-toan"],
			["Điều khoản sử dụng", "/thong-tin/dieu-khoan"],
			["Chính sách vận chuyển", "/thong-tin/giao-hang"],
			["Chính sách đổi trả & hoàn tiền", "/thong-tin/doi-san-pham"],
		],
	},
];
// Privacy and terms are in "Hỗ trợ mua hàng"; the bottom row keeps the remaining legal pages.
const legal = [
	["Bảo vệ dữ liệu cá nhân", "/thong-tin/du-lieu-ca-nhan"],
	["Quyền sở hữu trí tuệ", "/thong-tin/so-huu-tri-tue"],
	["Sơ đồ trang", "/so-do-trang"],
];

// Social marks, payment and the Zalo OA card as on the live site (owner 04/11, list items 26–28 "trả về web thật").
const paymentIcon = { cash: Banknote, qr: QrCode };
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
	const support = useSupport();
	const bankQr = useBankQr();
	const b = site.business;
	const pending = "đang cập nhật";
	// Settings from the CRM: a field the shop left empty is hidden (plan WS-4).
	const show = (v?: string) => !!v || !site.hideMissing;
	const root = useRef<HTMLElement>(null);
	const focused = focusedPath(usePathname());
	// Link groups are open columns on laptops and folded sections on phones (re-run when the full footer returns
	// after the cart/checkout).
	useEffect(() => {
		if (focused) return;
		const media = matchMedia("(min-width: 760px)");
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
		<footer className="ffoot footer" ref={root}>
			{/* Owner 04/11 "thiết kế lại, học hỏi bản trước": like the earlier footer, the links on the left and a side
			    column for news, Zalo OA, social and payment; on phones the side column comes right after the brand. */}
			<div className="ff-main">
				<div className="ff-brand">
					<Link className="logo" href="/" aria-label="ELIMAZ — Trang chủ">
						ELIMAZ
					</Link>
					<p>Feel free to buy · Thoải mái mua sắm.</p>
				</div>
				<div className="ff-groups">
					{groups.map((g) => (
						<details key={g.title} className="ff-g">
							<summary>
								{g.title}
								<Icon name="down" />
							</summary>
							<div>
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
							</div>
						</details>
					))}
				</div>
				<aside className="ff-side" aria-label="Nhận tin và liên hệ">
					{/* Owner 04/11 "sửa lại thiết kế": two equal tiles, one per channel — Zalo OA and email. */}
					<div className="ff-news">
						<b>Nhận tin hàng mới</b>
						<div className="nw-tiles">
							<a
								className="footer-zalo-follow nw-tile"
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
							>
								<span className="nw-ic">{zaloMark}</span>
								<span className="nw-tx">
									<strong>Quan tâm Zalo OA ELIMAZ</strong>
									<small>Hàng mới và ưu đãi gửi thẳng vào Zalo</small>
								</span>
								<span className="nw-go">
									Quan tâm <Icon name="arrow" />
								</span>
							</a>
							<div className="nw-tile nw-mail">
								<span className="nw-ic">
									<Icon name="mail" />
								</span>
								<span className="nw-tx">
									<strong>Nhận tin qua email</strong>
								</span>
								<NewsletterForm />
							</div>
						</div>
					</div>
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
								{acceptedPayments(bankQr).map((p) => {
									const PayIcon = paymentIcon[p.icon];
									return (
										<li key={p.label}>
											<PayIcon aria-hidden="true" />
											{p.label}
										</li>
									);
								})}
							</ul>
						</div>
					</div>
				</aside>
				{b.household ? (
					// Owner 07/11/2026: the household licence, one fact per line as in the owner's sample.
					<address className="ff-co footer-business ff-hkd">
						{show(b.taxCode) && (
							<span>
								Giấy phép ĐKHKD số {b.taxCode ?? pending}
								{b.registrationPlace ? ` do ${b.registrationPlace}` : ""}
							</span>
						)}
						{show(b.registrationDate) && (
							<span>Cấp ngày {b.registrationDate ?? pending}</span>
						)}
						{show(b.name) && (
							<span>
								Website chịu trách nhiệm bởi:{" "}
								<strong>{b.name ?? pending}</strong>
							</span>
						)}
						{b.legalRepresentative && (
							<span>Chủ hộ kinh doanh: {b.legalRepresentative}</span>
						)}
						{show(b.address) && <span>Địa chỉ: {b.address ?? pending}</span>}
						<span>
							<a href={support.zalo} target="_blank" rel="noopener noreferrer">
								{support.label}
							</a>{" "}
							{support.hours}
						</span>
						{(b.hotline || b.email) && (
							<span>
								{b.hotline && (
									<span className="ff-nowrap">
										Hotline{" "}
										<a href={"tel:" + b.hotline.replace(/\D/g, "")}>
											{b.hotline}
										</a>
									</span>
								)}
								{b.hotline && b.email && " · "}
								{b.email && <a href={"mailto:" + b.email}>{b.email}</a>}
							</span>
						)}
					</address>
				) : (
					<address className="ff-co footer-business">
						{site.hideMissing ? (
							<span>
								{b.name && <strong>{b.name}</strong>}
								{[
									b.taxCode && `Mã số doanh nghiệp: ${b.taxCode}`,
									(b.registrationDate || b.registrationPlace) &&
										`Cấp${b.registrationDate ? ` ngày ${b.registrationDate}` : ""}${b.registrationPlace ? ` tại ${b.registrationPlace}` : ""}`,
								]
									.filter(Boolean)
									.map((x, i) => (i || b.name ? ` · ${x}` : x))
									.join("")}
							</span>
						) : (
							<span>
								<strong>{b.name ?? "Tên doanh nghiệp " + pending}</strong> · Mã
								số doanh nghiệp: {b.taxCode ?? pending}
								{b.registrationDate || b.registrationPlace
									? ` · Cấp ngày ${b.registrationDate ?? pending}${b.registrationPlace ? ` tại ${b.registrationPlace}` : ""}`
									: ""}
							</span>
						)}
						{b.legalRepresentative && (
							<span>Người đại diện: {b.legalRepresentative}</span>
						)}
						{show(b.address) && <span>Địa chỉ: {b.address ?? pending}</span>}
						<span>
							<a href={support.zalo} target="_blank" rel="noopener noreferrer">
								{support.label}
							</a>{" "}
							{support.hours}
							{b.hotline && (
								<>
									{" · "}
									<span className="ff-nowrap">
										Hotline{" "}
										<a href={"tel:" + b.hotline.replace(/\D/g, "")}>
											{b.hotline}
										</a>
									</span>
								</>
							)}
							{b.email && (
								<>
									{" · "}
									<a href={"mailto:" + b.email}>{b.email}</a>
								</>
							)}
						</span>
					</address>
				)}
			</div>
			<div className="ff-bot">
				<span className="ff-copy">
					<span>
						© 2017–{new Date().getFullYear()} ELIMAZ. Bảo lưu mọi quyền.
					</span>
					{/* Owner 07/11 (option B): the Bộ Công Thương badge beside the copyright.
					    Owner 19/11: notification approved; the badge is the ministry's own embed (their image file, linked
					    to our record), replacing the copy we kept in /public, which was the wrong logo. */}
					{site.moitUrl ? (
						<span className="moit">
							<a
								href={site.moitUrl}
								target="_blank"
								rel="noopener noreferrer"
								title="Đã xác nhận với Bộ Công Thương"
							>
								<img
									src={MOIT_BADGE_SRC}
									alt="Đã thông báo Bộ Công Thương"
									width={100}
									height={37}
								/>
							</a>
						</span>
					) : null}
				</span>
				<nav className="ff-legal" aria-label="Pháp lý">
					{legal.map(([name, url]) => (
						<Link key={name} href={url}>
							{name}
						</Link>
					))}
					<CookieSettingsLink />
				</nav>
			</div>
		</footer>
	);
}
