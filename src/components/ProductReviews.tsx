"use client";
import { Star } from "lucide-react";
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
import Link from "./SmartLink";

type Review = ReviewSummary["reviews"][number];
const fitLabel = { SMALL: "Chật", TRUE: "Vừa", LARGE: "Rộng" } as const;
function Stars({ value, label }: { value: number; label?: string }) {
	return (
		<span
			className="stars"
			role="img"
			aria-label={label ?? `${value} trên 5 sao`}
		>
			{[1, 2, 3, 4, 5].map((i) => (
				<Star
					key={i}
					aria-hidden="true"
					fill={i <= Math.round(value) ? "currentColor" : "none"}
				/>
			))}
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
		[state, setState] = useState<"idle" | "sending" | "sent" | string>("idle");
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
	return (
		<section
			id="danh-gia"
			className="product-reviews shell-container"
			aria-labelledby="reviews-heading"
		>
			<div className="section-head">
				<h2 id="reviews-heading">Đánh giá sản phẩm</h2>
				{signedIn ? (
					<button
						type="button"
						ref={trigger}
						className="text-link"
						onClick={() => {
							setState("idle");
							setOpen(true);
						}}
					>
						Viết đánh giá
					</button>
				) : signedIn === false && accounts ? (
					<Link
						className="text-link"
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
				<p className="muted">Chưa tải được đánh giá.</p>
			) : !summary ? (
				<p className="muted" role="status">
					Đang tải đánh giá…
				</p>
			) : !summary.count ? (
				<div className="reviews-empty">
					<p>Chưa có đánh giá cho sản phẩm này.</p>
					<p className="muted">
						Khách đã nhận hàng có thể chia sẻ cảm nhận về chất liệu và độ vừa
						size.
					</p>
				</div>
			) : (
				<>
					<div className="reviews-summary">
						<div>
							<strong>{summary.average?.toFixed(1)}</strong>
							<Stars value={summary.average ?? 0} />
							<span className="muted">{summary.count} đánh giá</span>
						</div>
						<div className="fit-scale" aria-label="Độ vừa size theo đánh giá">
							{(Object.keys(fitLabel) as Review["fit"][]).map((k) => (
								<div key={k}>
									<span>{fitLabel[k]}</span>
									<span className="fit-bar">
										<span
											style={{
												width: fitTotal
													? `${(summary.fit[k] / fitTotal) * 100}%`
													: 0,
											}}
										/>
									</span>
									<span>{summary.fit[k]}</span>
								</div>
							))}
						</div>
					</div>
					<div
						className="review-filters"
						role="group"
						aria-label="Lọc theo số sao"
					>
						{[0, 5, 4, 3, 2, 1].map((n) => (
							<button
								type="button"
								key={n}
								aria-pressed={stars === n}
								onClick={() => setStars(n)}
							>
								{n ? `${n} sao` : "Tất cả"}
							</button>
						))}
					</div>
					<ul className="review-list">
						{shown.map((r) => (
							<li key={r.id}>
								<div className="review-head">
									<Stars value={r.rating} />
									<strong>{r.authorName}</strong>
									<span className="verified">Đã mua hàng</span>
								</div>
								<p className="review-meta">
									{r.color} / {r.size} · {fitLabel[r.fit]}
									{r.heightCm ? ` · Cao ${r.heightCm} cm` : ""}
									{r.weightKg ? ` · ${r.weightKg} kg` : ""}
								</p>
								<p>{r.body}</p>
							</li>
						))}
						{!shown.length && (
							<li className="muted">Chưa có đánh giá {stars} sao.</li>
						)}
					</ul>
				</>
			)}
			<Dialog
				title="Đánh giá sản phẩm"
				open={open}
				onOpenChange={setOpen}
				returnFocusRef={trigger}
			>
				{state === "sent" ? (
					<div className="inline-state" role="status">
						<h3>Cảm ơn bạn đã đánh giá</h3>
						<p>Đánh giá sẽ hiển thị sau khi ELIMAZ kiểm duyệt.</p>
						<button
							type="button"
							className="button secondary"
							onClick={() => setOpen(false)}
						>
							Đóng
						</button>
					</div>
				) : (
					<form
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
						<p className="review-product">{name}</p>
						<fieldset>
							<legend>Chấm điểm</legend>
							<div className="rating-input">
								{[5, 4, 3, 2, 1].map((n) => (
									<label key={n}>
										<input type="radio" name="rating" value={n} required />
										{n} sao
									</label>
								))}
							</div>
						</fieldset>
						<fieldset>
							<legend>Độ vừa size</legend>
							<div className="rating-input">
								{(Object.keys(fitLabel) as Review["fit"][]).map((k) => (
									<label key={k}>
										<input type="radio" name="fit" value={k} required />
										{fitLabel[k]}
									</label>
								))}
							</div>
						</fieldset>
						<div className="form-field">
							<label htmlFor="reviewVariant">Màu / size đã mua</label>
							<select id="reviewVariant" name="variantId" required>
								{variants.map((v) => (
									<option key={v.id} value={v.id}>
										{v.color} / {v.size}
									</option>
								))}
							</select>
						</div>
						<div className="field-pair">
							<div className="form-field">
								<label htmlFor="reviewHeight">Chiều cao (cm)</label>
								<input
									id="reviewHeight"
									name="heightCm"
									placeholder="Ví dụ: 158"
									type="number"
									min={130}
									max={200}
									inputMode="numeric"
								/>
							</div>
							<div className="form-field">
								<label htmlFor="reviewWeight">Cân nặng (kg)</label>
								<input
									id="reviewWeight"
									name="weightKg"
									placeholder="Ví dụ: 52"
									type="number"
									min={30}
									max={150}
									inputMode="numeric"
								/>
							</div>
						</div>
						<div className="form-field">
							<label htmlFor="reviewBody">Cảm nhận</label>
							<textarea
								id="reviewBody"
								name="body"
								placeholder="Chất liệu, độ vừa size, màu ngoài đời so với ảnh…"
								minLength={10}
								maxLength={1000}
								required
							/>
						</div>
						{state !== "idle" && state !== "sending" && (
							<p className="field-error" role="alert">
								{state}
							</p>
						)}
						<button className="button full" disabled={state === "sending"}>
							{state === "sending" ? "Đang gửi…" : "Gửi đánh giá"}
						</button>
					</form>
				)}
			</Dialog>
		</section>
	);
}
