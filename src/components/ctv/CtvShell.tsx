import type { ReactNode } from "react";
import Link from "../SmartLink";

export const CTV_TABS = [
	["", "Tổng quan"],
	["lien-ket", "Link"],
	["don", "Đơn"],
	["thanh-toan", "Thanh toán"],
	["thong-ke", "Thống kê"],
] as const;

export function CtvShell({
	tab,
	title,
	tabs = true,
	children,
}: {
	tab: string;
	title: string;
	tabs?: boolean;
	children: ReactNode;
}) {
	return (
		<div className="narrow2 wide2 account-layout ctv-shell">
			<nav className="accnav account-nav" aria-label="Cộng tác viên">
				{tabs &&
					CTV_TABS.map(([path, name]) => (
						<Link
							key={path}
							href={path ? `/tai-khoan/ctv/${path}` : "/tai-khoan/ctv"}
							aria-current={tab === path ? "page" : undefined}
						>
							{name}
						</Link>
					))}
			</nav>
			<section className="account-content">
				<Link className="ctv-back" href="/tai-khoan">
					‹ Tài khoản
				</Link>
				<span className="eyebrow">ELIMAZ · Cộng tác viên</span>
				<h1 className="h-disp">{title}</h1>
				{children}
			</section>
		</div>
	);
}

export function CtvNotice({ children }: { children: ReactNode }) {
	return (
		<p className="ferr field-error" role="alert">
			{children}
		</p>
	);
}
