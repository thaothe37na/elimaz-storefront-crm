"use client";
import { Heart, ShoppingBag, Truck } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCart } from "../features/cart/store";
import type { Category } from "../features/commerce/contracts";
import { SearchField } from "./SearchField";
import { SearchPreview } from "./SearchPreview";
import Link from "./SmartLink";

// "Sản phẩm" is already newest first, so there is no separate "Hàng mới" entry (old /san-pham?sort=newest links still work).
const nav = [
	["Sản phẩm", "/san-pham"],
	["Danh mục", "/danh-muc"],
	["Bộ sưu tập", "/bo-suu-tap"],
];
/**
 * Approved header (2026-10-23): wordmark · wide search · "Đơn hàng" with its label · heart · bag, the three menu
 * links on a second row. Phones show the wordmark and the search only; the TabBar carries the rest.
 */
export function Header({
	categories,
	offers = false,
}: {
	categories: Category[];
	offers?: boolean;
}) {
	const links = offers ? [...nav, ["Ưu đãi", "/uu-dai"]] : nav;
	const count = useCart().reduce((n, line) => n + line.quantity, 0);
	const [query, setQuery] = useState(""),
		[open, setOpen] = useState(false);
	const box = useRef<HTMLFormElement>(null),
		input = useRef<HTMLInputElement>(null);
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
	// A new page closes the suggestions.
	useEffect(() => {
		setOpen(false);
	}, [path]);
	return (
		<>
			<div className="announcement">ELIMAZ · THỜI TRANG CÔNG SỞ NỮ</div>
			<header className="site-header">
				<div className="header-inner">
					<Link className="wordmark" href="/" aria-label="ELIMAZ — Trang chủ">
						ELIMAZ
					</Link>
					<form
						ref={box}
						role="search"
						aria-label="Tìm sản phẩm"
						className="header-search"
						onSubmit={(e) => {
							e.preventDefault();
							const q = query.trim();
							if (!q) return;
							setOpen(false);
							input.current?.blur();
							router.push("/tim-kiem?q=" + encodeURIComponent(q));
						}}
						onFocus={() => setOpen(true)}
						onBlur={(e) => {
							if (!box.current?.contains(e.relatedTarget as Node | null))
								setOpen(false);
						}}
						onKeyDown={(e) => {
							if (e.key === "Escape") {
								setOpen(false);
								input.current?.blur();
							}
						}}
					>
						<SearchField
							label="Tìm sản phẩm"
							value={query}
							onValueChange={setQuery}
							inputRef={input}
						/>
						{open && (
							<div className="header-search-panel">
								<SearchPreview
									query={query}
									categories={categories}
									onQuery={(q) => {
										setQuery(q);
										input.current?.focus();
									}}
									onNavigate={() => setOpen(false)}
								/>
							</div>
						)}
					</form>
					<div className="header-actions">
						<Link href="/tra-cuu" className="header-orders">
							<Truck aria-hidden="true" />
							Đơn hàng
						</Link>
						<Link
							className="icon-button"
							href="/yeu-thich"
							aria-label="Yêu thích"
						>
							<Heart aria-hidden="true" />
						</Link>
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
			</header>
		</>
	);
}
