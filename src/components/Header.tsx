"use client";
import { ChevronDown, Heart, ShoppingBag, Truck } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useCart } from "../features/cart/store";
import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import {
	type CollectionLink,
	collectionHref,
} from "../features/catalog/collections";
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
 * Desktop menu row (boss's list 29/10): the lists the site fills by itself (Sản phẩm mới, Dành cho bạn, Siêu ưu đãi —
 * only those with models), then Nhanh's top-level categories. A category with sub-categories in Nhanh (Áo nữ → Sơ mi
 * nữ, Polo) is a button that opens them in a panel under the band, by click or Enter, never by hover only.
 */
function DesktopNav({
	categories,
	upcoming = [],
	collections,
	offers,
	current,
}: {
	categories: Category[];
	/** Categories with nothing on sale yet: shown under their parent as "Sắp ra mắt". */
	upcoming?: Category[];
	collections: CollectionLink[];
	offers: boolean;
	/** The open list or category from the URL; null while the URL is not known yet (Suspense fallback). */
	current: { collection: string | null; categoryId: string | null } | null;
}) {
	const [open, setOpen] = useState<string | null>(null);
	const nav = useRef<HTMLDivElement>(null);
	const path = usePathname();
	useEffect(() => setOpen(null), [path, current?.categoryId]);
	useEffect(() => {
		if (!open) return;
		const away = (e: PointerEvent) => {
			if (!nav.current?.contains(e.target as Node)) setOpen(null);
		};
		const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
		document.addEventListener("pointerdown", away);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", away);
			document.removeEventListener("keydown", escape);
		};
	}, [open]);
	const onList = current && path === "/san-pham";
	const tree = categoryTree(categories, upcoming);
	const panel = tree.find((c) => c.id === open);
	return (
		<div className="desktop-nav-wrap" ref={nav}>
			<nav className="desktop-nav" aria-label="Điều hướng chính">
				{collections.map((c) => (
					<Link
						key={c.key}
						href={collectionHref(c.key)}
						aria-current={
							onList && current.collection === c.key ? "page" : undefined
						}
					>
						{c.name}
					</Link>
				))}
				{tree.map((c) => {
					const here =
						onList &&
						!!current.categoryId &&
						categoryScope(categories, c.id).has(current.categoryId);
					return c.children.length ? (
						<button
							key={c.id}
							type="button"
							aria-expanded={open === c.id}
							aria-controls="desktop-nav-panel"
							data-current={here || undefined}
							onClick={() => setOpen(open === c.id ? null : c.id)}
						>
							{c.name}
							<ChevronDown aria-hidden="true" />
						</button>
					) : (
						<Link
							key={c.id}
							href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
							aria-current={here ? "page" : undefined}
						>
							{c.name}
						</Link>
					);
				})}
				{offers && (
					<Link
						href="/uu-dai"
						aria-current={path.startsWith("/uu-dai") ? "page" : undefined}
					>
						Ưu đãi
					</Link>
				)}
			</nav>
			{panel && (
				<div className="desktop-nav-panel" id="desktop-nav-panel">
					<Link href={"/san-pham?categoryId=" + encodeURIComponent(panel.id)}>
						Tất cả {panel.name}
					</Link>
					{panel.children.map((c) =>
						c.soon ? (
							<span key={c.id} className="is-soon">
								{c.name}
								<small>Sắp ra mắt</small>
							</span>
						) : (
							<Link
								key={c.id}
								href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
								aria-current={
									onList && current.categoryId === c.id ? "page" : undefined
								}
							>
								{c.name}
							</Link>
						),
					)}
				</div>
			)}
		</div>
	);
}
function CurrentDesktopNav(
	props: Omit<Parameters<typeof DesktopNav>[0], "current">,
) {
	const search = useSearchParams();
	return (
		<DesktopNav
			{...props}
			current={{
				collection: search.get("collection"),
				categoryId: search.get("categoryId"),
			}}
		/>
	);
}
/**
 * Approved header (2026-10-23): wordmark · wide search · "Đơn hàng" with its label · heart · bag, the three menu
 * links on a second row. Phones show the wordmark, the search and the bag beside it (owner 28/10: product pages hide
 * the TabBar, so the bag must stay pinned with the search); the TabBar carries the rest.
 */
export function Header({
	categories,
	upcoming = [],
	collections = [],
	offers = false,
	announcements = [],
}: {
	categories: Category[];
	/** Categories created in Nhanh with nothing on sale yet. */
	upcoming?: Category[];
	/** Lists the site fills by itself that have models now (features/catalog/collections.ts). */
	collections?: CollectionLink[];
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
						<DesktopNav
							categories={categories}
							upcoming={upcoming}
							collections={collections}
							offers={offers}
							current={null}
						/>
					}
				>
					<CurrentDesktopNav
						categories={categories}
						upcoming={upcoming}
						collections={collections}
						offers={offers}
					/>
				</Suspense>
			</header>
		</>
	);
}
