"use client";
import * as Primitive from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { type CSSProperties, useRef, useState } from "react";
import { dropdownBelow } from "../features/ui/anchor";
import { track } from "../features/analytics/track";
import { addToCart, buyNowAll, cartWriteMessage } from "../features/cart/store";
import { sortSizes } from "../features/catalog/sizes";
import { colorLabel } from "../features/catalog/swatch";
import { resolveVariant } from "../features/catalog/variant-selection";
import type {
	PublicProduct,
	PublicVariant,
} from "../features/commerce/contracts";
import {
	type PromotionState,
	usePromotions,
	variantSale,
} from "../features/promotions/client";
import type { ResolvedLook } from "../server/looks/rules";
import { AddedToast } from "./AddedToast";
import { ColorThumb } from "./lab/ColorThumb";
import { Icon } from "./lab/Icon";
import { Price } from "./lab/Price";
import Image from "./Photo";
import { money, ProductCard } from "./ProductCard";
import Link from "./SmartLink";

type Promos = PromotionState | null;
/** What a shopper pays for one piece in its colour now, with the list price when that is a sale. */
function priceOf(p: PublicProduct, color: string, promos: Promos) {
	const pool = p.variants.filter((v) => v.color === color);
	const best = (pool.length ? pool : p.variants)
		.map((v) => ({ v, sale: variantSale(promos, v) }))
		.sort(
			(a, b) =>
				(a.sale?.price ?? a.v.unitPrice) - (b.sale?.price ?? b.v.unitPrice),
		)[0];
	if (!best) return { price: 0, list: 0 };
	return {
		price: best.sale?.price ?? best.v.unitPrice,
		list: best.v.unitPrice,
	};
}
function LookPrice({
	p,
	color,
	promos,
}: {
	p: PublicProduct;
	color: string;
	promos: Promos;
}) {
	const { price, list } = priceOf(p, color, promos);
	return <Price price={list} sale={price < list ? price : undefined} />;
}
/** "−30% đến 11/11" when a piece of the look is on a website campaign or flash sale with an end date. */
function saleChip(look: ResolvedLook, promos: Promos) {
	for (const { product, color } of look.items) {
		const v = product.variants.find((x) => x.color === color);
		const sale = v ? variantSale(promos, v) : undefined;
		if (!v || !sale || sale.price >= v.unitPrice) continue;
		const off = Math.round((1 - sale.price / v.unitPrice) * 100);
		const end = v.saleEndsAt
			? new Date(Date.parse(v.saleEndsAt) - 1)
			: undefined;
		const day = end
			? new Intl.DateTimeFormat("vi-VN", {
					day: "2-digit",
					month: "2-digit",
					timeZone: "Asia/Ho_Chi_Minh",
				}).format(end)
			: "";
		return `−${off}%${day ? ` đến ${day}` : ""}`;
	}
	return undefined;
}
const photoOf = (p: PublicProduct, color: string) =>
	p.galleryByColor[color]?.[0] ?? Object.values(p.galleryByColor)[0]?.[0];
/** "Cùng dịp này" in the panel: always one full row (server rules fill look.more up to this many). */
const PICKS = 4;
const sizesOf = (p: PublicProduct, color: string) =>
	sortSizes(
		new Set(p.variants.filter((v) => v.color === color).map((v) => v.size)),
	);

/** One look's purchase in progress: which pieces are ticked, and each piece's colour and size. */
type Draft = { on: boolean[]; color: string[]; size: string[] };
const draftFor = (look: ResolvedLook): Draft => ({
	on: look.items.map(() => true),
	color: look.items.map((i) => i.color),
	size: look.items.map(() => ""),
});

/**
 * "Hôm nay mặc gì?" (lab "Thanh lịch tối giản", owner 03/11): occasion chips, then one look at a time — the model
 * photo with a numbered dot on each piece, the pieces with their price, the look's total, and two buttons: add the
 * look to the cart, or buy it now (straight to checkout with only these pieces ticked). One sheet does the buying: the
 * whole look with a size per piece (a piece can be left out), or one piece's detail.
 */
export function HomeLooks({
	looks,
	zalo,
	freeShipThreshold,
	asPage = false,
}: {
	looks: ResolvedLook[];
	zalo: string;
	freeShipThreshold?: number;
	/** A look's own page (/bo-phoi/…, owner 13/11): the headline is the page's h1 and the section carries the home anchor. */
	asPage?: boolean;
}) {
	const promos = usePromotions();
	const router = useRouter();
	const [cur, setCur] = useState(0);
	const [open, setOpen] = useState(false);
	const [mode, setMode] = useState<"add" | "buy">("add");
	const [at, setAt] = useState<CSSProperties>();
	const [view, setView] = useState<"set" | number>("set");
	const [draft, setDraft] = useState<Draft>(() => draftFor(looks[0]));
	const [need, setNeed] = useState<number[]>([]);
	/** Bumped on every press without a size, so the size rows shake again (owner 05/11: "tưởng lỗi bấm mãi ko được"). */
	const [nudge, setNudge] = useState(0);
	const [note, setNote] = useState<{ index: number; size: string } | null>(
		null,
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [added, setAdded] = useState<{
		product: PublicProduct;
		variantId: string;
		quantity: number;
		at: number;
	} | null>(null);
	const tabs = useRef<HTMLDivElement>(null);
	const touch = useRef<number | null>(null);
	const look = looks[cur];
	const many = look.items.length > 1;

	function show(k: number) {
		const next = (k + looks.length) % looks.length;
		setCur(next);
		setDraft(draftFor(looks[next]));
		const tab = tabs.current?.children[next] as HTMLElement | undefined;
		if (tab && tabs.current)
			tabs.current.scrollTo({
				left:
					tab.offsetLeft - tabs.current.clientWidth / 2 + tab.offsetWidth / 2,
				behavior: "smooth",
			});
	}
	function openPop(
		v: "set" | number,
		m: "add" | "buy" = "add",
		from?: Element | null,
	) {
		// Laptops (owner 04/11, review P5): buying the set opens a small box right by the button that was pressed.
		setAt(v === "set" ? dropdownBelow(from, 440, "left", 320) : undefined);
		setMode(m);
		setView(v);
		setNeed([]);
		setNote(null);
		setError("");
		setOpen(true);
	}
	const variantOf = (j: number): PublicVariant | undefined =>
		resolveVariant(
			look.items[j].product.variants,
			draft.color[j],
			draft.size[j],
		);
	async function add(indexes: number[], m: "add" | "buy" = mode) {
		const missing = indexes.filter((j) => !variantOf(j)?.available);
		if (missing.length) {
			setNeed(missing);
			setNudge((n) => n + 1);
			// Bring the first piece without a size into view and put the keyboard on its first size.
			requestAnimationFrame(() => {
				// The open popup has its own size rows; otherwise the panel's.
				const root = document.querySelector('[role="dialog"]') ?? document;
				const row = root.querySelector<HTMLElement>(
					`[data-look-sizes="${missing[0]}"]`,
				);
				row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
				// The first size that can be bought, never a sold-out one.
				(
					row?.querySelector<HTMLButtonElement>(
						"button:not(:disabled):not(.is-out)",
					) ?? row?.querySelector<HTMLButtonElement>("button:not(:disabled)")
				)?.focus({
					preventScroll: true,
				});
			});
			return;
		}
		setBusy(true);
		setError("");
		try {
			const lines = indexes.map((j) => ({
				j,
				v: variantOf(j) as PublicVariant,
			}));
			if (m === "buy")
				await buyNowAll(
					lines.map(({ v }) => ({ variantId: v.id, quantity: 1 })),
				);
			else
				for (const { v } of lines)
					await addToCart({ variantId: v.id, quantity: 1 });
			track("add_to_cart", {
				value: lines.reduce(
					(t, { v }) => t + (variantSale(promos, v)?.price ?? v.unitPrice),
					0,
				),
				items: lines.map(({ j, v }) => ({
					item_id: v.id,
					item_name: look.items[j].product.name,
					item_variant: `${v.color} / ${v.size}`,
					item_list_name: `Hôm nay mặc gì · ${look.name}`,
					price: variantSale(promos, v)?.price ?? v.unitPrice,
					quantity: 1,
				})),
			});
			if (m === "buy") {
				router.push("/dat-hang");
				return;
			}
			setOpen(false);
			setDraft(draftFor(look));
			const first = lines[0];
			setAdded({
				product: look.items[first.j].product,
				variantId: first.v.id,
				quantity: 1,
				at: Date.now(),
			});
		} catch (e) {
			setError(
				cartWriteMessage(e) ?? "Chưa thêm được vào giỏ. Vui lòng thử lại.",
			);
		} finally {
			setBusy(false);
		}
	}
	const sizeRow = (j: number, small = false) => {
		const p = look.items[j].product,
			color = draft.color[j];
		return (
			<>
				<div
					key={need.includes(j) ? `need-${nudge}` : "ok"}
					className={
						"sizes looks-sizes" +
						(small ? " sm" : "") +
						(need.includes(j) ? " need" : "")
					}
					role="group"
					aria-label={`Size ${p.name}`}
					data-look-sizes={j}
				>
					{sizesOf(p, color).map((s) => {
						const v = resolveVariant(p.variants, color, s);
						const out = !v?.available;
						return (
							<button
								type="button"
								key={s}
								className={out ? "so is-out" : undefined}
								aria-pressed={draft.size[j] === s}
								aria-label={`Size ${s}${out ? " (hết hàng)" : ""}`}
								disabled={!draft.on[j]}
								onClick={() => {
									if (out) {
										setNote({ index: j, size: s });
										return;
									}
									setNote(null);
									setNeed((n) => n.filter((x) => x !== j));
									setDraft((d) => ({
										...d,
										size: d.size.map((x, i) => (i === j ? s : x)),
									}));
								}}
							>
								{s}
							</button>
						);
					})}
				</div>
				{note?.index === j && (
					<small className="muted">
						Size {note.size} đang hết.{" "}
						<a href={zalo} target="_blank" rel="noreferrer" className="lnk">
							Nhắn Zalo ELIMAZ
						</a>{" "}
						để hỏi khi nào có lại.
					</small>
				)}
				{/* Owner 05/11: no idle "Chọn size trước nhé"; the warning shows only when buying without a size. */}
				{draft.on[j] && !draft.size[j] && need.includes(j) && (
					<small className="ferr looks-need-size">
						<Icon name="info" /> Bạn chưa chọn size cho món này
					</small>
				)}
			</>
		);
	};
	const chip = saleChip(look, promos);
	const totals = look.items.reduce(
		(t, i, j) => {
			if (!draft.on[j]) return t;
			const { price, list } = priceOf(i.product, draft.color[j], promos);
			return { n: t.n + 1, price: t.price + price, list: t.list + list };
		},
		{ n: 0, price: 0, list: 0 },
	);
	const whole = look.items.reduce(
		(t, i) => {
			const { price, list } = priceOf(i.product, i.color, promos);
			return { price: t.price + price, list: t.list + list };
		},
		{ price: 0, list: 0 },
	);
	const more = look.more;
	// Lab option c (owner 04/11): the first picks fill the panel; the rail keeps the rest, shown only as a full row.
	const picks = more.slice(0, PICKS);
	const moreHref = more[0]
		? `/san-pham?categoryId=${encodeURIComponent(more[0].categoryId)}`
		: "/san-pham";
	const detail = typeof view === "number" ? look.items[view] : undefined;
	const pieceHref = (i: ResolvedLook["items"][number]) =>
		`/san-pham/${i.product.slug}?mau=${encodeURIComponent(i.color)}`;
	const sheetTitle = detail
		? detail.product.name
		: many
			? mode === "buy"
				? "Mua ngay cả bộ"
				: "Mua cả bộ"
			: "Chọn size";

	return (
		<section
			className="sec wrapx look3 l3v-c home-looks"
			aria-labelledby="home-looks-heading"
			id={asPage ? undefined : "hom-nay-mac-gi"}
		>
			{/* Owner 04/11 "dựa lại thiết kế đang chạy rồi làm đẹp hơn": the live site's big heading and occasions as round
			    photos with their names; the chosen occasion is underlined. */}
			{/* Owner 04/11, option A ("phương án A ok nhưng nhỏ gọn, vừa một màn"): the occasion told as a moment, the
			    occasions as small photo pills, then the model photo (price tags on the pieces) beside a compact panel where
			    shoppers pick sizes right there and add the whole look — no extra popup. Fits one laptop screen. */}
			<div className="la-top">
				<div className="la-head">
					<span className="eyebrow" id="home-looks-heading">
						Hôm nay mặc gì?
					</span>
					{asPage ? (
						<h1 className="h-disp la-story">
							{look.headline || `Mặc gì cho ${look.name.toLowerCase()}?`}
						</h1>
					) : (
						<h2 className="h-disp la-story">
							{look.headline || `Mặc gì cho ${look.name.toLowerCase()}?`}
						</h2>
					)}
					<p className="la-sub">
						ELIMAZ phối sẵn cả bộ, bạn chỉ cần chọn size.
					</p>
				</div>
				{looks.length > 1 && (
					<div
						className="la-occ"
						role="tablist"
						aria-label="Chọn dịp"
						ref={tabs}
					>
						{looks.map((l, k) => {
							const from = Math.min(
								...l.items.map(
									(i) => priceOf(i.product, i.color, promos).price,
								),
							);
							return (
								<button
									type="button"
									role="tab"
									key={l.id}
									aria-selected={k === cur}
									onClick={() => show(k)}
								>
									<span className="ph">
										<Image src={l.photo.url} alt="" fill sizes="40px" />
									</span>
									<span className="nm">
										{l.name}
										<small>
											{l.items.length} món · từ {money(from)}
										</small>
									</span>
								</button>
							);
						})}
					</div>
				)}
			</div>
			<div
				className="la-main"
				role="tabpanel"
				aria-labelledby="home-looks-heading"
			>
				<div
					className="l3-photo looks-photo la-photo"
					onTouchStart={(e) => {
						if (!(e.target as HTMLElement).closest("button"))
							touch.current = e.touches[0].clientX;
					}}
					onTouchEnd={(e) => {
						if (touch.current === null) return;
						const dx = e.changedTouches[0].clientX - touch.current;
						touch.current = null;
						if (Math.abs(dx) > 50 && looks.length > 1)
							show(cur + (dx < 0 ? 1 : -1));
					}}
				>
					<Image
						key={look.id}
						src={look.photo.url}
						alt={look.photo.alt}
						fill
						sizes="(min-width:1000px) 420px, 100vw"
					/>
					{look.items.map((i, j) => (
						<button
							type="button"
							key={i.product.id}
							className="spot la-tag"
							style={{ left: `${i.x}%`, top: `${i.y}%` }}
							aria-label={`${j + 1}. Xem ${i.product.name}`}
							onClick={() => openPop(j)}
						>
							<i>{j + 1}</i>
							<span>{money(priceOf(i.product, i.color, promos).price)}</span>
						</button>
					))}
					{chip && <span className="lchip">{chip}</span>}
					{look.model && <span className="la-model">{look.model}</span>}
				</div>
				<div className="la-panel">
					<span className="eyebrow">{look.name}</span>
					{/* Owner 05/11: at most two lines; the full name stays in the text (screen readers) and on hover. */}
					<h3 className="h-disp la-title" title={look.title}>
						{look.title}
					</h3>
					{look.story && <p className="la-story-p">{look.story}</p>}
					<ol className="la-pieces">
						{look.items.map((i, j) => {
							const img = photoOf(i.product, i.color);
							return (
								<li key={i.product.id} className="looks-piece">
									<Link
										href={pieceHref(i)}
										className="th"
										aria-label={`${j + 1}. ${i.product.name}`}
									>
										{img && <Image src={img.url} alt="" fill sizes="64px" />}
										<i>{j + 1}</i>
									</Link>
									<div className="la-pi">
										<Link href={pieceHref(i)} className="nm">
											{i.product.name} · {colorLabel(i.color)}
										</Link>
										<span className="pr">
											<LookPrice
												p={i.product}
												color={i.color}
												promos={promos}
											/>
										</span>
										{sizeRow(j, true)}
									</div>
								</li>
							);
						})}
					</ol>
					<div className="la-total">
						{many && (
							<span className="la-lbl">Cả bộ · {look.items.length} món</span>
						)}
						<b className="money">{money(whole.price)}</b>
						{whole.price < whole.list && (
							<>
								<s className="was">{money(whole.list)}</s>
								<span className="la-save">
									Tiết kiệm {money(whole.list - whole.price)}
								</span>
							</>
						)}
					</div>
					{error && (
						<p className="ferr field-error" role="alert">
							{error}
						</p>
					)}
					{need.length > 0 && (
						<p className="looks-need" role="alert" key={nudge}>
							<Icon name="info" /> Chọn size cho {need.length} món ở trên trước
							khi {mode === "buy" ? "mua ngay" : "thêm vào giỏ"}
						</p>
					)}
					<div className="l3-btns looks-cta">
						<button
							type="button"
							className="btn btn-line-buy button"
							// Phones show "Thêm cả bộ"; the name stays whole for screen readers.
							aria-label={many ? "Thêm cả bộ vào giỏ" : undefined}
							disabled={busy}
							onClick={() => {
								setMode("add");
								void add(
									look.items.map((_, j) => j),
									"add",
								);
							}}
						>
							<Icon name="bag" />{" "}
							{many ? (
								<span>
									Thêm cả bộ<span className="cta-tail"> vào giỏ</span>
								</span>
							) : (
								"Thêm vào giỏ"
							)}
						</button>
						<button
							type="button"
							className="btn btn-buy"
							disabled={busy}
							onClick={() => {
								setMode("buy");
								void add(
									look.items.map((_, j) => j),
									"buy",
								);
							}}
						>
							{busy ? "Đang xử lý…" : "Mua ngay"}
						</button>
					</div>
					<p className="trustline">
						<Icon name="swap" /> Đổi size 7 ngày{" "}
						<span aria-hidden="true">·</span> <Icon name="box" /> Kiểm hàng khi
						nhận{" "}
						<span aria-hidden="true" className="trust-sep-zalo">
							·
						</span>{" "}
						<a href={zalo} target="_blank" rel="noreferrer" className="lnk">
							Hỏi size qua Zalo
						</a>
					</p>
				</div>
				{/* Laptops ≥1280 (owner 04/11): two more pieces for the occasion fill the space beside the panel. */}
				{more.length > 0 && (
					<div className="la-side" aria-label="Phối thêm">
						<span className="eyebrow">Phối thêm</span>
						<div className="la-side-cards">
							{more.slice(0, 2).map((p) => (
								<ProductCard key={p.id} product={p} />
							))}
						</div>
					</div>
				)}
			</div>
			{/* Owner 04/11 (review M3): "Cùng dịp này" is one full-width row of normal cards under the block (it was squeezed
			    into the right column, then repeated as "Thêm lựa chọn cho dịp này"). */}
			{picks.length > 0 && (
				<div className="l3-more looks-picks">
					<div className="sec-h small more-h">
						{/* A real sub-heading under "Hôm nay mặc gì?", bold and dark like the other titles (owner 05/11). */}
						<h3 className="h-disp">Bán chạy cho dịp này</h3>
						<Link href={moreHref}>Xem tất cả</Link>
					</div>
					<div className="grid product-grid rows-1">
						{/* From 1280px the first two already sit beside the panel (CSS hides them here). */}
						{more.slice(0, 8).map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				</div>
			)}
			<Primitive.Root open={open} onOpenChange={setOpen}>
				<Primitive.Portal>
					<Primitive.Overlay className="scrim" />
					<Primitive.Content
						className={
							"sheet k-sheet dialog-content looks-dialog" +
							(at && view === "set" ? " looks-anchored" : "")
						}
						style={view === "set" ? at : undefined}
						aria-describedby={undefined}
					>
						<header className="sh-h">
							{detail && many ? (
								<>
									<button
										type="button"
										className="tap"
										aria-label={`Cả bộ (${look.items.length} món)`}
										onClick={() => setView("set")}
									>
										<Icon name="back" />
									</button>
									<h2 aria-hidden="true">Cả bộ ({look.items.length} món)</h2>
									<Primitive.Title className="sr-only">
										{sheetTitle}
									</Primitive.Title>
								</>
							) : (
								<Primitive.Title asChild>
									<h2>{sheetTitle}</h2>
								</Primitive.Title>
							)}
							<Primitive.Close className="tap" aria-label="Đóng">
								<Icon name="x" />
							</Primitive.Close>
						</header>
						<div className="sh-b">
							{detail && typeof view === "number" ? (
								<LookDetail
									item={detail}
									color={draft.color[view]}
									promos={promos}
									title={look.title}
									sizes={sizeRow(view)}
									onColor={(c) =>
										setDraft((d) => ({
											...d,
											color: d.color.map((x, i) => (i === view ? c : x)),
											size: d.size.map((x, i) =>
												i === view &&
												!resolveVariant(detail.product.variants, c, x)
													?.available
													? ""
													: x,
											),
										}))
									}
								/>
							) : (
								<>
									{look.items.map((i, j) => {
										const img = photoOf(i.product, draft.color[j]);
										return (
											<div
												key={i.product.id}
												className={"lk looks-row" + (draft.on[j] ? "" : " off")}
											>
												{many ? (
													<label className="lchk">
														<input
															type="checkbox"
															checked={draft.on[j]}
															aria-label={`Mua ${i.product.name}`}
															onChange={() => {
																setNeed((n) => n.filter((x) => x !== j));
																setDraft((d) => ({
																	...d,
																	on: d.on.map((x, k) => (k === j ? !x : x)),
																}));
															}}
														/>
													</label>
												) : null}
												<button
													type="button"
													className="th"
													aria-label={`Xem chi tiết ${i.product.name}`}
													onClick={() => setView(j)}
												>
													{img && (
														<Image src={img.url} alt="" fill sizes="64px" />
													)}
												</button>
												<div>
													<button
														type="button"
														className="lkn"
														onClick={() => setView(j)}
													>
														{i.product.name} · {colorLabel(draft.color[j])}
													</button>
													<span className="pr">
														<LookPrice
															p={i.product}
															color={draft.color[j]}
															promos={promos}
														/>
													</span>
													{sizeRow(j, true)}
												</div>
											</div>
										);
									})}
									<p className="trustline">
										{freeShipThreshold
											? `Miễn phí giao từ ${money(freeShipThreshold)} · `
											: ""}
										Đổi size 7 ngày ·{" "}
										<a
											href={zalo}
											target="_blank"
											rel="noreferrer"
											className="lnk"
										>
											Hỏi size qua Zalo
										</a>
									</p>
								</>
							)}
							{error && (
								<p className="ferr field-error" role="alert">
									{error}
								</p>
							)}
							{need.length > 0 && (
								<p className="looks-need" role="alert" key={nudge}>
									<Icon name="info" /> Chọn size cho {need.length} món ở trên
									trước khi {mode === "buy" ? "mua ngay" : "thêm vào giỏ"}
								</p>
							)}
						</div>
						<footer className="sh-f">
							{detail && typeof view === "number" ? (
								<button
									type="button"
									className="btn btn-buy wide button buy"
									disabled={busy}
									onClick={() => void add([view])}
								>
									{busy
										? mode === "buy"
											? "Đang chuyển…"
											: "Đang thêm…"
										: mode === "buy"
											? "Mua ngay"
											: "Thêm vào giỏ"}
								</button>
							) : (
								<>
									{/* Owner 04/11: one wide button, no total beside it (each piece shows its price above). */}
									<button
										type="button"
										className="btn btn-buy wide button buy"
										disabled={busy || totals.n === 0}
										onClick={() =>
											void add(draft.on.flatMap((on, j) => (on ? [j] : [])))
										}
									>
										{busy
											? mode === "buy"
												? "Đang chuyển…"
												: "Đang thêm…"
											: !totals.n
												? "Chọn ít nhất 1 món"
												: !many
													? mode === "buy"
														? "Mua ngay"
														: "Thêm vào giỏ"
													: mode === "buy"
														? `Mua ngay ${totals.n} món`
														: `Thêm ${totals.n} món vào giỏ`}
									</button>
								</>
							)}
						</footer>
					</Primitive.Content>
				</Primitive.Portal>
			</Primitive.Root>
			{added && (
				<AddedToast
					key={added.at}
					product={added.product}
					added={added}
					freeShipThreshold={freeShipThreshold}
					onClose={() => setAdded(null)}
				/>
			)}
		</section>
	);
}

/** One piece inside the sheet (lab detail view): its photos in the chosen colour, colours, sizes, the full page. */
function LookDetail({
	item,
	color,
	promos,
	title,
	sizes,
	onColor,
}: {
	item: ResolvedLook["items"][number];
	color: string;
	promos: Promos;
	title: string;
	sizes: React.ReactNode;
	onColor: (color: string) => void;
}) {
	const p = item.product;
	const photos =
		p.galleryByColor[color] ?? Object.values(p.galleryByColor)[0] ?? [];
	const colors = [...new Set(p.variants.map((v) => v.color))];
	const [shown, setShown] = useState(0);
	const main = photos[Math.min(shown, photos.length - 1)];
	// Owner 04/11 "popup xấu, ảnh dài thế": a 3:4 photo with small thumbnails beside the choices (laptop), a short row of
	// small photos above them (phone); the name is in the sheet's title, so it is not repeated here.
	return (
		<div className="lkd">
			<div className="lkd-media">
				{main && (
					<span className="lkd-main">
						<Image
							src={main.url}
							alt={main.alt}
							fill
							sizes="(min-width:760px) 320px, 45vw"
						/>
					</span>
				)}
				{photos.length > 1 && (
					<div className="lkd-thumbs" role="group" aria-label="Ảnh của món">
						{photos.map((img, i) => (
							<button
								type="button"
								key={img.url}
								aria-label={`Ảnh ${i + 1}`}
								aria-pressed={i === Math.min(shown, photos.length - 1)}
								onClick={() => setShown(i)}
							>
								<Image src={img.url} alt="" fill sizes="64px" />
							</button>
						))}
					</div>
				)}
				<p className="muted sm">Ảnh bộ phối: {title}</p>
			</div>
			<div className="lkd-info">
				<span className="pr">
					<LookPrice p={p} color={color} promos={promos} />
				</span>
				<div className="opt-h">
					<span>
						Màu: <b>{colorLabel(color)}</b>
					</span>
				</div>
				{colors.length > 1 && (
					<div className="lkd-colors">
						{colors.map((c) => (
							<button
								type="button"
								key={c}
								aria-pressed={c === color}
								aria-label={"Màu " + colorLabel(c)}
								disabled={
									!p.variants.some((v) => v.color === c && v.available > 0)
								}
								onClick={() => {
									setShown(0);
									onColor(c);
								}}
							>
								<ColorThumb color={c} src={p.galleryByColor[c]?.[0]?.url} />
								<span>{colorLabel(c)}</span>
							</button>
						))}
					</div>
				)}
				<div className="opt-h">
					<span>Size</span>
				</div>
				{sizes}
				<Link
					className="lnk"
					href={`/san-pham/${p.slug}?mau=${encodeURIComponent(color)}`}
				>
					Xem trang sản phẩm đầy đủ
				</Link>
			</div>
		</div>
	);
}
