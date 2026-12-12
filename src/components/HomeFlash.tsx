"use client";
import { useProducts } from "../features/catalog/use-products";
import type { PublicProduct } from "../features/commerce/contracts";
import { money } from "../features/format/money";
import {
	percentOff,
	useCountdown,
	usePromotions,
	variantSale,
} from "../features/promotions/client";
import { Icon } from "./lab/Icon";
import Image from "./Photo";
import { QuickAdd } from "./QuickAdd";
import Link from "./SmartLink";

/** The flash-sale program running now, if the flash feature is on. */
function useRunningFlash() {
	const promotions = usePromotions();
	const now = Date.now();
	return promotions?.flags.flash
		? promotions.programs.find(
				(p) => Date.parse(p.startsAt) <= now && now < Date.parse(p.endsAt),
			)
		: undefined;
}
/** Lab offer strip under the banner: the running sale and how long it lasts; only while one runs. */
export function HomeOffer() {
	const program = useRunningFlash();
	const countdown = useCountdown(program?.endsAt);
	if (!program) return null;
	return (
		// Owner 04/11 (review M2): one clear line — what runs, how long, and where to go.
		<Link className="offer offer-strip" href="/uu-dai">
			<Icon name="gift" />
			<b>{program.name}</b>
			{countdown?.label && (
				<span className="cd">{countdown.label.toLowerCase()}</span>
			)}
			<span className="go">
				Xem ngay <Icon name="arrow" />
			</span>
		</Link>
	);
}
/**
 * Home flash-sale block, right under the banner (owner 04/11: the red strip read as a notice and "Xem ngay" led to one
 * more page; then "sáng, đẹp, nổi bật"): a bright full-width band with soft moving colour, the sale's name and
 * "giảm đến n%", a ticking clock in dark cells, "Xem tất cả", and a row of white sale cards. Only while a program runs: its name and "giảm đến n%", a ticking clock, a row of the pieces on sale with
 * their sale price and quick add, and "Xem tất cả" straight to the list of what is on sale.
 */
export function HomeFlash() {
	const program = useRunningFlash();
	// The products endpoint takes at most 30 variants: enough for one row of cards.
	const ids = program ? Object.keys(program.prices).slice(0, 30) : [];
	const { items } = useProducts(ids);
	const countdown = useCountdown(program?.endsAt);
	if (!program || !items.length) return null;
	const best = Math.max(
		0,
		...items.flatMap((p) =>
			p.variants.map((v) => {
				// The price the card shows (the best running offer for the piece), else this program's own.
				const sale = v.saleUnitPrice ?? program.prices[v.id];
				return sale && v.unitPrice > sale
					? Math.round((1 - sale / v.unitPrice) * 100)
					: 0;
			}),
		),
	);
	const left = countdown?.left ?? 0;
	// "Flash sale 11.11" → "11.11" shown in red; a name without a date shows as is.
	const date = /\s(\S*\d\S*)$/.exec(program.name)?.[1];
	const days = Math.floor(left / 86_400_000);
	const pad = (n: number) => String(n).padStart(2, "0");
	const parts = [
		...(days ? [[String(days), "ngày"]] : []),
		[pad(Math.floor((left % 86_400_000) / 3_600_000)), "giờ"],
		[pad(Math.floor((left % 3_600_000) / 60_000)), "phút"],
		[pad(Math.floor((left % 60_000) / 1000)), "giây"],
	];
	return (
		<section
			className={"fb home-flash" + (left < 86_400_000 ? " last-day" : "")}
			aria-labelledby="home-flash-heading"
		>
			<span className="fb-blob b1" aria-hidden="true" />
			<span className="fb-blob b2" aria-hidden="true" />
			{/* Twinkling sparks drifting up the band (pure decoration). */}
			{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
				<span key={i} className={"fb-spark s" + i} aria-hidden="true" />
			))}
			<div className="fb-in">
				<div className="fb-h">
					<div className="fb-t">
						{/* Owner 05/11, title style F: "⚡ Flash Sale 11.11" — a red bolt, the name in ink with its date (last word with a
						    digit) in red, and a short red bar under it that sweeps in and glints. */}
						<h2 id="home-flash-heading" className="fb-line fb-f">
							{/* A drawn lightning bolt: warm yellow-to-amber fill with a light top edge (owner 05/11). */}
							<span className="fb-bolt-f" aria-hidden="true">
								<svg viewBox="0 0 24 24" className="fb-bolt-svg">
									<defs>
										<linearGradient id="fb-bolt-g" x1="0" y1="0" x2="0" y2="1">
											<stop offset="0" stopColor="#ffe066" />
											<stop offset="0.55" stopColor="#ffc21f" />
											<stop offset="1" stopColor="#f59e0b" />
										</linearGradient>
									</defs>
									<path
										d="M14.2 1.8 4.6 13.4c-.3.4 0 .9.5.9h5.4l-1.7 7.6c-.1.6.6.9 1 .4l9.6-11.6c.3-.4 0-.9-.5-.9h-5.4l1.7-7.6c.1-.6-.6-.9-1-.4Z"
										fill="url(#fb-bolt-g)"
										stroke="#e08a00"
										strokeWidth="0.8"
										strokeLinejoin="round"
									/>
								</svg>
							</span>
							<span className="fb-ttl">
								{date ? (
									<>
										{program.name.slice(0, -date.length).trimEnd()}{" "}
										<b>{date}</b>
									</>
								) : (
									program.name
								)}
							</span>
						</h2>
					</div>
					<div
						className="fb-clock"
						role="timer"
						aria-live="off"
						aria-label={"Kết thúc sau " + (countdown?.label ?? "")}
					>
						<span className="fb-cl">Kết thúc sau</span>
						<span className="fb-cells">
							{parts.map(([n, unit], i) => (
								<span key={unit} className="fb-cell-w">
									{i > 0 && (
										<i className="fb-colon" aria-hidden="true">
											:
										</i>
									)}
									<span className="fb-cell">
										{/* Re-keyed each tick so the number flips in. */}
										<b key={n}>{n}</b>
										<small>{unit}</small>
									</span>
								</span>
							))}
						</span>
					</div>
					<Link className="fb-all" href="/san-pham?collection=flash-sale">
						Xem tất cả <Icon name="arrow" />
					</Link>
				</div>
				<div className="fb-grid">
					{items.slice(0, 5).map((p) => (
						<FlashCard key={p.id} product={p} />
					))}
				</div>
			</div>
		</section>
	);
}

/**
 * Flash card (owner 04/11 "sáng, đẹp, nổi bật"): a white card on the bright band — photo with a red −n% tag and quick
 * add, then the name, the sale price large in red with the old price, "Tiết kiệm …", and "Chỉ còn n chiếc" only when
 * the real stock of the shown colour is 1–5.
 */
function FlashCard({ product }: { product: PublicProduct }) {
	const promotions = usePromotions();
	const color =
		Object.keys(product.galleryByColor).find((c) =>
			product.variants.some((v) => v.color === c && v.available > 0),
		) ?? Object.keys(product.galleryByColor)[0];
	const variant =
		product.variants.find((v) => v.color === color && v.available > 0) ??
		product.variants.find((v) => v.color === color);
	const photo = product.galleryByColor[color]?.[0];
	const sale = variant ? variantSale(promotions, variant) : undefined;
	if (!variant || !sale || sale.price >= variant.unitPrice) return null;
	const off = percentOff(variant.unitPrice, sale.price);
	const left = product.variants
		.filter((v) => v.color === color)
		.reduce((n, v) => n + Math.max(0, v.available), 0);
	const href = `/san-pham/${product.slug}?mau=${encodeURIComponent(color)}`;
	return (
		<article className="fb-c product-card">
			<Link href={href} className="fb-ph" aria-label={product.name}>
				{photo && (
					<Image
						src={photo.url}
						alt={photo.alt}
						fill
						sizes="(min-width:1000px) 16vw, 38vw"
					/>
				)}
				<span className="fb-shine" aria-hidden="true" />
				<span className="fb-pct" aria-hidden="true">
					−{off}%
				</span>
			</Link>
			<QuickAdd product={product} initialColor={color} />
			<div className="fb-i">
				<Link href={href} className="fb-n">
					{product.name}
				</Link>
				<div className="fb-p">
					<b>{money(sale.price)}</b>
					<s>{money(variant.unitPrice)}</s>
				</div>
				{left > 0 && left <= 5 && (
					<span className="fb-stk">Chỉ còn {left} chiếc</span>
				)}
			</div>
		</article>
	);
}

/**
 * The running flash sale as a strip under the banner, in one frame with it (owner 05/11 "gộp lại 1", option C): "⚡ Flash
 * sale" with the programme's best saving, the ticking clock, "Xem tất cả", and up to six small pieces with their sale
 * price. Phones: the pieces scroll sideways. Only while a programme runs.
 */
export function HomeFlashStrip() {
	const program = useRunningFlash();
	const ids = program ? Object.keys(program.prices).slice(0, 30) : [];
	const { items } = useProducts(ids);
	const countdown = useCountdown(program?.endsAt);
	const promotions = usePromotions();
	if (!program || !items.length) return null;
	const cards = items.flatMap((product) => {
		const color =
			Object.keys(product.galleryByColor).find((c) =>
				product.variants.some((v) => v.color === c && v.available > 0),
			) ?? Object.keys(product.galleryByColor)[0];
		const variant =
			product.variants.find((v) => v.color === color && v.available > 0) ??
			product.variants.find((v) => v.color === color);
		const sale = variant ? variantSale(promotions, variant) : undefined;
		if (!variant || !sale || sale.price >= variant.unitPrice) return [];
		return [
			{
				product,
				color,
				photo: product.galleryByColor[color]?.[0],
				price: sale.price,
				list: variant.unitPrice,
				off: percentOff(variant.unitPrice, sale.price),
			},
		];
	});
	if (!cards.length) return null;
	const best = Math.max(...cards.map((c) => c.off));
	const left = countdown?.left ?? 0;
	const pad = (n: number) => String(n).padStart(2, "0");
	const days = Math.floor(left / 86_400_000);
	// 07/11 audit G1-12: days are written out ("4 ngày") — a fourth box read like hours.
	const cells = [
		pad(Math.floor((left % 86_400_000) / 3_600_000)),
		pad(Math.floor((left % 3_600_000) / 60_000)),
		pad(Math.floor((left % 60_000) / 1000)),
	];
	return (
		<section
			className="hfs home-flash-strip"
			aria-labelledby="home-flash-heading"
		>
			<div className="hfs-h">
				{/* Owner 05/11 style C: a red bolt disc, "Flash sale" in red, the programme's short name in ink and its best
				    saving on a light chip. */}
				<h2 id="home-flash-heading" className="hfs-t">
					<span className="hfs-bolt" aria-hidden="true">
						<svg viewBox="0 0 24 24">
							<path
								d="M14.2 1.8 4.6 13.4c-.3.4 0 .9.5.9h5.4l-1.7 7.6c-.1.6.6.9 1 .4l9.6-11.6c.3-.4 0-.9-.5-.9h-5.4l1.7-7.6c.1-.6-.6-.9-1-.4Z"
								fill="currentColor"
							/>
						</svg>
					</span>
					<em>Flash sale</em>
					{program.name.replace(/^flash\s*sale\s*/i, "").trim() && (
						<>
							<span className="hfs-dot" aria-hidden="true" />
							<span className="hfs-pn">
								{program.name.replace(/^flash\s*sale\s*/i, "").trim()}
							</span>
						</>
					)}
					<span className="hfs-chip">−{best}%</span>
				</h2>
				<div
					className="hfs-clock"
					role="timer"
					aria-live="off"
					aria-label={"Kết thúc sau " + (countdown?.label ?? "")}
				>
					<span className="hfs-cl">Kết thúc sau</span>
					{days > 0 && (
						<span className="hfs-days" aria-hidden="true">
							{days} ngày
						</span>
					)}
					<span className="hfs-cells" aria-hidden="true">
						{cells.map((n, i) => (
							<span key={i}>
								{i > 0 && <i>:</i>}
								<b>{n}</b>
							</span>
						))}
					</span>
				</div>
				<Link className="hfs-all" href="/san-pham?collection=flash-sale">
					Xem tất cả <Icon name="arrow" />
				</Link>
			</div>
			<div className="hfs-row">
				{cards.slice(0, 6).map((c) => {
					const href = `/san-pham/${c.product.slug}?mau=${encodeURIComponent(c.color)}`;
					return (
						<div key={c.product.id} className="hfs-w">
							<Link href={href} className="hfs-c">
								<span className="hfs-ph">
									{c.photo && (
										<Image
											src={c.photo.url}
											alt=""
											fill
											sizes="(min-width:760px) 64px, 150px"
										/>
									)}
									<span className="hfs-off">−{c.off}%</span>
								</span>
								<span className="hfs-i">
									<span className="hfs-n">{c.product.name}</span>
									<b className="hfs-p">{money(c.price)}</b>
									<s className="sr-only">{money(c.list)}</s>
								</span>
							</Link>
							{/* Quick add on the piece's photo, as on every other card (approved mock 05/11). */}
							<QuickAdd
								product={c.product}
								initialColor={c.color}
								className="quick tap quick-add hfs-qa"
							/>
						</div>
					);
				})}
			</div>
		</section>
	);
}
