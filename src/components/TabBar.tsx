"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
import { Dialog } from "./Dialog";
import { Icon } from "./lab/Icon";
import { focusedPath } from "./FocusedChrome";
import Image from "./Photo";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";

/** One icon per list the site fills by itself (menu), as in the lab. */
const collectionIcons = {
	moi: "spark",
	"danh-cho-ban": "star",
	"flash-sale": "clock",
	"sieu-uu-dai": "gift",
} as const;
/** Pages with their own bottom action bar (product "Thêm vào giỏ", checkout "Đặt hàng") hide the tab bar. */
const hiddenOn = (path: string) =>
	/^\/san-pham\/[^/]+/.test(path) ||
	focusedPath(path) ||
	path.startsWith("/ket-qua-dat-hang");

/**
 * Phone navigation (lab "Thanh lịch tối giản"): Trang chủ · Danh mục · Đơn hàng · Yêu thích · Giỏ hàng, always in
 * thumb reach. "Danh mục" (and the header's menu button, on every page) opens the category menu, a drawer from the
 * left. Hidden from 760px, where the header carries these links.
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
	/** Categories created in the CRM with nothing on sale yet ("Sắp ra mắt"). */
	upcoming?: Category[];
	categoryImages?: Record<string, { url: string; alt: string }>;
	offers?: boolean;
	/** Customer accounts enabled; when off the menu never asks for a session. */
	accounts?: boolean;
}) {
	const support = useSupport();
	const path = usePathname();
	const count = useCart().reduce((n, line) => n + line.quantity, 0);
	// The button that opened the menu (tab bar or header) gets the focus back when it closes.
	const opener = useRef<HTMLElement | null>(null);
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
	// The header's menu button (every page, the product page too) opens the same menu.
	useEffect(() => {
		const show = () => {
			opener.current = document.activeElement as HTMLElement | null;
			setMenu(true);
		};
		window.addEventListener("elimaz:menu", show);
		return () => window.removeEventListener("elimaz:menu", show);
	}, []);
	useEffect(() => setMenu(false), [path]);
	// Signing in or out happens on another page: ask again after a navigation.
	useEffect(() => setAccount(undefined), [path]);
	const current = (href: string) =>
		(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined;
	const close = () => setMenu(false);
	const soonTop = upcomingTopLevel(categories, upcoming);
	// Lab "Thanh lịch tối giản" menu drawer (from the left): lists, categories with their sub-categories as chips,
	// what is coming, all products, help links and the account.
	return (
		<>
			<Dialog
				title="Danh mục"
				variant="menu"
				open={menu}
				onOpenChange={setMenu}
				returnFocusRef={opener}
			>
				{collections.length > 0 && (
					<nav className="mshort menu-collections" aria-label="Gợi ý mua sắm">
						{collections.map((c) => (
							<Link
								key={c.key}
								href={collectionHref(c.key)}
								onClick={close}
								className={
									c.key === "flash-sale" || c.key === "sieu-uu-dai"
										? "sale"
										: ""
								}
							>
								<Icon name={collectionIcons[c.key]} />
								<span>{c.name}</span>
							</Link>
						))}
					</nav>
				)}
				<nav className="mdeps menu-categories" aria-label="Danh mục sản phẩm">
					{categoryTree(categories, upcoming).map((c) => (
						<section key={c.id} className="mdept">
							<Link
								className="mdep"
								href={"/san-pham?categoryId=" + c.id}
								onClick={close}
							>
								<span className="th menu-category-image">
									{categoryImages[c.id] && (
										<Image
											src={categoryImages[c.id].url}
											alt=""
											fill
											sizes="56px"
										/>
									)}
								</span>
								<span>
									<b>{c.name}</b>
								</span>
								<Icon name="right" />
							</Link>
							{c.children.length > 0 && (
								<div className="msubs">
									{c.children.map((x) =>
										x.soon ? (
											<span key={x.id} className="chip soon">
												{x.name} <small>Sắp ra mắt</small>
											</span>
										) : (
											<Link
												key={x.id}
												className="chip"
												href={"/san-pham?categoryId=" + x.id}
												onClick={close}
											>
												{x.name}
											</Link>
										),
									)}
								</div>
							)}
						</section>
					))}
				</nav>
				{soonTop.length > 0 && (
					<div className="msoon">
						<span className="eyebrow">Sắp ra mắt</span>
						{soonTop.map((c) => (
							<span key={c.id}>{c.name}</span>
						))}
					</div>
				)}
				<Link href="/san-pham" className="btn btn-line wide" onClick={close}>
					Xem tất cả sản phẩm <Icon name="arrow" />
				</Link>
				<div className="mlinks">
					{offers && (
						<Link href="/uu-dai" className="sale" onClick={close}>
							Ưu đãi
						</Link>
					)}
					<Link href="/thong-tin/chon-kich-co" onClick={close}>
						Hướng dẫn chọn size
					</Link>
					<a href={support.zalo} target="_blank" rel="noopener noreferrer">
						Tư vấn qua Zalo
					</a>
				</div>
				{/* Accounts off: no sign-in prompt that only leads to the "coming soon" notice. */}
				{accounts && (
					<Link
						className="macc"
						href={account ? "/tai-khoan" : "/tai-khoan/dang-nhap"}
						onClick={close}
					>
						<Icon name="user" />
						<span>
							<b>{account ? account : "Chào bạn đến ELIMAZ"}</b>
							<small>
								{account ? "Xem tài khoản" : "Đăng nhập / tạo tài khoản"}
							</small>
						</span>
						<Icon name="right" />
					</Link>
				)}
			</Dialog>
			{!hiddenOn(path) && (
				<nav className="shop-tabs t5 tab-bar" aria-label="Điều hướng nhanh">
					<Link
						href="/"
						aria-current={current("/")}
						className={current("/") ? "on" : ""}
					>
						<Icon name="home" />
						Trang chủ
					</Link>
					<button
						type="button"
						className={path.startsWith("/danh-muc") || menu ? "on" : ""}
						aria-current={
							path.startsWith("/danh-muc") || menu ? "page" : undefined
						}
						aria-haspopup="dialog"
						onClick={(e) => {
							opener.current = e.currentTarget;
							setMenu(true);
						}}
					>
						<Icon name="grid" />
						Danh mục
					</button>
					<Link
						href="/tra-cuu"
						aria-current={current("/tra-cuu")}
						className={current("/tra-cuu") ? "on" : ""}
					>
						<Icon name="truck" />
						Đơn hàng
					</Link>
					<Link
						href="/yeu-thich"
						aria-current={current("/yeu-thich")}
						className={current("/yeu-thich") ? "on" : ""}
					>
						<Icon name="heart" />
						Yêu thích
					</Link>
					<Link
						href="/gio-hang"
						aria-current={current("/gio-hang")}
						className={current("/gio-hang") ? "on" : ""}
					>
						<Icon name="bag" />
						{count > 0 && <span className="badge tab-count">{count}</span>}
						Giỏ hàng
					</Link>
				</nav>
			)}
		</>
	);
}
