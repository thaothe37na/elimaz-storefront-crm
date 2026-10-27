"use client";
import { Heart, ShoppingBag, Truck } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useCart } from "../features/cart/store";
import type { Category } from "../features/commerce/contracts";
import { searchSuggestions } from "../features/content/config";
import { BrandLogo } from "./BrandLogo";
import { FocusedHeader, focusedPath, rememberBrowse } from "./FocusedChrome";
import { SearchField } from "./SearchField";
import { SearchPreview } from "./SearchPreview";
import Link from "./SmartLink";

// router.prefetch's "full" kind (PrefetchKind.FULL); the enum itself is not exported from a public entry point.
const FULL_PREFETCH = { kind: "full" } as unknown as Parameters<
	ReturnType<typeof useRouter>["prefetch"]
>[1];
/**
 * Desktop menu row, SHEIN-style (owner 28/10): every category is one click away instead of behind "Danh mục".
 * "Tất cả" is the whole catalogue (newest first); the row scrolls sideways if the categories ever outgrow it.
 */
function DesktopNav({
	categories,
	offers,
}: {
	categories: Category[];
	offers: boolean;
}) {
	const path = usePathname();
	const categoryId = useSearchParams().get("categoryId");
	const links: [string, string, boolean][] = [
		["Tất cả", "/san-pham", path === "/san-pham" && !categoryId],
		...categories.map(
			(c) =>
				[
					c.name,
					"/san-pham?categoryId=" + encodeURIComponent(c.id),
					path === "/san-pham" && categoryId === c.id,
				] as [string, string, boolean],
		),
		["Bộ sưu tập", "/bo-suu-tap", path.startsWith("/bo-suu-tap")],
		...(offers
			? [
					["Ưu đãi", "/uu-dai", path.startsWith("/uu-dai")] as [
						string,
						string,
						boolean,
					],
				]
			: []),
	];
	return (
		<nav className="desktop-nav" aria-label="Điều hướng chính">
			{links.map(([name, url, current]) => (
				<Link key={url} href={url} aria-current={current ? "page" : undefined}>
					{name}
				</Link>
			))}
		</nav>
	);
}
/**
 * Approved header (2026-10-23): wordmark · wide search · "Đơn hàng" with its label · heart · bag, the three menu
 * links on a second row. Phones show the wordmark, the search and the bag beside it (owner 28/10: product pages hide
 * the TabBar, so the bag must stay pinned with the search); the TabBar carries the rest.
 */
export function Header({
	categories,
	offers = false,
	announcements = [],
}: {
	categories: Category[];
	offers?: boolean;
	announcements?: string[];
}) {
	const count = useCart().reduce((n, line) => n + line.quantity, 0);
	const [query, setQuery] = useState(""),
		[open, setOpen] = useState(false),
		// The empty field shows one suggested keyword at a time; submitting it empty searches that keyword.
		[hint, setHint] = useState(0);
	const box = useRef<HTMLFormElement>(null),
		input = useRef<HTMLInputElement>(null);
	const router = useRouter();
	const path = usePathname();
	// The pages shoppers open most (home, all products, cart) are prefetched in full once the browser is idle, once
	// per visit: a plain router.prefetch() stops at loading.tsx for these per-request pages. Other links prefetch on
	// touch/hover (SmartLink). Re-running this after every navigation re-downloaded whole pages on phone data.
	useEffect(() => {
		const warm = () => {
			for (const href of ["/", "/san-pham", "/gio-hang"])
				router.prefetch(href, FULL_PREFETCH);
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
		if (open || query || matchMedia("(prefers-reduced-motion: reduce)").matches)
			return;
		const timer = setInterval(
			() => setHint((i) => (i + 1) % searchSuggestions.length),
			4000,
		);
		return () => clearInterval(timer);
	}, [open, query]);
	// A new page closes the suggestions; shopping pages are remembered for the cart's back link.
	useEffect(() => {
		setOpen(false);
		rememberBrowse(path);
	}, [path]);
	if (focusedPath(path))
		return <FocusedHeader checkout={path.startsWith("/dat-hang")} />;
	return (
		<>
			{announcements.length > 0 && (
				<section className="announcement" aria-label="Thông tin mua sắm">
					{/* Four copies run left as one loop (-25% = one copy), wide enough to fill any screen without a gap. */}
					<div className="announcement-track">
						{[0, 1, 2, 3].map((copy) => (
							<ul
								key={copy}
								className="announcement-list"
								aria-hidden={copy > 0 || undefined}
							>
								{announcements.map((text) => (
									<li key={text}>{text}</li>
								))}
							</ul>
						))}
					</div>
				</section>
			)}
			<header className="site-header">
				<div className="header-inner">
					{/* The spoken name keeps the visible wordmark and tagline (WCAG 2.5.3 label in name). */}
					<Link
						className="wordmark"
						href="/"
						aria-label="ELIMAZ Feel free to buy — Trang chủ"
					>
						<BrandLogo tagline />
					</Link>
					<form
						ref={box}
						role="search"
						aria-label="Tìm sản phẩm"
						className="header-search"
						onSubmit={(e) => {
							e.preventDefault();
							const q = query.trim() || searchSuggestions[hint];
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
							placeholder={searchSuggestions[hint]}
						/>
						{open && (
							<div
								className="header-search-panel"
								// Safari (iPhone, Mac) does not focus a tapped button or link, so the search box blurs with
								// nothing focused inside the form and the panel closed before the tap landed. Keeping focus on
								// the box during the press lets the keyword chips and product links work there too.
								onMouseDown={(e) => e.preventDefault()}
							>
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
					<Link
						href="/gio-hang"
						className="icon-button header-cart header-cart-phone"
						aria-label="Giỏ hàng"
					>
						<ShoppingBag aria-hidden="true" />
						{count > 0 && <span className="cart-count">{count}</span>}
					</Link>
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
				{/* useSearchParams needs a Suspense boundary; the fallback is the same row without the current marker. */}
				<Suspense
					fallback={
						<nav className="desktop-nav" aria-label="Điều hướng chính">
							<Link href="/san-pham">Tất cả</Link>
							{categories.map((c) => (
								<Link
									key={c.id}
									href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
								>
									{c.name}
								</Link>
							))}
							<Link href="/bo-suu-tap">Bộ sưu tập</Link>
							{offers && <Link href="/uu-dai">Ưu đãi</Link>}
						</nav>
					}
				>
					<DesktopNav categories={categories} offers={offers} />
				</Suspense>
			</header>
		</>
	);
}
