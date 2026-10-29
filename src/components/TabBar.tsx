"use client";
import {
	ArrowRight,
	ChevronRight,
	Heart,
	House,
	LayoutGrid,
	ShoppingBag,
	Sparkles,
	Star,
	Tag,
	Truck,
	User,
	Zap,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { authRequest } from "../features/account/client";
import { useCart } from "../features/cart/store";
import {
	categoryTree,
	upcomingTopLevel,
} from "../features/catalog/category-tree";
import {
	type CollectionLink,
	collectionHref,
} from "../features/catalog/collections";
import type { Category } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { Dialog } from "./Dialog";
import { focusedPath } from "./FocusedChrome";
import Image from "./Photo";
import Link from "./SmartLink";

/** One icon per list the site fills by itself (phone menu). */
const collectionIcons = {
	moi: Sparkles,
	"danh-cho-ban": Star,
	"flash-sale": Zap,
	"sieu-uu-dai": Tag,
} as const;
/** Pages with their own bottom action bar (product "Thêm vào giỏ", checkout "Đặt hàng") hide the tab bar. */
const hiddenOn = (path: string) =>
	/^\/san-pham\/[^/]+/.test(path) ||
	focusedPath(path) ||
	path.startsWith("/ket-qua-dat-hang");

/**
 * Phone navigation (approved header option B): Trang chủ · Danh mục · Đơn hàng · Yêu thích · Giỏ hàng, always in
 * thumb reach. "Danh mục" opens the category menu. Hidden from 1000px, where the header carries these links.
 */
export function TabBar({
	categories,
	collections = [],
	upcoming = [],
	categoryImages = {},
	offers = false,
	accounts = true,
}: {
	categories: Category[];
	/** Lists the site fills by itself that have models now (Sản phẩm mới, Dành cho bạn, Siêu ưu đãi). */
	collections?: CollectionLink[];
	/** Categories created in Nhanh with nothing on sale yet ("Sắp ra mắt"). */
	upcoming?: Category[];
	categoryImages?: Record<string, { url: string; alt: string }>;
	offers?: boolean;
	/** Customer accounts enabled; when off the menu never asks for a session. */
	accounts?: boolean;
}) {
	const path = usePathname();
	const count = useCart().reduce((n, line) => n + line.quantity, 0);
	const [menu, setMenu] = useState(false),
		[account, setAccount] = useState<string | null | undefined>(undefined);
	useEffect(() => {
		if (!menu) return;
		if (!accounts) {
			setAccount(null);
			return;
		}
		// Asked once per page; reopening the menu on the same page does not ask again.
		if (account !== undefined) return;
		let live = true;
		authRequest<{ user?: { name?: string } } | null>("get-session")
			.then(
				(s) => live && setAccount(s?.user ? s.user.name || "Tài khoản" : null),
			)
			.catch(() => live && setAccount(null));
		return () => {
			live = false;
		};
	}, [menu, accounts, account]);
	// The menu sheet starts under the header (wordmark + search stay visible, as on every other screen). Its top
	// follows the header while the page behind moves; tapping the search closes the menu so the suggestions show.
	useEffect(() => {
		if (!menu) return;
		const root = document.documentElement;
		const header = document.querySelector(".site-header");
		const place = () =>
			root.style.setProperty(
				"--menu-top",
				`${Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0))}px`,
			);
		const search = (e: FocusEvent) => {
			if ((e.target as Element | null)?.closest?.(".header-search"))
				setMenu(false);
		};
		place();
		window.addEventListener("scroll", place, { passive: true });
		window.addEventListener("resize", place);
		document.addEventListener("focusin", search);
		return () => {
			window.removeEventListener("scroll", place);
			window.removeEventListener("resize", place);
			document.removeEventListener("focusin", search);
		};
	}, [menu]);
	// Signing in or out happens on another page: ask again after a navigation.
	useEffect(() => setAccount(undefined), [path]);
	if (hiddenOn(path)) return null;
	const shortcuts = offers ? [["Ưu đãi", "/uu-dai"]] : [];
	const current = (href: string) =>
		(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined;
	return (
		<nav className="tab-bar" aria-label="Điều hướng nhanh">
			<Link href="/" aria-current={current("/")}>
				<House aria-hidden="true" />
				Trang chủ
			</Link>
			<Dialog
				title="Danh mục"
				variant="menu"
				modal={false}
				open={menu}
				onOpenChange={setMenu}
				trigger={
					<button
						type="button"
						aria-current={
							path.startsWith("/danh-muc") || menu ? "page" : undefined
						}
					>
						<LayoutGrid aria-hidden="true" />
						Danh mục
					</button>
				}
			>
				<div className="menu-body">
					{collections.length > 0 && (
						<nav className="menu-collections" aria-label="Gợi ý mua sắm">
							{collections.map((c) => {
								const Icon = collectionIcons[c.key];
								return (
									<Link
										key={c.key}
										href={collectionHref(c.key)}
										onClick={() => setMenu(false)}
										data-sale={
											c.key === "flash-sale" || c.key === "sieu-uu-dai"
												? true
												: undefined
										}
									>
										<Icon aria-hidden="true" />
										{c.name}
									</Link>
								);
							})}
						</nav>
					)}
					{/* Approved 29/10: one row per top-level category (photo, name), its Nhanh sub-categories as chips right
					    under it, so every list is one tap away without opening anything. */}
					<nav className="menu-categories" aria-label="Danh mục sản phẩm">
						{categoryTree(categories, upcoming).map((c) => (
							<section key={c.id} className="menu-dept">
								<Link
									className="menu-dept-head"
									href={"/san-pham?categoryId=" + c.id}
									onClick={() => setMenu(false)}
								>
									<span className="menu-category-image">
										{categoryImages[c.id] ? (
											<Image
												src={categoryImages[c.id].url}
												alt=""
												fill
												sizes="56px"
											/>
										) : (
											<span aria-hidden="true">E</span>
										)}
									</span>
									<strong>{c.name}</strong>
									<ChevronRight aria-hidden="true" size={18} />
								</Link>
								{c.children.length > 0 && (
									<ul className="menu-dept-subs">
										{c.children.map((x) => (
											<li key={x.id}>
												{x.soon ? (
													<span className="is-soon">
														{x.name}
														<small>Sắp ra mắt</small>
													</span>
												) : (
													<Link
														href={"/san-pham?categoryId=" + x.id}
														onClick={() => setMenu(false)}
													>
														{x.name}
													</Link>
												)}
											</li>
										))}
									</ul>
								)}
							</section>
						))}
					</nav>
					{upcomingTopLevel(categories, upcoming).length > 0 && (
						<div className="menu-soon">
							<p className="kicker">SẮP RA MẮT</p>
							<ul>
								{upcomingTopLevel(categories, upcoming).map((c) => (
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
					{shortcuts.length > 0 && (
						<nav className="menu-shortcuts" aria-label="Khám phá ELIMAZ">
							{shortcuts.map(([name, url]) => (
								<Link key={name} href={url} onClick={() => setMenu(false)}>
									{name}
								</Link>
							))}
						</nav>
					)}
					<nav className="menu-support" aria-label="Hỗ trợ mua sắm">
						<Link href="/thong-tin/chon-kich-co" onClick={() => setMenu(false)}>
							Hướng dẫn chọn size
						</Link>
						<a href={support.zalo} target="_blank" rel="noopener noreferrer">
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
			<Link href="/tra-cuu" aria-current={current("/tra-cuu")}>
				<Truck aria-hidden="true" />
				Đơn hàng
			</Link>
			<Link href="/yeu-thich" aria-current={current("/yeu-thich")}>
				<Heart aria-hidden="true" />
				Yêu thích
			</Link>
			<Link href="/gio-hang" aria-current={current("/gio-hang")}>
				<ShoppingBag aria-hidden="true" />
				Giỏ hàng
				{count > 0 && <span className="tab-count">{count}</span>}
			</Link>
		</nav>
	);
}
