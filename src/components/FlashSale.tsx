"use client";
// Flash sale blocks from the CRM (Task 217; mockup Task 216 direction A, chốt 27/11): the home block right after the
// banner frame, the flash sale page, and the shared pieces (title, clock, card with the "Đã bán x/y" bar). Only shown
// when the server passes `on` (COMMERCE_SOURCE=crm and FLASH_SALE_ENABLED); otherwise nothing renders.
import { useRef } from "react";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import {
	clockParts,
	type FlashItem,
	type FlashPhase,
	type FlashSale,
	type FlashState,
	openTime,
	percent,
	phaseOf,
	shortName,
	useFlashState,
} from "../features/flash/client";
import { money } from "../features/format/money";
import { Icon } from "./lab/Icon";
import Image from "./Photo";
import Link from "./SmartLink";
import { WishlistButton } from "./WishlistButton";

const BOLT_PATH =
	"M14.2 1.8 4.6 13.4c-.3.4 0 .9.5.9h5.4l-1.7 7.6c-.1.6.6.9 1 .4l9.6-11.6c.3-.4 0-.9-.5-.9h-5.4l1.7-7.6c.1-.6-.6-.9-1-.4Z";
export function Bolt() {
	return (
		<span className="hfs-bolt" aria-hidden="true">
			<svg viewBox="0 0 24 24">
				<path d={BOLT_PATH} fill="currentColor" />
			</svg>
		</span>
	);
}

/** The approved strip clock (owner 05/11): a label, whole days written out, then hh:mm:ss in dark cells. */
export function FlashClock({
	label,
	target,
	now,
}: {
	label: string;
	target: string;
	now: number;
}) {
	const { days, cells } = clockParts(target, now);
	return (
		<div
			className="hfs-clock"
			role="timer"
			aria-live="off"
			aria-label={`${label} ${days ? days + " ngày " : ""}${cells.join(":")}`}
		>
			<span className="hfs-cl">{label}</span>
			{days > 0 && (
				<span className="hfs-days" aria-hidden="true">
					{days} ngày
				</span>
			)}
			<FlashCells cells={cells} />
		</div>
	);
}
export function FlashCells({ cells }: { cells: string[] }) {
	return (
		<span className="hfs-cells" aria-hidden="true">
			{cells.map((n, i) => (
				<span key={i}>
					{i > 0 && <i>:</i>}
					<b>{n}</b>
				</span>
			))}
		</span>
	);
}

/** Which slots-left line a piece shows (mockup: "Đã bán x/y", "Sắp hết · còn n", "Hết suất", "n suất"). */
export function isLow(it: FlashItem) {
	return (
		!it.soldOut &&
		it.remaining > 0 &&
		(it.remaining <= 3 || it.remaining <= it.quantity * 0.1)
	);
}
function SoldLine({ it, phase }: { it: FlashItem; phase: FlashPhase }) {
	if (phase === "ended") return null;
	if (phase === "upcoming")
		return (
			<div className="fs-sold">
				<span className="fs-lab">
					<b>{it.quantity} suất</b>
				</span>
			</div>
		);
	const sold = it.quantity - it.remaining;
	return (
		<div className="fs-sold">
			<div className="fs-bar" aria-hidden="true">
				<i style={{ width: `${Math.round((sold / it.quantity) * 100)}%` }} />
			</div>
			<span className="fs-lab">
				{it.soldOut ? (
					<b>Hết suất</b>
				) : isLow(it) ? (
					`Sắp hết · còn ${it.remaining}`
				) : (
					<>
						Đã bán{" "}
						<b>
							{sold}/{it.quantity}
						</b>
					</>
				)}
			</span>
		</div>
	);
}

type Piece = { item: FlashItem; product: PublicProduct; color: string };
/** Each sale item with its product (from the catalogue copy); items whose product did not load are left out. */
function usePieces(items: FlashItem[]) {
	const { items: products, status } = useProducts(
		items.map((i) => i.variantId),
	);
	const pieces: Piece[] = [];
	for (const item of items) {
		const product = products.find((p) =>
			p.variants.some((v) => v.id === item.variantId),
		);
		const variant = product?.variants.find((v) => v.id === item.variantId);
		if (product && variant)
			pieces.push({ item, product, color: variant.color });
	}
	return { pieces, status };
}
const hrefOf = (p: Piece) =>
	`/san-pham/${p.product.slug}?mau=${encodeURIComponent(p.color)}`;
const photoOf = (p: Piece) =>
	p.product.galleryByColor[p.color]?.[0] ??
	Object.values(p.product.galleryByColor).find((g) => g.length)?.[0];

/** The real product card (style A) with the flash price, "−n%", the slots bar; no quick add, no colour dots (QĐ6). */
export function FlashCard({
	piece,
	phase,
	className = "",
}: {
	piece: Piece;
	phase: FlashPhase;
	className?: string;
}) {
	const { item, product } = piece;
	const out = phase === "running" && item.soldOut;
	const photo = photoOf(piece);
	const href = hrefOf(piece);
	return (
		<article
			className={
				"pc product-card fs-card flash-card" +
				(out ? " is-out" : "") +
				(phase === "running" && isLow(item) ? " is-low" : "") +
				(phase === "ended" ? " is-ended" : "") +
				(className ? " " + className : "")
			}
		>
			<div className="im">
				<Link href={href} className="product-picture" aria-label={product.name}>
					{photo ? (
						<Image
							src={photo.url}
							alt={photo.alt}
							fill
							sizes="(min-width:760px) 20vw, 44vw"
						/>
					) : (
						<span className="noimg no-image">
							<b>ELIMAZ</b>
							Ảnh sản phẩm đang được bổ sung
						</span>
					)}
				</Link>
				{phase !== "ended" && <span className="tagd">−{percent(item)}%</span>}
				{out && <span className="fs-out-tag">Hết suất</span>}
				<WishlistButton
					slug={product.slug}
					variantId={item.variantId}
					name={product.name}
					className="heart tap card-wishlist"
				/>
			</div>
			<h3 className="nm">
				<Link href={href}>{product.name}</Link>
			</h3>
			<div className="pr">
				{phase === "ended" ? (
					<span className="money">{money(item.regularPrice)}</span>
				) : (
					<>
						<span className="money">{money(item.salePrice)}</span>{" "}
						<s className="was">{money(item.regularPrice)}</s>
					</>
				)}
			</div>
			<SoldLine it={item} phase={phase} />
		</article>
	);
}

/** Laptops only: the deepest discount, two columns wide ("Sản phẩm nổi bật"). */
function FeatureCard({
	piece,
	phase,
	sale,
	now,
}: {
	piece: Piece;
	phase: FlashPhase;
	sale: FlashSale;
	now: number;
}) {
	const { item, product } = piece;
	const photo = photoOf(piece);
	const ended = phase === "ended";
	return (
		<article className={"fs-feat" + (ended ? " is-ended" : "")}>
			<div className="ph">
				{photo && <Image src={photo.url} alt={photo.alt} fill sizes="20vw" />}
				{!ended && <span className="tagd">−{percent(item)}%</span>}
			</div>
			<div className="in">
				{!ended && <span className="fs-tag">Giảm sâu nhất</span>}
				<h3>{product.name}</h3>
				<div className="fs-fp">
					<span className="money">
						{money(ended ? item.regularPrice : item.salePrice)}
					</span>
					{!ended && <s className="was">{money(item.regularPrice)}</s>}
				</div>
				{!ended && (
					<span className="fs-save">
						Tiết kiệm {money(item.regularPrice - item.salePrice)}
					</span>
				)}
				<SoldLine it={item} phase={phase} />
				{!ended && (
					<p className="fs-lim">
						Mỗi khách tối đa {item.perCustomerLimit} suất
					</p>
				)}
				{phase === "upcoming" ? (
					<button className="btn btn-buy" type="button" disabled>
						Mở bán lúc {openTime(sale.startsAt, now).split(" ")[0]}
					</button>
				) : ended || item.soldOut ? (
					<Link className="btn btn-line" href={hrefOf(piece)}>
						Xem sản phẩm
					</Link>
				) : (
					<Link className="btn btn-buy" href={hrefOf(piece)}>
						Mua ngay
					</Link>
				)}
			</div>
		</article>
	);
}

function Title({
	sale,
	best,
	as: H = "h2",
	id,
}: {
	sale?: FlashSale;
	best: number;
	as?: "h1" | "h2";
	id?: string;
}) {
	const name = sale ? shortName(sale.name) : "";
	return (
		<H className="hfs-t" id={id}>
			<Bolt />
			<em>Flash sale</em>
			{name && (
				<>
					<span className="hfs-dot" aria-hidden="true" />
					<span className="hfs-pn">{name}</span>
				</>
			)}
			{best > 0 && <span className="hfs-chip">−{best}%</span>}
		</H>
	);
}

/** One limit for every item ("Mỗi khách 1 suất mỗi món"), or none when the items differ (each card says its own). */
function limitText(items: FlashItem[]) {
	const limits = new Set(items.map((i) => i.perCustomerLimit));
	return limits.size === 1
		? `Mỗi khách ${[...limits][0]} suất mỗi món`
		: "Số suất mỗi khách theo từng món";
}

const PAUSED_HOME =
	"Flash sale đang tạm ngưng, ELIMAZ đang kết nối lại. Các sản phẩm khác vẫn đặt hàng bình thường.";
export function PausedNote({ text = PAUSED_HOME }: { text?: string }) {
	return (
		<div className="fs-note flash-paused" role="status">
			<Icon name="info" />
			<span>{text}</span>
		</div>
	);
}

/**
 * The sale the home block shows: the running one, else the next one. The sale shown when the page opened stays on
 * screen as "Đã kết thúc" when it ends while the shopper looks (behaviour 8); a reload no longer shows it.
 */
function useShownSale(state: FlashState | null | "off", now: number) {
	const last = useRef<FlashSale | null>(null);
	if (!state || state === "off" || state.paused) return last.current;
	const live = state.sales.filter((s) => now < Date.parse(s.endsAt));
	const pick =
		live.find((s) => phaseOf(s, now) === "running") ??
		[...live].sort(
			(a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
		)[0];
	if (pick) last.current = pick;
	else if (last.current && phaseOf(last.current, now) !== "ended")
		// Closed early by the shop: shown as ended too.
		last.current = { ...last.current, endsAt: new Date(now).toISOString() };
	return last.current;
}

/** Home: the flash sale block right after the banner frame (mockup 216 "home-*"). */
export function HomeFlashSale() {
	const { state, now } = useFlashState();
	const sale = useShownSale(state, now);
	const { pieces } = usePieces(sale?.items ?? []);
	if (!state || state === "off") return null;
	if (state.paused)
		return (
			<section
				className="sec wrapx fs-home flash-home"
				aria-labelledby="flash-home-h"
			>
				<div className="fs-box">
					<div className="fs-h">
						<Title best={0} id="flash-home-h" />
						<span className="fs-state">Tạm ngưng</span>
					</div>
					<PausedNote />
				</div>
			</section>
		);
	if (!sale || !pieces.length) return null;
	const phase = phaseOf(sale, now);
	const best = Math.max(...pieces.map((p) => percent(p.item)));
	// The deepest discount leads (feature card on laptops, first card elsewhere).
	const ordered = [...pieces].sort((a, b) => percent(b.item) - percent(a.item));
	const lead = ordered[0];
	const right =
		phase === "running" ? (
			<FlashClock label="Kết thúc sau" target={sale.endsAt} now={now} />
		) : phase === "upcoming" ? (
			<FlashClock label="Bắt đầu sau" target={sale.startsAt} now={now} />
		) : (
			<span className="fs-state">Đã kết thúc</span>
		);
	const rule =
		phase === "ended"
			? "Đợt đã kết thúc. Giá dưới đây là giá thường."
			: phase === "upcoming"
				? `Mở bán lúc ${openTime(sale.startsAt, now)} · ${limitText(sale.items).replace("Mỗi khách", "Mỗi khách tối đa")}`
				: `${limitText(sale.items)} · Mua ngay, không qua giỏ`;
	return (
		<section
			className="sec wrapx fs-home flash-home"
			aria-labelledby="flash-home-h"
		>
			<div className="fs-box">
				<div className="fs-h">
					<Title
						sale={sale}
						best={phase === "ended" ? 0 : best}
						id="flash-home-h"
					/>
					{right}
					<Link className="hfs-all" href="/flash-sale">
						Xem tất cả{pieces.length > 4 ? ` (${pieces.length})` : ""}{" "}
						<Icon name="arrow" />
					</Link>
				</div>
				<p className="fs-rule">{rule}</p>
				<div className="fs-row">
					<FeatureCard piece={lead} phase={phase} sale={sale} now={now} />
					{ordered.map((p, i) => (
						<FlashCard
							key={p.item.id}
							piece={p}
							phase={phase}
							className={i === 0 ? "fs-dup" : ""}
						/>
					))}
				</div>
			</div>
		</section>
	);
}

/** /flash-sale ("Xem tất cả"): every piece of the running sale, then the next sale if one is scheduled. No filters. */
export function FlashSalePage() {
	const { state, now } = useFlashState();
	const sales =
		state && state !== "off" && !state.paused
			? state.sales.filter((s) => now < Date.parse(s.endsAt))
			: [];
	const current =
		sales.find((s) => phaseOf(s, now) === "running") ??
		[...sales].sort(
			(a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
		)[0];
	const next = sales
		.filter((s) => s !== current && phaseOf(s, now) === "upcoming")
		.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
	const { pieces, status } = usePieces(current?.items ?? []);
	const { pieces: nextPieces } = usePieces(next?.items ?? []);
	const phase = current ? phaseOf(current, now) : "ended";
	const best = pieces.length
		? Math.max(...pieces.map((p) => percent(p.item)))
		: 0;
	return (
		<div className="wrapx fs-page flash-page">
			<nav className="crumbs" aria-label="Đường dẫn">
				<Link href="/">Trang chủ</Link> / <span>Flash sale</span>
			</nav>
			<header className="fs-page-h">
				<h1 className="h-disp">
					<Bolt />
					<em>Flash sale</em>
					{current && shortName(current.name)
						? ` ${shortName(current.name)}`
						: ""}
				</h1>
				{best > 0 && <span className="hfs-chip">−{best}%</span>}
				{current &&
					(phase === "running" ? (
						<FlashClock
							label="Kết thúc sau"
							target={current.endsAt}
							now={now}
						/>
					) : (
						<FlashClock
							label="Bắt đầu sau"
							target={current.startsAt}
							now={now}
						/>
					))}
				{current && (
					<p className="fs-rule">
						{pieces.length} món ·{" "}
						{limitText(current.items).replace("Mỗi khách", "Mỗi khách tối đa")}{" "}
						· Mua ngay, không qua giỏ hàng
					</p>
				)}
			</header>
			{state && state !== "off" && state.paused ? (
				<PausedNote />
			) : !state ? (
				<p className="muted" role="status">
					Đang tải flash sale…
				</p>
			) : !current ? (
				<div className="fs-note" role="status">
					<Icon name="info" />
					<span>
						Hiện chưa có đợt flash sale.{" "}
						<Link className="lnk" href="/san-pham">
							Xem sản phẩm khác
						</Link>
					</span>
				</div>
			) : (
				<>
					{status === "loading" && !pieces.length && (
						<p className="muted" role="status">
							Đang tải sản phẩm…
						</p>
					)}
					<div className="fs-grid">
						{pieces.map((p) => (
							<FlashCard key={p.item.id} piece={p} phase={phase} />
						))}
					</div>
				</>
			)}
			{next && nextPieces.length > 0 && (
				<>
					<h2 className="fs-sub">
						Sắp diễn ra · {openTime(next.startsAt, now)}
					</h2>
					<div className="fs-grid fs-next">
						{nextPieces.map((p) => (
							<FlashCard key={p.item.id} piece={p} phase="upcoming" />
						))}
					</div>
				</>
			)}
		</div>
	);
}
