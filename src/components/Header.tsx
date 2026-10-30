"use client";
import { ChevronDown, Heart, ShoppingBag, Truck } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCart } from "../features/cart/store";
import { rememberSearch } from "../features/search/recent";
import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import {
	type CollectionLink,
	collectionHref,
} from "../features/catalog/collections";
import type { Category } from "../features/commerce/contracts";
import { BrandLogo } from "./BrandLogo";
import { FocusedHeader, focusedPath, rememberBrowse } from "./FocusedChrome";
import Image from "./Photo";
import { money } from "./ProductCard";
import { SearchField } from "./SearchField";
import { SearchPreview } from "./SearchPreview";
import Link from "./SmartLink";

// router.prefetch's "full" kind (PrefetchKind.FULL); the enum itself is not exported from a public entry point.
const FULL_PREFETCH = { kind: "full" } as unknown as Parameters<
	ReturnType<typeof useRouter>["prefetch"]
>[1];
/** A product shown in a category's menu panel ("Mới về"). */
export type MenuProduct = {
	slug: string;
	name: string;
	image?: string;
	price: number;
	salePrice?: number;
};
type NavEntry =
	| { kind: "list"; key: string; name: string; href: string; current: boolean }
	| {
			kind: "category";
			key: string;
			name: string;
			href: string;
			current: boolean;
			node: ReturnType<typeof categoryTree>[number];
	  }
	| {
			kind: "offers";
			key: string;
			name: string;
			href: string;
			current: boolean;
	  };
const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 180;
/**
 * Desktop menu row (boss's list 29/10): the lists the site fills by itself (only those with models), then Nhanh's
 * top-level categories. Owner 29/10 ("rê chuột vào là phải show ra", after SHEIN): pointing at a category opens a panel
 * under the band with its sub-categories and its four newest models; a click on the name opens the category, the
 * chevron (or Enter/Space on it) opens the panel without a mouse. When the entries outgrow the row, the last ones move
 * into "Thêm", so the row never scrolls and nothing is hidden.
 */
function DesktopNav({
	categories,
	upcoming = [],
	collections,
	offers,
	previews = {},
	current,
}: {
	categories: Category[];
	/** Categories with nothing on sale yet: shown under their parent as "Sắp ra mắt". */
	upcoming?: Category[];
	collections: CollectionLink[];
	offers: boolean;
	/** Newest models per top-level category, for its panel. */
	previews?: Record<string, MenuProduct[]>;
	/** The open list or category from the URL; null while the URL is not known yet (Suspense fallback). */
	current: { collection: string | null; categoryId: string | null } | null;
}) {
	const [open, setOpen] = useState<string | null>(null);
	const [fit, setFit] = useState<number>(Number.POSITIVE_INFINITY);
	const nav = useRef<HTMLDivElement>(null);
	const row = useRef<HTMLElement>(null);
	const measure = useRef<HTMLDivElement>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const path = usePathname();
	const later = (next: string | null, ms: number) => {
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setOpen(next), ms);
	};
	useEffect(() => () => clearTimeout(timer.current), []);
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
	const onList = !!current && path === "/san-pham";
	const tree = categoryTree(categories, upcoming);
	const entries: NavEntry[] = [
		...collections.map((c) => ({
			kind: "list" as const,
			key: "list:" + c.key,
			name: c.name,
			href: collectionHref(c.key),
			current: onList && current?.collection === c.key,
		})),
		...tree.map((c) => ({
			kind: "category" as const,
			key: c.id,
			name: c.name,
			href: "/san-pham?categoryId=" + encodeURIComponent(c.id),
			current:
				onList &&
				!!current?.categoryId &&
				categoryScope(categories, c.id).has(current.categoryId),
			node: c,
		})),
		...(offers
			? [
					{
						kind: "offers" as const,
						key: "offers",
						name: "Ưu đãi",
						href: "/uu-dai",
						current: path.startsWith("/uu-dai"),
					},
				]
			: []),
	];
	const labels = entries.map((e) => e.key + e.name).join("|");
	// How many entries fit the row; the rest go under "Thêm". Measured on an invisible copy of the row.
	useLayoutEffect(() => {
		const bar = row.current,
			copy = measure.current;
		if (!bar || !copy) return;
		const calc = () => {
			const cs = getComputedStyle(bar);
			const room =
				bar.clientWidth -
				parseFloat(cs.paddingLeft) -
				parseFloat(cs.paddingRight);
			const gap = parseFloat(cs.columnGap) || 0;
			const widths = [...copy.children].map(
				(e) => e.getBoundingClientRect().width,
			);
			const more = widths.pop() ?? 0;
			const all = widths.reduce((sum, w, i) => sum + w + (i ? gap : 0), 0);
			if (all <= room) return setFit(widths.length);
			let used = more,
				k = 0;
			for (const w of widths) {
				if (used + gap + w > room) break;
				used += gap + w;
				k++;
			}
			setFit(k);
		};
		calc();
		const watch = new ResizeObserver(calc);
		watch.observe(bar);
		return () => watch.disconnect();
	}, [labels]);
	const shown = entries.slice(0, fit);
	const extra = entries.slice(fit);
	const panel =
		open === "more"
			? null
			: entries.find((e) => e.kind === "category" && e.key === open);
	const hover = (key: string | null) => ({
		onMouseEnter: () => later(key, HOVER_OPEN_MS),
	});
	return (
		<div
			className="desktop-nav-wrap"
			ref={nav}
			onMouseLeave={() => later(null, HOVER_CLOSE_MS)}
			onMouseEnter={() => clearTimeout(timer.current)}
		>
			<nav className="desktop-nav" aria-label="Điều hướng chính" ref={row}>
				{shown.map((e) =>
					e.kind === "category" ? (
						<span
							key={e.key}
							className="desktop-nav-item"
							data-current={e.current || undefined}
							data-open={open === e.key || undefined}
							{...hover(e.key)}
						>
							<Link href={e.href} aria-current={e.current ? "page" : undefined}>
								{e.name}
							</Link>
							<button
								type="button"
								aria-label={"Mở danh mục " + e.name}
								aria-expanded={open === e.key}
								aria-controls="desktop-nav-panel"
								onClick={() => setOpen(open === e.key ? null : e.key)}
							>
								<ChevronDown aria-hidden="true" />
							</button>
						</span>
					) : (
						<Link
							key={e.key}
							href={e.href}
							aria-current={e.current ? "page" : undefined}
							{...hover(null)}
						>
							{e.name}
						</Link>
					),
				)}
				{extra.length > 0 && (
					<button
						type="button"
						className="desktop-nav-more"
						aria-expanded={open === "more"}
						aria-controls="desktop-nav-panel"
						onClick={() => setOpen(open === "more" ? null : "more")}
						{...hover("more")}
					>
						Thêm
						<ChevronDown aria-hidden="true" />
					</button>
				)}
			</nav>
			{/* Invisible copy of every entry plus "Thêm", for measuring what fits. */}
			<div
				className="desktop-nav desktop-nav-measure"
				aria-hidden="true"
				ref={measure}
			>
				{entries.map((e) => (
					<span key={e.key} className="desktop-nav-item">
						<span>{e.name}</span>
						{e.kind === "category" && <ChevronDown />}
					</span>
				))}
				<span className="desktop-nav-item">
					<span>Thêm</span>
					<ChevronDown />
				</span>
			</div>
			{open === "more" && (
				<div className="desktop-nav-panel is-more" id="desktop-nav-panel">
					{extra.map((e) => (
						<div key={e.key} className="desktop-nav-more-group">
							<Link href={e.href}>{e.name}</Link>
							{e.kind === "category" &&
								e.node.children.map((c) =>
									c.soon ? (
										<span key={c.id} className="is-soon">
											{c.name}
											<small>Sắp ra mắt</small>
										</span>
									) : (
										<Link
											key={c.id}
											href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
										>
											{c.name}
										</Link>
									),
								)}
						</div>
					))}
				</div>
			)}
			{panel && panel.kind === "category" && (
				<div className="desktop-nav-panel" id="desktop-nav-panel">
					<div className="desktop-nav-panel-inner">
						<div className="desktop-nav-subs">
							<p className="kicker">{panel.name}</p>
							<Link href={panel.href} className="desktop-nav-all">
								Tất cả {panel.name}
							</Link>
							{panel.node.children.map((c) =>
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
											onList && current?.categoryId === c.id
												? "page"
												: undefined
										}
									>
										{c.name}
									</Link>
								),
							)}
						</div>
						{(previews[panel.key] ?? []).length > 0 && (
							<div className="desktop-nav-new">
								<p className="kicker">Mới về</p>
								<div>
									{(previews[panel.key] ?? []).map((p) => (
										<Link key={p.slug} href={"/san-pham/" + p.slug}>
											<span className="desktop-nav-photo">
												{p.image && (
													<Image src={p.image} alt="" fill sizes="140px" />
												)}
											</span>
											<span className="desktop-nav-name">{p.name}</span>
											<span
												className={
													"desktop-nav-price" + (p.salePrice ? " is-sale" : "")
												}
											>
												{money(p.salePrice ?? p.price)}
												{p.salePrice !== undefined && <s>{money(p.price)}</s>}
											</span>
										</Link>
									))}
								</div>
							</div>
						)}
					</div>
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
	categoryImages = {},
	keywords = [],
	upcoming = [],
	previews = {},
	collections = [],
	offers = false,
	announcements = [],
}: {
	categories: Category[];
	/** A photo per category (Nhanh image, else its newest photographed model), for the search panel. */
	categoryImages?: Record<string, { url: string; alt: string }>;
	/** Search hints from what sells now (features/catalog/search-keywords.ts). */
	keywords?: string[];
	/** Categories created in Nhanh with nothing on sale yet. */
	upcoming?: Category[];
	/** Newest models per top-level category, for the desktop menu panel. */
	previews?: Record<string, MenuProduct[]>;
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
			() => setHint((i) => (i + 1) % Math.max(keywords.length, 1)),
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
							const q = query.trim() || keywords[hint] || "";
							if (!q) return;
							rememberSearch(q);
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
							placeholder={keywords[hint] ?? "Tìm sản phẩm"}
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
									categoryImages={categoryImages}
									keywords={keywords}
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
							previews={previews}
							collections={collections}
							offers={offers}
							current={null}
						/>
					}
				>
					<CurrentDesktopNav
						categories={categories}
						upcoming={upcoming}
						previews={previews}
						collections={collections}
						offers={offers}
					/>
				</Suspense>
			</header>
		</>
	);
}
