"use client";
import * as Primitive from "@radix-ui/react-dialog";
import {
	ArrowLeft,
	ArrowRight,
	ArrowUpRight,
	Check,
	ChevronLeft,
	ChevronRight,
	PackageCheck,
	Repeat,
	ShoppingBag,
	Truck,
	X,
} from "lucide-react";
import { useRef, useState } from "react";
import { track } from "../features/analytics/track";
import { addToCart, cartWriteMessage } from "../features/cart/store";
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
function Price({
	p,
	color,
	promos,
}: {
	p: PublicProduct;
	color: string;
	promos: Promos;
}) {
	const { price, list } = priceOf(p, color, promos);
	return price < list ? (
		<span className="price sale-price">
			{money(price)} <s>{money(list)}</s>
		</span>
	) : (
		<span className="price">{money(price)}</span>
	);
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
 * "Hôm nay mặc gì?" (owner 29/10): occasion circles, then one look at a time — the model photo with a dot on each
 * piece, the pieces she wears, and "Mua cả bộ". One popup does the buying: the whole look with a size per piece (a
 * piece can be left out), or one piece's detail. On laptops the look fits one screen under the header.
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
	const [cur, setCur] = useState(0);
	const [open, setOpen] = useState(false);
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
	function openPop(v: "set" | number) {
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
	const sizeRow = (j: number) => {
		const p = look.items[j].product,
			color = draft.color[j];
		return (
			<>
				<div
					className={"looks-sizes" + (need.includes(j) ? " is-needed" : "")}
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
								className={out ? "is-out" : undefined}
								aria-pressed={draft.size[j] === s}
								aria-label={`Size ${s}${out ? " (hết hàng)" : ""}`}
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
					<p className="looks-note">
						Size {note.size} đang hết.{" "}
						<a href={zalo} target="_blank" rel="noreferrer">
							Nhắn Zalo ELIMAZ
						</a>{" "}
						để hỏi khi nào có lại.
					</p>
				)}
				{need.includes(j) && <p className="looks-note">Chọn size trước nhé</p>}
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
	const moreHref = more[0]
		? `/san-pham?categoryId=${encodeURIComponent(more[0].categoryId)}`
		: "/san-pham";
	const trust = (
		<p className="looks-trust">
			{freeShipThreshold ? (
				<span>
					<Truck aria-hidden="true" />
					Miễn phí giao từ {money(freeShipThreshold)}
				</span>
			) : null}
			<span>
				<Repeat aria-hidden="true" />
				Đổi size 7 ngày
			</span>
			<span>
				<PackageCheck aria-hidden="true" />
				Kiểm hàng khi nhận
			</span>
		</p>
	);
	const detail = typeof view === "number" ? look.items[view] : undefined;

	return (
		<section className="home-looks" aria-labelledby="home-looks-heading">
			<div className="section-head">
				<h2 id="home-looks-heading">
					Hôm nay <em>mặc gì?</em>
				</h2>
			</div>
			<div
				className="looks-tabs"
				role="tablist"
				aria-label="Chọn dịp"
				ref={tabs}
			>
				{looks.map((l, k) => (
					<button
						type="button"
						role="tab"
						key={l.id}
						aria-selected={k === cur}
						onClick={() => show(k)}
					>
						<span className="looks-ring">
							<Image src={l.photo.url} alt="" fill sizes="64px" />
						</span>
						<span>{l.name}</span>
					</button>
				))}
			</div>
			<div className="looks-panel" role="tabpanel" key={look.id}>
				<div
					className="looks-photo"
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
						src={look.photo.url}
						alt={look.photo.alt}
						fill
						sizes="(min-width:900px) 448px, 100vw"
					/>
					{chip && <span className="looks-chip">{chip}</span>}
					{look.items.map((i, j) => (
						<button
							type="button"
							key={i.product.id}
							className="looks-dot"
							style={{ left: `${i.x}%`, top: `${i.y}%` }}
							aria-label={`Xem ${i.product.name}`}
							onClick={() => openPop(j)}
						/>
					))}
					{looks.length > 1 && (
						<>
							<button
								type="button"
								className="looks-step prev"
								aria-label="Dịp trước"
								onClick={() => show(cur - 1)}
							>
								<ChevronLeft aria-hidden="true" />
							</button>
							<button
								type="button"
								className="looks-step next"
								aria-label="Dịp sau"
								onClick={() => show(cur + 1)}
							>
								<ChevronRight aria-hidden="true" />
							</button>
						</>
					)}
					<div className="looks-foot">
						{look.model ? (
							<span className="looks-model">{look.model}</span>
						) : (
							<span />
						)}
						<button
							type="button"
							className="looks-buyall"
							onClick={() => openPop("set")}
						>
							<ShoppingBag aria-hidden="true" />
							{many ? `Mua cả bộ · ${look.items.length} món` : "Chọn size"}
						</button>
					</div>
				</div>
				<div className="looks-info">
					<p className="looks-kicker">{look.name}</p>
					<h3>{look.title}</h3>
					<div className="looks-pieces">
						{look.items.map((i, j) => {
							const img = photoOf(i.product, i.color);
							return (
								<button
									type="button"
									key={i.product.id}
									className="looks-piece"
									onClick={() => openPop(j)}
								>
									{img && <Image src={img.url} alt="" width={72} height={96} />}
									<span>
										<span className="looks-piece-name">
											{many && <span className="looks-num">{j + 1}</span>}
											{i.product.name} · {colorLabel(i.color)}
										</span>
										<Price p={i.product} color={i.color} promos={promos} />
									</span>
									<span className="looks-go">
										Chi tiết
										<ChevronRight aria-hidden="true" />
									</span>
								</button>
							);
						})}
					</div>
					<div className="looks-cta">
						<button
							type="button"
							className="button buy"
							onClick={() => openPop("set")}
						>
							<ShoppingBag aria-hidden="true" />
							{many ? "Mua cả bộ" : "Chọn size"} · {money(whole.price)}
							{whole.price < whole.list && <s>{money(whole.list)}</s>}
						</button>
						{trust}
					</div>
				</div>
			</div>
			{more.length > 0 && (
				<div className="looks-more">
					<div className="section-head">
						<h3>Thêm lựa chọn cho dịp này</h3>
						<Link href={moreHref} className="text-link">
							Xem tất cả
							<ArrowRight aria-hidden="true" />
						</Link>
					</div>
					<div className="looks-more-row">
						{more.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				</div>
			)}
			<Primitive.Root open={open} onOpenChange={setOpen}>
				<Primitive.Portal>
					<Primitive.Overlay className="dialog-overlay" />
					<Primitive.Content
						className="dialog-content looks-dialog"
						aria-describedby={undefined}
					>
						<div className="looks-dialog-head">
							{detail && many ? (
								<button
									type="button"
									className="looks-back"
									onClick={() => setView("set")}
								>
									<ArrowLeft aria-hidden="true" />
									Cả bộ ({look.items.length} món)
								</button>
							) : (
								<div>
									<p className="looks-kicker">{look.name}</p>
									{!detail && (
										<Primitive.Title className="looks-dialog-title">
											{many ? "Mua cả bộ" : "Chọn size"}
										</Primitive.Title>
									)}
								</div>
							)}
							{detail && (
								<Primitive.Title className="sr-only">
									{detail.product.name}
								</Primitive.Title>
							)}
							<Primitive.Close className="icon-button" aria-label="Đóng">
								<X aria-hidden="true" />
							</Primitive.Close>
						</div>
						<div className="looks-dialog-body">
							{detail && typeof view === "number" ? (
								<LookDetail
									item={detail}
									color={draft.color[view]}
									promos={promos}
									model={look.model}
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
								look.items.map((i, j) => {
									const img = photoOf(i.product, draft.color[j]);
									return (
										<div
											key={i.product.id}
											className={"looks-row" + (draft.on[j] ? "" : " is-off")}
										>
											{many ? (
												<button
													type="button"
													role="checkbox"
													className="looks-tick"
													aria-checked={draft.on[j]}
													aria-label={`Mua ${i.product.name}`}
													onClick={() => {
														setNeed((n) => n.filter((x) => x !== j));
														setDraft((d) => ({
															...d,
															on: d.on.map((x, k) => (k === j ? !x : x)),
														}));
													}}
												>
													<Check aria-hidden="true" />
												</button>
											) : (
												<span />
											)}
											<button
												type="button"
												className="looks-thumb"
												aria-label={`Xem chi tiết ${i.product.name}`}
												onClick={() => setView(j)}
											>
												{img && (
													<Image src={img.url} alt="" width={64} height={85} />
												)}
											</button>
											<div>
												<p className="looks-row-name">
													{i.product.name} · {colorLabel(draft.color[j])}
												</p>
												<Price
													p={i.product}
													color={draft.color[j]}
													promos={promos}
												/>
												<button
													type="button"
													className="text-link looks-detail-link"
													onClick={() => setView(j)}
												>
													Xem chi tiết
													<ArrowRight aria-hidden="true" />
												</button>
												{sizeRow(j)}
											</div>
										</div>
									);
								})
							)}
						</div>
						<div className="looks-dialog-foot">
							{error && (
								<p className="field-error" role="alert">
									{error}
								</p>
							)}
							{detail && typeof view === "number" ? (
								<>
									<button
										type="button"
										className="button buy w-full"
										disabled={busy}
										onClick={() => void add([view])}
									>
										<ShoppingBag aria-hidden="true" />
										{busy
											? "Đang thêm…"
											: `Thêm vào giỏ · ${money(priceOf(detail.product, draft.color[view], promos).price)}`}
									</button>
									{many && (
										<button
											type="button"
											className="button secondary w-full"
											onClick={() => setView("set")}
										>
											Mua cả bộ ({look.items.length} món)
										</button>
									)}
								</>
							) : (
								<>
									<p className="looks-sum">
										<span>{totals.n} món</span>
										<span>
											{totals.price < totals.list && (
												<s>{money(totals.list)}</s>
											)}
											<b>{money(totals.price)}</b>
										</span>
									</p>
									<button
										type="button"
										className="button buy w-full"
										disabled={busy || totals.n === 0}
										onClick={() =>
											void add(draft.on.flatMap((on, j) => (on ? [j] : [])))
										}
									>
										<ShoppingBag aria-hidden="true" />
										{busy
											? "Đang thêm…"
											: totals.n
												? `Thêm ${totals.n} món vào giỏ`
												: "Chọn ít nhất 1 món"}
									</button>
									<p className="looks-trust">
										<span>
											<Repeat aria-hidden="true" />
											Đổi size 7 ngày
										</span>
										<span>
											<PackageCheck aria-hidden="true" />
											Kiểm hàng khi nhận
										</span>
										<a href={zalo} target="_blank" rel="noreferrer">
											Hỏi size qua Zalo
										</a>
									</p>
								</>
							)}
						</div>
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

/** One piece inside the popup: its photos in the chosen colour, colours, sizes and a link to the full page. */
function LookDetail({
	item,
	color,
	promos,
	model,
	sizes,
	onColor,
}: {
	item: ResolvedLook["items"][number];
	color: string;
	promos: Promos;
	model?: string;
	sizes: React.ReactNode;
	onColor: (color: string) => void;
}) {
	const p = item.product;
	const photos =
		p.galleryByColor[color] ?? Object.values(p.galleryByColor)[0] ?? [];
	const [frame, setFrame] = useState(0);
	const colors = [...new Set(p.variants.map((v) => v.color))];
	return (
		<div className="looks-detail">
			<div className="looks-gallery">
				<div
					className="looks-gallery-strip"
					onScroll={(e) => {
						const el = e.currentTarget;
						setFrame(Math.round(el.scrollLeft / el.clientWidth));
					}}
				>
					{photos.map((img) => (
						<div key={img.url} className="looks-gallery-frame">
							<Image
								src={img.url}
								alt={img.alt}
								fill
								sizes="(min-width:900px) 300px, 100vw"
							/>
						</div>
					))}
				</div>
				{photos.length > 1 && (
					<span className="looks-gallery-dots" aria-hidden="true">
						{photos.map((img, i) => (
							<i key={img.url} className={i === frame ? "is-on" : undefined} />
						))}
					</span>
				)}
			</div>
			<div>
				<h3>{p.name}</h3>
				<Price p={p} color={color} promos={promos} />
				{model && (
					<p className="looks-model-line">
						Ảnh bộ phối: {model.replace("Mẫu", "người mẫu")}
					</p>
				)}
				<p className="looks-label">
					Màu: <b>{colorLabel(color)}</b>
				</p>
				<div className="looks-colors">
					{colors.map((c) => (
						<button
							type="button"
							key={c}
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
				<p className="looks-label">Size</p>
				{sizes}
				<Link
					className="text-link looks-full"
					href={`/san-pham/${p.slug}?mau=${encodeURIComponent(color)}`}
				>
					Xem trang sản phẩm đầy đủ
					<ArrowUpRight aria-hidden="true" />
				</Link>
			</div>
		</div>
	);
}
