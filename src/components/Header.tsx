"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCart } from "../features/cart/store";
import { categoryScope, categoryTree } from "../features/catalog/category-tree";
import {
	type CollectionLink,
	collectionHref,
} from "../features/catalog/collections";
import type { Category } from "../features/commerce/contracts";
import { rememberSearch } from "../features/search/recent";
import { FocusedHeader, focusedPath, rememberBrowse } from "./FocusedChrome";
import { Icon } from "./lab/Icon";
import { Price } from "./lab/Price";
import { useWide } from "./lab/useWide";
import Image from "./Photo";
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
const catHref = (id: string) =>
	"/san-pham?categoryId=" + encodeURIComponent(id);
/**
 * Laptop menu row (lab "Thanh lịch tối giản"): the lists the site fills by itself (only those with models), then
 * the shop's top-level categories, then "Ưu đãi" in red. Pointing at a category opens its panel under the header (all
 * categories · its sub-categories · its four newest models); a click on the name opens the category, the chevron (or
 * Enter/Space on it) opens the panel without a mouse. When the entries outgrow the row, the last ones move into
 * "Thêm", so the row never scrolls and nothing is hidden.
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
		// A hover still waiting to open (the pointer rests on the band after a chevron click) must not reopen what
		// Escape or a click outside just closed.
		const away = (e: PointerEvent) => {
			if (nav.current?.contains(e.target as Node)) return;
			clearTimeout(timer.current);
			setOpen(null);
		};
		const escape = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			clearTimeout(timer.current);
			setOpen(null);
		};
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
			href: catHref(c.id),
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
	// "Ưu đãi" stays on the row (after "Thêm") when the row is short; only categories and lists move into "Thêm".
	const pinLast = entries.at(-1)?.kind === "offers";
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
			const kept = pinLast ? (widths.pop() ?? 0) + gap : 0;
			let used = more + kept,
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
	}, [labels, pinLast]);
	const shown = entries.slice(0, fit);
	const pinned = pinLast && fit < entries.length ? entries.at(-1) : undefined;
	const extra = entries.slice(fit, pinned ? -1 : undefined);
	const panel =
		open === "more"
			? null
			: entries.find((e) => e.kind === "category" && e.key === open);
	const hover = (key: string | null) => ({
		onMouseEnter: () => later(key, HOVER_OPEN_MS),
	});
	const kids = (node: ReturnType<typeof categoryTree>[number]) =>
		node.children.map((c) =>
			c.soon ? (
				<span key={c.id} className="soon">
					{c.name} <small>Sắp ra mắt</small>
				</span>
			) : (
				<Link
					key={c.id}
					href={catHref(c.id)}
					aria-current={
						onList && current?.categoryId === c.id ? "page" : undefined
					}
				>
					{c.name}
				</Link>
			),
		);
	return (
		<div
			className="fnav-wrap"
			ref={nav}
			onMouseLeave={() => later(null, HOVER_CLOSE_MS)}
			onMouseEnter={() => clearTimeout(timer.current)}
		>
			<nav className="nav fnav" aria-label="Điều hướng chính" ref={row}>
				{shown.map((e) =>
					e.kind === "category" ? (
						<span
							key={e.key}
							className={"nv desktop-nav-item" + (e.current ? " on" : "")}
							{...hover(e.key)}
						>
							<Link href={e.href} aria-current={e.current ? "page" : undefined}>
								{e.name}
							</Link>
							<button
								type="button"
								className="nv-b"
								aria-label={"Mở danh mục " + e.name}
								aria-expanded={open === e.key}
								aria-controls="desktop-nav-panel"
								onClick={() => {
									clearTimeout(timer.current);
									setOpen(open === e.key ? null : e.key);
								}}
							>
								<Icon name="down" />
							</button>
						</span>
					) : (
						<Link
							key={e.key}
							href={e.href}
							className={
								(e.kind === "offers" ? "salelink" : "") +
								(e.current ? " on" : "")
							}
							aria-current={e.current ? "page" : undefined}
							{...hover(null)}
						>
							{e.name}
						</Link>
					),
				)}
				{extra.length > 0 && (
					<span className="nv nv-more" {...hover("more")}>
						<button
							type="button"
							aria-expanded={open === "more"}
							aria-controls="desktop-nav-panel"
							onClick={() => setOpen(open === "more" ? null : "more")}
						>
							Thêm
							<Icon name="down" />
						</button>
					</span>
				)}
				{pinned && (
					<Link
						href={pinned.href}
						className={"salelink" + (pinned.current ? " on" : "")}
						aria-current={pinned.current ? "page" : undefined}
						{...hover(null)}
					>
						{pinned.name}
					</Link>
				)}
			</nav>
			{/* Invisible copy of every entry plus "Thêm", for measuring what fits. */}
			<div
				className="nav fnav nav-measure"
				aria-hidden="true"
				inert
				ref={measure}
			>
				{entries.map((e) =>
					e.kind === "category" ? (
						<span key={e.key} className="nv">
							<span className="mlink">{e.name}</span>
							<span className="nv-b">
								<Icon name="down" />
							</span>
						</span>
					) : (
						<span key={e.key} className="mlink">
							{e.name}
						</span>
					),
				)}
				<span className="nv nv-more">
					<span className="mlink">
						Thêm
						<Icon name="down" />
					</span>
				</span>
			</div>
			{open === "more" && (
				<div className="mega" id="desktop-nav-panel">
					<div className="mega-in mega-more">
						{extra.map((e) => (
							<div key={e.key} className="mega-links">
								<span className="eyebrow">{e.name}</span>
								<Link href={e.href} className="all">
									{e.kind === "category" ? "Tất cả " + e.name : e.name}
								</Link>
								{e.kind === "category" && kids(e.node)}
							</div>
						))}
					</div>
				</div>
			)}
			{panel && panel.kind === "category" && (
				<div className="mega" id="desktop-nav-panel">
					<div className="mega-in">
						<div className="mega-cats">
							<span className="eyebrow">Danh mục</span>
							{tree.map((c) => (
								<button
									key={c.id}
									type="button"
									className={c.id === panel.key ? "on" : ""}
									onClick={() => setOpen(c.id)}
									onMouseEnter={() => later(c.id, HOVER_OPEN_MS)}
								>
									{c.name}
								</button>
							))}
						</div>
						<div className="mega-links">
							<span className="eyebrow">{panel.name}</span>
							<Link href={panel.href} className="all">
								Tất cả {panel.name}
							</Link>
							{kids(panel.node)}
						</div>
						{(previews[panel.key] ?? []).length > 0 && (
							<div className="mega-new">
								<span className="eyebrow">Mới về</span>
								<div>
									{(previews[panel.key] ?? []).map((p) => (
										<Link
											key={p.slug}
											href={"/san-pham/" + p.slug}
											className="mn"
										>
											<span className="th">
												{p.image && (
													<Image src={p.image} alt="" fill sizes="140px" />
												)}
											</span>
											<b>{p.name}</b>
											<span>
												<Price price={p.price} sale={p.salePrice} />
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
/** Pages that show the outlined search field under the phone header (lab "Thanh lịch tối giản", owner 03/11). */
const phoneSearchOn = (path: string) =>
	path === "/" ||
	path === "/san-pham" ||
	path === "/danh-muc" ||
	path.startsWith("/yeu-thich") ||
	path.startsWith("/uu-dai");
/** Opens the category menu, which lives with the TabBar so there is one menu for every page. */
export const openPhoneMenu = () =>
	window.dispatchEvent(new Event("elimaz:menu"));
/**
 * Header "Thanh lịch tối giản" (design lab, owner 03/11/2026): a calm top bar (laptops add "Tra cứu đơn hàng"),
 * then a white header with the wordmark in the middle. Laptops: "TÌM KIẾM" on the left opens a search band under the
 * header; heart and bag on the right, the menu row underneath. Phones: menu · wordmark · search · bag in 56 px and
 * an outlined search field under the header on browsing pages; the search opens full screen. The TabBar carries the
 * rest.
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
	/** A photo per category (the category's image, else its newest photographed model), for the search panel. */
	categoryImages?: Record<string, { url: string; alt: string }>;
	/** Search hints from what sells now (features/catalog/search-keywords.ts). */
	keywords?: string[];
	/** Categories created with nothing on sale yet. */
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
	const input = useRef<HTMLInputElement>(null),
		layer = useRef<HTMLDivElement>(null);
	const wide = useWide();
	const router = useRouter();
	const path = usePathname();
	// Laptops: the open search panel never runs past the bottom of the screen — its top is measured each time it opens
	// (top bar, header and scroll vary), and the panel is at most the rest of the screen (lab-adapt --srch-top).
	// Measured before the first paint (layout effect) so the field does not appear in one place and jump to the header
	// box a frame later (owner 05/11 "bấm vào ô search giật một phát").
	useLayoutEffect(() => {
		const el = layer.current;
		if (!open || !el) return;
		const fit = () => {
			el.style.setProperty(
				"--srch-top",
				`${Math.round(el.getBoundingClientRect().top) + 16}px`,
			);
			// Owner 05/11: on laptops the shopper types in the header's own search box — the panel's field is laid
			// exactly over it (its place is measured here), so there is one search box, not a second one inside.
			const box = document
				.querySelector(".hdr .srch-btn")
				?.getBoundingClientRect();
			if (box) {
				el.style.setProperty("--sb-x", `${Math.round(box.left)}px`);
				el.style.setProperty("--sb-y", `${Math.round(box.top)}px`);
				el.style.setProperty("--sb-w", `${Math.round(box.width)}px`);
				el.style.setProperty("--sb-h", `${Math.round(box.height)}px`);
			}
		};
		fit();
		window.addEventListener("resize", fit);
		return () => window.removeEventListener("resize", fit);
	}, [open]);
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
	useEffect(() => {
		if (!open) return;
		input.current?.focus();
		const away = (e: PointerEvent) => {
			const t = e.target as Element | null;
			if (
				!layer.current?.contains(t) &&
				!t?.closest?.("[aria-controls='site-search']")
			)
				setOpen(false);
		};
		document.addEventListener("pointerdown", away);
		return () => document.removeEventListener("pointerdown", away);
	}, [open]);
	// A new page closes the suggestions; shopping pages are remembered for the cart's back link.
	useEffect(() => {
		setOpen(false);
		rememberBrowse(path);
	}, [path]);
	if (focusedPath(path))
		return (
			<FocusedHeader
				checkout={path.startsWith("/dat-hang")}
				flash={path.startsWith("/dat-hang/flash/")}
			/>
		);
	const hintText = keywords[hint] ?? "";
	// Owner 06/11 (mockup "sửa lỗi rà soát"): hints come from product names, so "Tìm Sơ mi…" — lower the first letter
	// after "Tìm".
	const hintAfterTim =
		hintText.charAt(0).toLocaleLowerCase("vi") + hintText.slice(1);
	const searchHint = hintText
		? "Tìm " + hintAfterTim + "…"
		: "Tìm sơ mi, set bộ, váy công sở…";
	// The lab's top bar: three short promises (topBarLines); payment and the tagline stay in the footer.
	const top = announcements;
	const panel = (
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
	);
	const field = (big: boolean) => (
		// A div, not a label: it holds the clear button too. Pressing anywhere on the box still puts the cursor in it.
		<div
			className={"srch-field" + (big ? " big2" : "")}
			onPointerDown={(e) => {
				if ((e.target as Element).closest("input, button")) return;
				e.preventDefault();
				input.current?.focus();
			}}
		>
			<Icon name="search" />
			<input
				ref={input}
				type="search"
				name="q"
				aria-label="Tìm sản phẩm"
				// 07/11 audit G1-19: one wording everywhere (there were three).
				placeholder={searchHint}
				value={query}
				maxLength={100}
				autoComplete="off"
				enterKeyHint="search"
				onChange={(e) => setQuery(e.target.value)}
			/>
			{/* Owner 05/11: once something is typed, a small grey round × empties the field and keeps the cursor in it. */}
			{query && (
				<button
					type="button"
					className="srch-clear"
					aria-label="Xóa nội dung tìm kiếm"
					onPointerDown={(e) => e.preventDefault()}
					onClick={() => {
						setQuery("");
						input.current?.focus();
					}}
				>
					<Icon name="x" />
				</button>
			)}
		</div>
	);
	const close = (
		<button
			type="button"
			className="tap"
			aria-label="Đóng tìm kiếm"
			onClick={() => setOpen(false)}
		>
			<Icon name={wide ? "x" : "back"} />
		</button>
	);
	const form = (
		<form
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
			onKeyDown={(e) => {
				if (e.key === "Escape") setOpen(false);
			}}
		>
			{wide ? (
				<div className="srch-bar">
					{field(true)}
					{close}
				</div>
			) : (
				<div className="ps-h">
					{close}
					{field(false)}
				</div>
			)}
			<div
				className={(wide ? "" : "ps-b ") + "header-search-panel"}
				// Safari (iPhone, Mac) does not focus a tapped button or link; keeping focus in the field during the
				// press lets the keyword chips and product links work there too.
				onMouseDown={(e) => e.preventDefault()}
			>
				{panel}
			</div>
		</form>
	);
	return (
		<>
			<div className="topwrap">
				{top.length > 0 && (
					<section
						className="top announcement ann-run"
						aria-label="Thông tin mua sắm"
					>
						{/* Owner 05/11 ("dòng chạy ở trên cùng liên tục", approved on the taupe band): the promises scroll in a
						    loop. Screen readers read the list once; the moving copies are hidden from
						    them. It stops on hover or keyboard focus, and stands still for "reduce motion". */}
						<ul className="sr-only">
							{top.map((text) => (
								<li key={text}>{text}</li>
							))}
						</ul>
						<div className="ann-track" aria-hidden="true">
							{[0, 1].map((copy) => (
								<div className="ann-copy" key={copy}>
									{[0, 1, 2].flatMap((round) =>
										top.map((text, i) => (
											<span className="ann-i" key={`${round}-${text}`}>
												<Icon
													name={(["truck", "swap", "shield"] as const)[i % 3]}
												/>
												{text}
											</span>
										)),
									)}
								</div>
							))}
						</div>
					</section>
				)}
				<Link href="/tra-cuu" className="top-link">
					<Icon name="truck" /> Tra cứu đơn hàng
				</Link>
			</div>
			<header className="hdr site-header" data-search={open || undefined}>
				<div className="hdr-row">
					<div className="left">
						<button
							type="button"
							className="tap menu-b"
							aria-label="Mở danh mục"
							onClick={openPhoneMenu}
						>
							<Icon name="menu" />
						</button>
						<button
							type="button"
							className="srch-btn header-search-open"
							aria-expanded={open}
							aria-controls="site-search"
							onClick={() => setOpen(!open)}
						>
							<Icon name="search" />
							<span>Tìm kiếm</span>
							{/* Laptops show a hint like a real search field (owner 05/11); screen readers keep "Tìm kiếm". */}
							<small className="srch-hint" aria-hidden="true">
								{searchHint}
							</small>
						</button>
					</div>
					<Link className="logo" href="/" aria-label="ELIMAZ — Trang chủ">
						ELIMAZ
					</Link>
					<div className="right header-actions">
						<button
							type="button"
							className="tap srch-ico header-search-icon"
							aria-label="Tìm kiếm"
							aria-expanded={open}
							aria-controls="site-search"
							onClick={() => setOpen(true)}
						>
							<Icon name="search" />
						</button>
						<Link
							className="tap heart-h"
							href="/yeu-thich"
							aria-label="Yêu thích"
						>
							<Icon name="heart" />
						</Link>
						<Link
							href="/gio-hang"
							className="tap header-cart"
							aria-label="Giỏ hàng"
						>
							<Icon name="bag" />
							{count > 0 && <span className="badge cart-count">{count}</span>}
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
				{open && wide && (
					<div className="srch search-layer" id="site-search" ref={layer}>
						{form}
					</div>
				)}
			</header>
			{/* Laptop search (owner 04/11): the panel is as wide as the header's content and the page behind is dimmed;
			    a click anywhere outside it closes it. */}
			{open && wide && <div className="search-scrim" aria-hidden="true" />}
			{open && !wide && (
				<div className="psrch search-layer" id="site-search" ref={layer}>
					{form}
				</div>
			)}
			{phoneSearchOn(path) && (
				<div className="search-top phone-search">
					<button
						type="button"
						className="search-m"
						aria-controls="site-search"
						aria-expanded={open}
						onClick={() => setOpen(true)}
					>
						<Icon name="search" />
						<span>
							{hintText
								? "Tìm " + hintAfterTim + "…"
								: "Tìm sơ mi, set bộ, đầm…"}
						</span>
					</button>
				</div>
			)}
		</>
	);
}
