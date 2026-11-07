"use client";
import { useEffect, useRef, useState } from "react";
import type { PublicVariant } from "../features/commerce/contracts";
import {
	type ReviewSummary,
	useReviewSummary,
} from "../features/reviews/summary";
import {
	HUMAN_CHECK_MESSAGE,
	humanHeaders,
	isHumanCheckCode,
} from "../features/security/human-check";
import { Dialog } from "./Dialog";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Link from "./SmartLink";

type Review = ReviewSummary["reviews"][number];
const fitLabel = { SMALL: "Chật", TRUE: "Vừa", LARGE: "Rộng" } as const;
function Stars({
	value,
	label,
	small = false,
}: {
	value: number;
	label?: string;
	small?: boolean;
}) {
	// Lab stars: filled icons for the rounded score, outlined ones after it.
	return (
		<span
			className={"stars" + (small ? " sm" : "")}
			role="img"
			aria-label={label ?? `${value} trên 5 sao`}
		>
			{[1, 2, 3, 4, 5].map((i) =>
				i <= Math.round(value) ? (
					<Icon key={i} name="star" />
				) : (
					<Icon key={i} name="star" className="ico off" />
				),
			)}
		</span>
	);
}
/** Reviews (spec 22/Q02): verified, delivered purchases only; shown after staff approval; no seeded content. */
export function ProductReviews({
	slug,
	name,
	variants,
	accounts = true,
}: {
	slug: string;
	name: string;
	variants: PublicVariant[];
	/** Customer accounts enabled on this site; when off there is no session to ask for. */
	accounts?: boolean;
}) {
	const { summary, failed } = useReviewSummary(slug);
	const [stars, setStars] = useState(0),
		[open, setOpen] = useState(false),
		[signedIn, setSignedIn] = useState<boolean | null>(null),
		[state, setState] = useState<"idle" | "sending" | "sent" | string>("idle"),
		[rating, setRating] = useState(0),
		[fit, setFit] = useState("");
	const trigger = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		let live = true;
		if (accounts)
			fetch("/api/auth/get-session", { credentials: "same-origin" })
				.then((r) => (r.ok ? r.json() : null))
				.then((s) => live && setSignedIn(Boolean(s?.user)))
				.catch(() => live && setSignedIn(false));
		else setSignedIn(false);
		return () => {
			live = false;
		};
	}, [slug, accounts]);
	const shown =
		summary?.reviews.filter((r) => !stars || r.rating === stars) ?? [];
	const fitTotal = summary
		? summary.fit.SMALL + summary.fit.TRUE + summary.fit.LARGE
		: 0;
	const pct = (n: number) => (fitTotal ? Math.round((n / fitTotal) * 100) : 0);
	// Lab reviews (rev): summary with the average and fit bars, star chips, the list; the form in a sheet.
	return (
		<section
			id="danh-gia"
			className="sec wrapx rev product-reviews"
			aria-labelledby="reviews-heading"
		>
			<div className="sec-h">
				<div>
					<span className="eyebrow">
						{summary?.demo ? "Đánh giá minh hoạ" : "Khách đã mua nói gì"}
					</span>
					<h2 className="h-disp" id="reviews-heading">
						Đánh giá sản phẩm
					</h2>
					{summary?.demo && (
						<p className="muted sm reviews-demo-note">
							Đánh giá mẫu để xem giao diện, không phải của khách thật.
						</p>
					)}
				</div>
				{signedIn ? (
					<button
						type="button"
						ref={trigger}
						className="btn btn-line sm"
						onClick={() => {
							setState("idle");
							setRating(0);
							setFit("");
							setOpen(true);
						}}
					>
						Viết đánh giá
					</button>
				) : signedIn === false && accounts ? (
					<Link
						className="btn btn-line sm"
						href={
							"/tai-khoan/dang-nhap?next=" +
							encodeURIComponent("/san-pham/" + slug)
						}
					>
						Đăng nhập để đánh giá
					</Link>
				) : null}
			</div>
			{failed ? (
				<div className="warnbox" role="alert">
					<Icon name="info" />
					<span>Chưa tải được đánh giá.</span>
				</div>
			) : !summary ? (
				<p className="muted" role="status">
					Đang tải đánh giá…
				</p>
			) : !summary.count ? (
				<StateBlock
					icon="star"
					className="reviews-empty"
					title="Chưa có đánh giá cho sản phẩm này."
					text="Khách đã nhận hàng có thể chia sẻ cảm nhận về chất liệu và độ vừa size."
				/>
			) : (
				<>
					<div className="rev-sum reviews-summary">
						<div className="avg">
							<b className="h-disp">
								{summary.average?.toLocaleString("vi-VN", {
									minimumFractionDigits: 1,
									maximumFractionDigits: 1,
								})}
							</b>
							<Stars value={summary.average ?? 0} />
							<span>{summary.count} đánh giá</span>
						</div>
						<div
							className="fit fit-scale"
							aria-label="Độ vừa size theo đánh giá"
						>
							{(Object.keys(fitLabel) as Review["fit"][]).map((k) => (
								<div key={k}>
									<span>{fitLabel[k]}</span>
									<i>
										<b style={{ width: `${pct(summary.fit[k])}%` }} />
									</i>
									<span>{pct(summary.fit[k])}%</span>
								</div>
							))}
						</div>
					</div>
					<div
						className="chips review-filters"
						role="group"
						aria-label="Lọc theo số sao"
					>
						{[0, 5, 4, 3, 2, 1].map((n) => (
							<button
								type="button"
								key={n}
								className="chip"
								aria-pressed={stars === n}
								onClick={() => setStars(n)}
							>
								{n ? `${n} sao` : "Tất cả"}
							</button>
						))}
					</div>
					<div className="rev-list review-list">
						{shown.map((r) => (
							<article key={r.id} className="ri">
								<div className="ri-h">
									<Stars value={r.rating} small />
									<b>{r.authorName}</b>
									{!summary.demo && <span className="ok">Đã mua hàng</span>}
								</div>
								<small>
									{r.color} / {r.size} · {fitLabel[r.fit]}
									{r.heightCm ? ` · Cao ${r.heightCm} cm` : ""}
									{r.weightKg ? ` · ${r.weightKg} kg` : ""}
								</small>
								<p>{r.body}</p>
							</article>
						))}
						{!shown.length && (
							<p className="muted">Chưa có đánh giá {stars} sao.</p>
						)}
					</div>
				</>
			)}
			<Dialog
				title="Đánh giá sản phẩm"
				open={open}
				onOpenChange={setOpen}
				returnFocusRef={trigger}
				variant={state === "sent" ? "dialog" : "standard"}
				footer={
					state === "sent" ? (
						<button
							type="button"
							className="btn btn-dark wide"
							onClick={() => setOpen(false)}
						>
							Đóng
						</button>
					) : (
						<button
							className="btn btn-dark wide"
							type="submit"
							form="review-form"
							disabled={state === "sending"}
						>
							{state === "sending" ? "Đang gửi…" : "Gửi đánh giá"}
						</button>
					)
				}
			>
				{state === "sent" ? (
					<StateBlock
						icon="check"
						role="status"
						title="Cảm ơn bạn đã đánh giá"
						text="Đánh giá sẽ hiển thị sau khi ELIMAZ kiểm duyệt."
					/>
				) : (
					<form
						id="review-form"
						className="review-form"
						onSubmit={async (e) => {
							e.preventDefault();
							const data = new FormData(e.currentTarget);
							const num = (k: string) => {
								const v = Number(data.get(k));
								return v ? v : undefined;
							};
							setState("sending");
							const human = await humanHeaders().catch(() => null);
							if (!human) {
								setState(HUMAN_CHECK_MESSAGE);
								return;
							}
							const response = await fetch("/api/engagement/reviews", {
								method: "POST",
								credentials: "same-origin",
								headers: { "Content-Type": "application/json", ...human },
								body: JSON.stringify({
									slug,
									variantId: String(data.get("variantId")),
									rating: Number(data.get("rating")),
									fit: String(data.get("fit")),
									heightCm: num("heightCm"),
									weightKg: num("weightKg"),
									body: String(data.get("body") ?? ""),
								}),
							}).catch(() => null);
							const code = response
								? (
										(await response.json().catch(() => null)) as {
											error?: { code?: string };
										} | null
									)?.error?.code
								: "NETWORK";
							setState(
								response?.ok
									? "sent"
									: code === "NOT_ELIGIBLE"
										? "Chỉ khách đã nhận hàng sản phẩm này mới có thể đánh giá."
										: code === "ALREADY_REVIEWED"
											? "Bạn đã đánh giá sản phẩm này."
											: code === "INVALID_INPUT"
												? "Vui lòng chọn số sao, độ vừa size và viết tối thiểu 10 ký tự."
												: code && isHumanCheckCode(code)
													? HUMAN_CHECK_MESSAGE
													: "Chưa gửi được đánh giá. Vui lòng thử lại.",
							);
						}}
					>
						<p className="muted sm">{name}</p>
						<fieldset>
							<legend>
								<h3>Chấm điểm</h3>
							</legend>
							<div className="stars pick">
								{[1, 2, 3, 4, 5].map((n) => (
									<label key={n} className={"tap" + (n <= rating ? " on" : "")}>
										<input
											type="radio"
											className="sr-only"
											name="rating"
											value={n}
											required
											checked={rating === n}
											onChange={() => setRating(n)}
										/>
										<Icon name="star" />
										<span className="sr-only">{n} sao</span>
									</label>
								))}
							</div>
						</fieldset>
						<fieldset>
							<legend>
								<h3>Độ vừa size</h3>
							</legend>
							<div className="seg2">
								{(Object.keys(fitLabel) as Review["fit"][]).map((k) => (
									<label key={k} className={fit === k ? "on" : undefined}>
										<input
											type="radio"
											className="sr-only"
											name="fit"
											value={k}
											required
											checked={fit === k}
											onChange={() => setFit(k)}
										/>
										{fitLabel[k]}
									</label>
								))}
							</div>
						</fieldset>
						<label className="fld2">
							<span>Màu / size đã mua</span>
							<span className="select-wrap">
								<select id="reviewVariant" name="variantId" required>
									{variants.map((v) => (
										<option key={v.id} value={v.id}>
											{v.color} / {v.size}
										</option>
									))}
								</select>
								<Icon name="down" />
							</span>
						</label>
						<div className="two">
							<label className="fld2">
								<span>Chiều cao (cm)</span>
								<input
									className="inp"
									id="reviewHeight"
									name="heightCm"
									placeholder="Ví dụ: 158"
									type="number"
									min={130}
									max={200}
									inputMode="numeric"
								/>
							</label>
							<label className="fld2">
								<span>Cân nặng (kg)</span>
								<input
									className="inp"
									id="reviewWeight"
									name="weightKg"
									placeholder="Ví dụ: 52"
									type="number"
									min={30}
									max={150}
									inputMode="numeric"
								/>
							</label>
						</div>
						<label className="fld2">
							<span>Cảm nhận</span>
							<textarea
								className="inp ta"
								id="reviewBody"
								name="body"
								placeholder="Chất liệu, độ vừa size, màu ngoài đời so với ảnh…"
								minLength={10}
								maxLength={1000}
								required
							/>
						</label>
						{state !== "idle" && state !== "sending" && (
							<p className="ferr field-error" role="alert">
								{state}
							</p>
						)}
					</form>
				)}
			</Dialog>
		</section>
	);
}
