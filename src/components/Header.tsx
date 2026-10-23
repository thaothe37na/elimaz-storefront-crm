"use client";
import {
	ArrowRight,
	ChevronRight,
	Heart,
	Menu,
	Search,
	ShoppingBag,
	User,
} from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { authRequest } from "../features/account/client";
import { useCart } from "../features/cart/store";
import { departmentOf } from "../features/catalog/departments";
import type { Category } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { Dialog } from "./Dialog";
import { SearchField } from "./SearchField";
import { SearchPreview } from "./SearchPreview";
import Link from "./SmartLink";

// "Sản phẩm" is already newest first, so there is no separate "Hàng mới" entry (old /san-pham?sort=newest links still work).
const nav = [
	["Sản phẩm", "/san-pham"],
	["Danh mục", "/danh-muc"],
	["Bộ sưu tập", "/bo-suu-tap"],
];
export function Header({
	categories,
	upcoming = [],
	categoryImages = {},
	offers = false,
	accounts = true,
}: {
	categories: Category[];
	/** Categories created in Nhanh with nothing on sale yet ("Sắp ra mắt"). */
	upcoming?: Category[];
	categoryImages?: Record<string, { url: string; alt: string }>;
	offers?: boolean;
	/** Customer accounts enabled; when off the menu never asks for a session. */
	accounts?: boolean;
}) {
	const links = offers ? [...nav, ["Ưu đãi", "/uu-dai"]] : nav;
	const count = useCart().reduce((n, line) => n + line.quantity, 0);
	const [menu, setMenu] = useState(false),
		[search, setSearch] = useState(false),
		[query, setQuery] = useState(""),
		[account, setAccount] = useState<string | null | undefined>(undefined);
	const searchInput = useRef<HTMLInputElement>(null);
	const router = useRouter();
	const path = usePathname();
	// Main shopping pages are prefetched in full once the browser is idle, so the first menu tap is instant.
	useEffect(() => {
		const warm = () => {
			for (const href of ["/san-pham", "/danh-muc", "/bo-suu-tap", "/gio-hang"])
				router.prefetch(href);
		};
		const idle =
			window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1200));
		const id = idle(warm);
		return () => {
			if (window.cancelIdleCallback && typeof id === "number")
				window.cancelIdleCallback(id);
		};
	}, [router]);
	useEffect(() => {
		if (!menu) return;
		if (!accounts) {
			setAccount(null);
			return;
		}
		let live = true;
		authRequest<{ user?: { name?: string } } | null>("get-session")
			.then(
				(s) => live && setAccount(s?.user ? s.user.name || "Tài khoản" : null),
			)
			.catch(() => live && setAccount(null));
		return () => {
			live = false;
		};
	}, [menu, accounts]);
	function submit(close: () => void) {
		const q = query.trim();
		if (!q) return;
		close();
		router.push("/tim-kiem?q=" + encodeURIComponent(q));
	}
	return (
		<>
			<div className="announcement">ELIMAZ · THỜI TRANG CÔNG SỞ NỮ</div>
			<header className="site-header">
				<div className="header-inner">
					<Dialog
						title="Menu"
						variant="navigation"
						open={menu}
						onOpenChange={setMenu}
						trigger={
							<button
								className="icon-button mobile-menu-trigger"
								aria-label="Mở danh mục"
							>
								<Menu aria-hidden="true" />
							</button>
						}
					>
						<div className="menu-body">
							<form
								role="search"
								onSubmit={(e) => {
									e.preventDefault();
									submit(() => setMenu(false));
								}}
							>
								<SearchField
									label="Tìm sản phẩm trong danh mục"
									submitLabel="Tìm trong danh mục"
									value={query}
									onValueChange={setQuery}
								/>
							</form>
							<nav className="menu-shortcuts" aria-label="Khám phá ELIMAZ">
								{links
									.filter(([label]) => label !== "Sản phẩm")
									.map(([name, url]) => (
										<Link key={name} href={url} onClick={() => setMenu(false)}>
											{name}
										</Link>
									))}
							</nav>
							<nav className="menu-categories" aria-label="Danh mục sản phẩm">
								{categories.map((c) => (
									<Link
										key={c.id}
										href={"/san-pham?categoryId=" + c.id}
										onClick={() => setMenu(false)}
									>
										<div className="menu-category-image">
											{categoryImages[c.id] ? (
												<Image
													src={categoryImages[c.id].url}
													alt=""
													fill
													sizes="88px"
												/>
											) : (
												<span aria-hidden="true">ELIMAZ</span>
											)}
										</div>
										<div>
											<strong>{c.name}</strong>
											<span>
												{departmentOf(c.name)?.note ?? "Khám phá sản phẩm"}
											</span>
										</div>
										<ChevronRight aria-hidden="true" size={18} />
									</Link>
								))}
							</nav>
							{upcoming.length > 0 && (
								<div className="menu-soon">
									<p className="kicker">SẮP RA MẮT</p>
									<ul>
										{upcoming.map((c) => (
											<li key={c.id}>{c.name}</li>
										))}
									</ul>
								</div>
							)}
							<Link
								href="/san-pham"
								className="button secondary menu-all"
								onClick={() => setMenu(false)}
							>
								Xem tất cả sản phẩm <ArrowRight size={17} />
							</Link>
							<nav className="menu-support" aria-label="Hỗ trợ mua sắm">
								<Link href="/tra-cuu" onClick={() => setMenu(false)}>
									Tra cứu đơn hàng
								</Link>
								<Link href="/yeu-thich" onClick={() => setMenu(false)}>
									Sản phẩm yêu thích
								</Link>
								<Link
									href="/thong-tin/chon-kich-co"
									onClick={() => setMenu(false)}
								>
									Hướng dẫn chọn size
								</Link>
								<a
									href={support.zalo}
									target="_blank"
									rel="noopener noreferrer"
								>
									Tư vấn qua Zalo
								</a>
							</nav>
							{/* Accounts off: no sign-in prompt that only leads to the "coming soon" notice. */}
							{accounts && (
								<div className="menu-account">
									<User aria-hidden="true" />
									<div>
										<strong>{account ? account : "Chào bạn đến ELIMAZ"}</strong>
										<Link
											className="text-link"
											href={account ? "/tai-khoan" : "/tai-khoan/dang-nhap"}
											onClick={() => setMenu(false)}
										>
											{account ? "Xem tài khoản" : "Đăng nhập / tạo tài khoản"}
										</Link>
									</div>
								</div>
							)}
						</div>
					</Dialog>
					<Link className="wordmark" href="/" aria-label="ELIMAZ — Trang chủ">
						ELIMAZ
					</Link>
					<nav className="desktop-nav" aria-label="Điều hướng chính">
						{links.map(([name, url]) => (
							<Link
								key={name}
								href={url}
								aria-current={path.startsWith(url) ? "page" : undefined}
							>
								{name}
							</Link>
						))}
					</nav>
					<div className="header-actions">
						<Link
							className="icon-button"
							href="/tai-khoan"
							aria-label="Tài khoản"
						>
							<User aria-hidden="true" />
						</Link>
						<div className="desktop-search">
							<Dialog
								title="Tìm kiếm"
								variant="search"
								open={search}
								onOpenChange={setSearch}
								trigger={
									<button
										className="icon-button"
										aria-label="Tìm kiếm sản phẩm"
									>
										<Search aria-hidden="true" />
									</button>
								}
							>
								<div className="search-sheet">
									<form
										role="search"
										onSubmit={(e) => {
											e.preventDefault();
											submit(() => setSearch(false));
										}}
									>
										<SearchField
											label="Tìm sản phẩm"
											submitLabel="Xem kết quả"
											value={query}
											onValueChange={setQuery}
											inputRef={searchInput}
										/>
									</form>
									<SearchPreview
										query={query}
										categories={categories}
										onQuery={(q) => {
											setQuery(q);
											searchInput.current?.focus();
										}}
										onNavigate={() => setSearch(false)}
									/>
								</div>
							</Dialog>
							<Link href="/tra-cuu">Tra cứu đơn</Link>
							<Link
								className="icon-button"
								href="/yeu-thich"
								aria-label="Yêu thích"
							>
								<Heart aria-hidden="true" />
							</Link>
						</div>
						<Link
							href="/gio-hang"
							className="icon-button header-cart"
							aria-label="Giỏ hàng"
						>
							<ShoppingBag aria-hidden="true" />
							{count > 0 && <span className="cart-count">{count}</span>}
						</Link>
					</div>
				</div>
			</header>
		</>
	);
}
