"use client";
import * as Primitive from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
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
/** The colour a pick opens with: the first one that can be bought. */
const buyColor = (p: PublicProduct) =>
	(p.variants.find((v) => v.available > 0 && v.unitPrice > 0) ?? p.variants[0])
		?.color ?? "";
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
}: {
	looks: ResolvedLook[];
	zalo: string;
	freeShipThreshold?: number;
}) {
	const promos = usePromotions();
	const router = useRouter();
	const [cur, setCur] = useState(0);
	const [open, setOpen] = useState(false);
	const [mode, setMode] = useState<"add" | "buy">("add");
	const [view, setView] = useState<"set" | number>("set");
	const [draft, setDraft] = useState<Draft>(() => draftFor(looks[0]));
	const [need, setNeed] = useState<number[]>([]);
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
	function openPop(v: "set" | number, m: "add" | "buy" = "add") {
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
	async function add(indexes: number[]) {
		const missing = indexes.filter((j) => !variantOf(j)?.available);
		if (missing.length) {
			setNeed(missing);
			return;
		}
		setBusy(true);
		setError("");
		try {
			const lines = indexes.map((j) => ({
				j,
				v: variantOf(j) as PublicVariant,
			}));
			if (mode === "buy")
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
			if (mode === "buy") {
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
					className={"sizes looks-sizes" + (small ? " sm" : "")}
					role="group"
					aria-label={`Size ${p.name}`}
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
				{draft.on[j] && !draft.size[j] && (
					<small className={need.includes(j) ? "ferr" : "muted"}>
						Chọn size trước nhé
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
	const rest = more.slice(PICKS);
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
		>
			<div className="l3-grid">
				<div className="l3-head">
					<span className="eyebrow" id="home-looks-heading">
						Hôm nay mặc gì?
					</span>
					<div
						className="chips"
						role="tablist"
						aria-label="Chọn dịp"
						ref={tabs}
					>
						{looks.map((l, k) => (
							<button
								type="button"
								role="tab"
								key={l.id}
								className="chip"
								aria-selected={k === cur}
								onClick={() => show(k)}
							>
								{l.name}
							</button>
						))}
					</div>
					<h2 className="h-disp">{look.title}</h2>
					<p className="l3-meta">
						{look.model ? `${look.model} · ` : ""}
						{look.items.length} món
					</p>
				</div>
				<div
					className="l3-photo looks-photo"
					role="tabpanel"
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
						sizes="(min-width:760px) 480px, 100vw"
					/>
					{look.items.map((i, j) => (
						<button
							type="button"
							key={i.product.id}
							className="spot"
							style={{ left: `${i.x}%`, top: `${i.y}%` }}
							aria-label={`Xem ${i.product.name}`}
							onClick={() => openPop(j)}
						>
							<i>{j + 1}</i>
						</button>
					))}
					{chip && <span className="lchip">{chip}</span>}
					{looks.length > 1 && (
						<div className="l3-nav">
							<button
								type="button"
								className="tap"
								aria-label="Dịp trước"
								onClick={() => show(cur - 1)}
							>
								<Icon name="back" />
							</button>
							<span>
								{cur + 1} / {looks.length}
							</span>
							<button
								type="button"
								className="tap"
								aria-label="Dịp sau"
								onClick={() => show(cur + 1)}
							>
								<Icon name="right" />
							</button>
						</div>
					)}
				</div>
				<div className="l3-body">
					<ol className="l3-pieces">
						{look.items.map((i, j) => {
							const img = photoOf(i.product, i.color);
							const sizes = sizesOf(i.product, i.color);
							return (
								<li key={i.product.id} className="looks-piece">
									<Link
										href={pieceHref(i)}
										className="th"
										aria-label={i.product.name}
									>
										{img && <Image src={img.url} alt="" fill sizes="88px" />}
										<i>{j + 1}</i>
									</Link>
									<div>
										<div className="l3-top">
											<b className="nm">{i.product.name}</b>
											<Link href={pieceHref(i)} className="lnk">
												Chi tiết
											</Link>
										</div>
										<div className="pr">
											<LookPrice
												p={i.product}
												color={i.color}
												promos={promos}
											/>
										</div>
										<small>
											{colorLabel(i.color)}
											{sizes.length
												? ` · Size ${sizes[0]}${sizes.length > 1 ? "–" + sizes[sizes.length - 1] : ""}`
												: ""}
										</small>
									</div>
								</li>
							);
						})}
					</ol>
					{many && (
						<div className="l3-total">
							<span>Cả bộ · {look.items.length} món</span>
							<span>
								<Price
									price={whole.list}
									sale={whole.price < whole.list ? whole.price : undefined}
								/>
							</span>
						</div>
					)}
					<div className="l3-btns looks-cta">
						<button
							type="button"
							className="btn btn-line-buy button"
							onClick={() => openPop("set", "add")}
						>
							<Icon name="bag" /> {many ? "Thêm cả bộ vào giỏ" : "Thêm vào giỏ"}
						</button>
						<button
							type="button"
							className="btn btn-buy"
							onClick={() => openPop("set", "buy")}
						>
							Mua ngay
						</button>
					</div>
					<p className="trustline">
						<Icon name="swap" /> Đổi size 7 ngày{" "}
						<span aria-hidden="true">·</span> <Icon name="box" /> Kiểm hàng khi
						nhận <span aria-hidden="true">·</span>{" "}
						<a href={zalo} target="_blank" rel="noreferrer" className="lnk">
							Hỏi size qua Zalo
						</a>
					</p>
					{picks.length > 0 && (
						<div className="l3-more looks-picks">
							<div className="l3-more-h">
								<b>Cùng dịp này</b>
								<Link href={moreHref} className="lnk">
									Xem tất cả
								</Link>
							</div>
							<div className="l3-mini">
								{picks.map((p) => {
									const color = buyColor(p);
									const img = photoOf(p, color);
									return (
										<Link
											key={p.id}
											href={`/san-pham/${p.slug}?mau=${encodeURIComponent(color)}`}
											className="mini"
										>
											<span className="th">
												{img && (
													<Image
														src={img.url}
														alt=""
														fill
														sizes="(min-width:760px) 180px, 45vw"
													/>
												)}
											</span>
											<span className="nm">{p.name}</span>
											<span className="pr">
												<LookPrice p={p} color={color} promos={promos} />
											</span>
										</Link>
									);
								})}
							</div>
						</div>
					)}
				</div>
			</div>
			{rest.length >= PICKS && (
				<>
					<div className="sec-h small more-h">
						<b>Thêm lựa chọn cho dịp này</b>
						<Link href={moreHref}>Xem tất cả</Link>
					</div>
					<div className="rail">
						{rest.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				</>
			)}
			<Primitive.Root open={open} onOpenChange={setOpen}>
				<Primitive.Portal>
					<Primitive.Overlay className="scrim" />
					<Primitive.Content
						className="sheet k-sheet dialog-content looks-dialog"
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
												) : (
													<span />
												)}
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
										: `${mode === "buy" ? "Mua ngay" : "Thêm vào giỏ"} · ${money(priceOf(detail.product, draft.color[view], promos).price)}`}
								</button>
							) : (
								<>
									<span className="lktot">
										<small>{totals.n} món</small>
										<b className="money">{money(totals.price)}</b>
									</span>
									<button
										type="button"
										className="btn btn-buy button buy"
										disabled={busy || totals.n === 0}
										onClick={() =>
											void add(draft.on.flatMap((on, j) => (on ? [j] : [])))
										}
									>
										{busy
											? mode === "buy"
												? "Đang chuyển…"
												: "Đang thêm…"
											: totals.n
												? mode === "buy"
													? `Mua ngay ${totals.n} món`
													: `Thêm ${totals.n} món vào giỏ`
												: "Chọn ít nhất 1 món"}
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
	return (
		<>
			<div className="lkg">
				{photos.map((img) => (
					<span key={img.url}>
						<Image
							src={img.url}
							alt={img.alt}
							fill
							sizes="(min-width:760px) 300px, 70vw"
						/>
					</span>
				))}
			</div>
			<p className="muted sm">Ảnh bộ phối: {title}</p>
			<b>{p.name}</b>
			<span className="pr">
				<LookPrice p={p} color={color} promos={promos} />
			</span>
			<div className="opt-h">
				<span>
					Màu: <b>{colorLabel(color)}</b>
				</span>
			</div>
			{colors.length > 1 && (
				<div className="chips wrap">
					{colors.map((c) => (
						<button
							type="button"
							key={c}
							className="chip"
							aria-pressed={c === color}
							disabled={
								!p.variants.some((v) => v.color === c && v.available > 0)
							}
							onClick={() => onColor(c)}
						>
							{colorLabel(c)}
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
		</>
	);
}
