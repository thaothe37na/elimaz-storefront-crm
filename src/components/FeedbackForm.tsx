"use client";
import { useId, useState } from "react";
import { FEEDBACK_TOPICS } from "../features/feedback/topics";
import {
	HUMAN_CHECK_MESSAGE,
	humanHeaders,
	isHumanCheckCode,
} from "../features/security/human-check";
import { Icon } from "./lab/Icon";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";

const TOPICS = FEEDBACK_TOPICS;
const MOODS = [
	[1, "😞", "Rất tệ"],
	[2, "🙁", "Chưa tốt"],
	[3, "😐", "Bình thường"],
	[4, "🙂", "Tốt"],
	[5, "😍", "Rất tốt"],
] as const;

/**
 * "Góp ý cho ELIMAZ" (owner 05/11, mockup approved 04/11 without photos): topic and text are required; the mood,
 * name, contact and order code are optional. It goes to the admin ("Góp ý khách hàng"; crm mode: the CRM). A hidden
 * field catches bots; the server also checks the human token and allows 5 a hour per client.
 */
export function FeedbackForm({
	topic: startTopic = "product",
	orderRef,
}: {
	topic?: string;
	orderRef?: string;
} = {}) {
	const support = useSupport();
	const id = useId();
	const [topic, setTopic] = useState<string>(startTopic);
	const [mood, setMood] = useState<number | null>(null);
	const [state, setState] = useState<
		"idle" | "sending" | "done" | "error" | "unverified" | "limit"
	>("idle");
	if (state === "done")
		return (
			<div className="narrow2 feedback-page">
				<div className="fb-done" role="status">
					<span className="fb-done-ic">
						<Icon name="check" />
					</span>
					<h1 className="h-disp">Cảm ơn bạn đã góp ý</h1>
					<p>
						ELIMAZ đã nhận và sẽ đọc kỹ. Nếu bạn để lại số điện thoại hoặc
						email, nhân viên sẽ liên hệ khi cần.
					</p>
					<Link className="btn btn-line" href="/san-pham">
						Tiếp tục mua sắm
					</Link>
				</div>
			</div>
		);
	return (
		<div className="feedback-page">
			<div className="fbk">
				<aside className="fbk-side">
					<span className="eyebrow">ELIMAZ · Góp ý</span>
					<h1 className="h-disp">Bạn muốn ELIMAZ làm tốt hơn điều gì?</h1>
					<p>
						Mọi góp ý về sản phẩm, giao hàng hay trang web đều được đội ngũ
						ELIMAZ đọc. Cần hỗ trợ đơn hàng gấp, nhắn Zalo ELIMAZ (8:30–17:30
						hằng ngày).
					</p>
					<a
						className="fbk-zalo"
						href={support.zalo}
						target="_blank"
						rel="noopener noreferrer"
					>
						<Icon name="chat" />
						<span>Cần hỗ trợ đơn hàng?</span>
						<b>Chat Zalo</b>
					</a>
				</aside>
				<form
					className="fbk-form"
					onSubmit={async (e) => {
						e.preventDefault();
						// Safari does not apply minLength to some typed or pasted text: check it here for every browser.
						const area = e.currentTarget.elements.namedItem(
							"body",
						) as HTMLTextAreaElement | null;
						if (area && area.value.trim().length < 10) {
							area.setCustomValidity("Góp ý cần ít nhất 10 ký tự.");
							area.reportValidity();
							return;
						}
						const data = new FormData(e.currentTarget);
						setState("sending");
						const human = await humanHeaders().catch(() => null);
						if (!human) {
							setState("unverified");
							return;
						}
						const text = (k: string) => String(data.get(k) ?? "").trim();
						const response = await fetch("/api/engagement/feedback", {
							method: "POST",
							credentials: "same-origin",
							headers: { "Content-Type": "application/json", ...human },
							body: JSON.stringify({
								topic,
								...(mood ? { mood } : {}),
								body: text("body"),
								name: text("name"),
								contact: text("contact"),
								orderRef: text("orderRef"),
								consent: data.get("consent") === "on",
								website: text("website"),
								page: document.referrer
									? (() => {
											try {
												const u = new URL(document.referrer);
												return u.origin === location.origin
													? u.pathname.slice(0, 300)
													: undefined;
											} catch {
												return undefined;
											}
										})()
									: undefined,
							}),
						}).catch(() => null);
						const code = response?.ok
							? ""
							: (
									(await response?.json().catch(() => null)) as {
										error?: { code?: string };
									} | null
								)?.error?.code;
						setState(
							response?.ok
								? "done"
								: code === "TOO_MANY"
									? "limit"
									: code && isHumanCheckCode(code)
										? "unverified"
										: "error",
						);
					}}
				>
					<fieldset className="fbk-f">
						<legend>Góp ý về</legend>
						<div className="fbk-chips">
							{TOPICS.map(([value, label]) => (
								<button
									key={value}
									type="button"
									className="chip"
									aria-pressed={topic === value}
									onClick={() => setTopic(value)}
								>
									{label}
								</button>
							))}
						</div>
					</fieldset>
					<fieldset className="fbk-f">
						<legend>
							Bạn hài lòng thế nào?{" "}
							<span className="opt">(không bắt buộc)</span>
						</legend>
						<div className="fbk-moods">
							{MOODS.map(([value, face, label]) => (
								<button
									key={value}
									type="button"
									aria-pressed={mood === value}
									aria-label={label}
									onClick={() => setMood(mood === value ? null : value)}
								>
									<i aria-hidden="true">{face}</i>
									<span>{label}</span>
								</button>
							))}
						</div>
					</fieldset>
					<label className="fld2">
						<span>Nội dung góp ý</span>
						<textarea
							className="inp"
							name="body"
							required
							minLength={10}
							maxLength={1000}
							onInput={(e) => e.currentTarget.setCustomValidity("")}
							rows={5}
							placeholder="Ví dụ: Mong ELIMAZ có thêm size XL cho mẫu sơ mi cổ đức…"
						/>
					</label>
					<div className="two">
						<label className="fld2">
							<span>
								Tên <span className="opt">(không bắt buộc)</span>
							</span>
							<input
								className="inp"
								name="name"
								maxLength={80}
								autoComplete="name"
								placeholder="Tên của bạn"
							/>
						</label>
						<label className="fld2">
							<span>
								SĐT hoặc email{" "}
								<span className="opt">(nếu muốn được phản hồi)</span>
							</span>
							<input
								className="inp"
								name="contact"
								maxLength={120}
								autoComplete="tel"
								placeholder="0912 345 678"
							/>
						</label>
					</div>
					<label className="fld2">
						<span>
							Mã đơn hàng <span className="opt">(nếu góp ý về một đơn)</span>
						</span>
						<input
							className="inp"
							name="orderRef"
							maxLength={64}
							defaultValue={orderRef}
							placeholder="DH…"
						/>
					</label>
					{/* Bots fill every field; people never see this one. */}
					<label className="fbk-hp" aria-hidden="true">
						Website
						<input name="website" tabIndex={-1} autoComplete="off" />
					</label>
					<label className="chk" htmlFor={id + "consent"}>
						<input
							id={id + "consent"}
							type="checkbox"
							name="consent"
							required
						/>{" "}
						<span>
							Tôi đồng ý để ELIMAZ dùng thông tin này để phản hồi góp ý (
							<Link href="/thong-tin/bao-mat">Chính sách bảo mật</Link>).
						</span>
					</label>
					{state === "error" && (
						<p className="ferr field-error" role="alert">
							Chưa gửi được. Kiểm tra nội dung (ít nhất 10 ký tự) và thử lại.
						</p>
					)}
					{state === "limit" && (
						<p className="ferr field-error" role="alert">
							Bạn đã gửi nhiều góp ý trong một giờ. Vui lòng thử lại sau.
						</p>
					)}
					{state === "unverified" && (
						<p className="ferr field-error" role="alert">
							{HUMAN_CHECK_MESSAGE}
						</p>
					)}
					<button
						className="btn btn-dark fbk-send"
						disabled={state === "sending"}
					>
						{state === "sending" ? "Đang gửi…" : "Gửi góp ý"}
					</button>
				</form>
			</div>
		</div>
	);
}
