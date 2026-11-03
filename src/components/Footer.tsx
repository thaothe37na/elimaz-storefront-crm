"use client";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef } from "react";
import { acceptedPayments, support } from "../features/content/config";
import type { SiteConfig } from "../server/site/config";
import { Icon } from "./lab/Icon";
import { CookieSettingsLink } from "./CookieConsent";
import { FocusedFooter, focusedPath } from "./FocusedChrome";
import { NewsletterForm } from "./NewsletterForm";
import Link from "./SmartLink";

// Footer "Thanh lịch tối giản" (design lab, owner 03/11/2026): brand and Zalo OA, three link groups (folded on phones),
// news sign-up; company details; copyright, social and payment, then the legal pages the law asks every shop to link.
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
			["Liên hệ", "/thong-tin/lien-he"],
		],
	},
	{
		title: "Chăm sóc khách hàng",
		links: [
			["Chính sách giao hàng", "/thong-tin/giao-hang"],
			["Đổi sản phẩm", "/thong-tin/doi-san-pham"],
			["Thanh toán", "/thong-tin/thanh-toan"],
			["Kiểm hàng khi nhận", "/thong-tin/kiem-hang"],
			["Giải quyết khiếu nại", "/thong-tin/khieu-nai"],
			["Bảo mật thông tin", "/thong-tin/bao-mat"],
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
			<div className="ff-top">
				<div className="ff-brand">
					<Link className="logo" href="/" aria-label="ELIMAZ — Trang chủ">
						ELIMAZ
					</Link>
					<p>Feel free to buy · Thoải mái mua sắm.</p>
					<div className="zoa">
						<b>Quan tâm Zalo OA ELIMAZ</b>
						<span>Nhận mẫu mới, mã ưu đãi và hỗ trợ đơn ngay trên Zalo.</span>
						<a
							className="btn btn-line sm"
							href={support.zalo}
							target="_blank"
							rel="noopener noreferrer"
						>
							Quan tâm
						</a>
					</div>
				</div>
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
				<div className="ff-news">
					<b>Nhận tin hàng mới</b>
					<NewsletterForm />
				</div>
			</div>
			<address className="ff-co footer-business">
				<span>
					<strong>{b.name ?? "Tên doanh nghiệp " + pending}</strong> · Mã số
					doanh nghiệp: {b.taxCode ?? pending}
					{b.registrationDate || b.registrationPlace
						? ` · Cấp ngày ${b.registrationDate ?? pending}${b.registrationPlace ? ` tại ${b.registrationPlace}` : ""}`
						: ""}
				</span>
				{b.legalRepresentative && (
					<span>Người đại diện: {b.legalRepresentative}</span>
				)}
				<span>Địa chỉ: {b.address ?? pending}</span>
				<span>
					<a href={support.zalo} target="_blank" rel="noopener noreferrer">
						{support.label}
					</a>{" "}
					{support.hours}
					{b.email && (
						<>
							{" · "}
							<a href={"mailto:" + b.email}>{b.email}</a>
						</>
					)}
				</span>
				{site.moitUrl && (
					<span className="moit">
						<a href={site.moitUrl} target="_blank" rel="noopener noreferrer">
							{/* The badge file online.gov.vn issues on registration, served from /public (their old hotlink is 404). */}
							<img
								src="/icons/da-thong-bao-bct.png"
								alt="Đã thông báo Bộ Công Thương"
								width={130}
								height={49}
							/>
						</a>
					</span>
				)}
			</address>
			<div className="ff-bot">
				<span>
					© 2017–{new Date().getFullYear()} ELIMAZ. Bảo lưu mọi quyền.
				</span>
				<nav className="soc" aria-label="Mạng xã hội ELIMAZ">
					{[...site.social, { label: "Zalo", href: support.zalo }].map(
						(s, i) => (
							<Fragment key={s.label}>
								{i > 0 && " · "}
								<a
									href={s.href}
									target="_blank"
									rel="noopener noreferrer"
									aria-label={s.label + " ELIMAZ"}
								>
									{s.label}
								</a>
							</Fragment>
						),
					)}
				</nav>
				<span>
					Chúng tôi chấp nhận:{" "}
					{acceptedPayments.map((p) => p.label).join(" · ")}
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
