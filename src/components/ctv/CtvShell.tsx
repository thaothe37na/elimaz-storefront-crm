import type { ReactNode } from "react";
import Link from "../SmartLink";
import { CtvTabInView } from "./CtvTabInView";

export const CTV_TABS = [
	["", "Tổng quan"],
	["lien-ket", "Link"],
	["don", "Đơn"],
	["thanh-toan", "Thanh toán"],
	["thong-ke", "Thống kê"],
] as const;

/** Phones: back link, title, then the tabs. From 1000px the tabs are the side menu, with "Tài khoản" on top of it. */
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
		<div
			className={
				"narrow2 " +
				(tabs ? "wide2 account-layout ctv-shell" : "ctv-shell ctv-solo")
			}
		>
			<header className="ctv-head">
				<Link className="ctv-back" href="/tai-khoan">
					‹ Tài khoản
				</Link>
				<span className="eyebrow">Cộng tác viên</span>
				<h1 className="h-disp">{title}</h1>
			</header>
			{tabs && (
				<nav className="accnav account-nav" aria-label="Cộng tác viên">
					<span className="eyebrow ctv-nav-h" aria-hidden="true">
						Cộng tác viên
					</span>
					<Link className="ctv-nav-back" href="/tai-khoan">
						Tài khoản
					</Link>
					{CTV_TABS.map(([path, name]) => (
						<Link
							key={path}
							href={path ? `/tai-khoan/ctv/${path}` : "/tai-khoan/ctv"}
							aria-current={tab === path ? "page" : undefined}
						>
							{name}
						</Link>
					))}
					<CtvTabInView tab={tab} />
				</nav>
			)}
			<section className="account-content">{children}</section>
		</div>
	);
}

/** A short state word; `ok` done, `warn` on its way, `mute` does not count. */
export function CtvChip({
	tone = "",
	children,
	testId,
}: {
	tone?: "" | "ok" | "warn" | "mute";
	children: ReactNode;
	testId?: string;
}) {
	return (
		<span
			className={"ctv-chip" + (tone && ` ctv-chip-${tone}`)}
			data-testid={testId}
		>
			{children}
		</span>
	);
}

export function CtvNotice({ children }: { children: ReactNode }) {
	return (
		<p className="ferr field-error" role="alert">
			{children}
		</p>
	);
}
