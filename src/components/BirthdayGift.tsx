"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import { Icon } from "./lab/Icon";
import Link from "./SmartLink";

/**
 * "Sinh nhật của bạn" on the order result page (owner 01/11/2026, mockup "Quà sinh nhật ELIMAZ"; words 29/12/2026:
 * staff choose who gets a gift, so nothing here promises one, an amount or a day). The phone and email
 * of the order are reused (shown masked); only the day and month are asked. Once a phone has a birthday it is never
 * asked again, and "Không, cảm ơn" is remembered for that phone.
 */
const viewSchema = z.discriminatedUnion("state", [
	z.object({ state: z.literal("off") }),
	z.object({
		state: z.enum(["ask", "declined"]),
		phone: z.string(),
		email: z.string().optional(),
	}),
	z.object({
		state: z.literal("saved"),
		day: z.number(),
		month: z.number(),
		zalo: z.boolean(),
		mail: z.boolean(),
	}),
]);
type View = z.infer<typeof viewSchema>;
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

export function BirthdayGift({ orderRef }: { orderRef: string }) {
	const path = `orders/${encodeURIComponent(orderRef)}/birthday`;
	const [view, setView] = useState<View | null>(null);
	const [day, setDay] = useState(""),
		[month, setMonth] = useState(""),
		[zalo, setZalo] = useState(true),
		[mail, setMail] = useState(true),
		[email, setEmail] = useState("");
	const [error, setError] = useState(""),
		[busy, setBusy] = useState(false),
		[justSaved, setJustSaved] = useState(false);
	useEffect(() => {
		let live = true;
		commerceRequest(path, viewSchema)
			.then((v) => live && setView(v))
			.catch(() => {});
		return () => {
			live = false;
		};
	}, [path]);
	if (!view || view.state === "off" || view.state === "declined") return null;
	const channels = (byZalo: boolean, byMail: boolean) =>
		[byZalo && "Zalo", byMail && "email"].filter(Boolean).join(" và ");
	if (view.state === "saved")
		return justSaved ? (
			<section className="bday done birthday-gift is-saved" role="status">
				<Icon name="gift" />
				<div>
					<h2 className="h-disp">
						Đã lưu sinh nhật {view.day}/{view.month}
					</h2>
					<p>{`ELIMAZ có thể gửi quà tặng bạn qua ${channels(view.zalo, view.mail)}.`}</p>
				</div>
			</section>
		) : (
			<p className="msg birthday-gift-known">
				<Icon name="gift" />
				ELIMAZ đã lưu ngày sinh {view.day}/{view.month} của bạn.
			</p>
		);
	const hasEmail = !!view.email;
	const typedEmail = email.trim();
	async function send(body: unknown) {
		setBusy(true);
		setError("");
		try {
			const next = await commerceRequest(path, viewSchema, { body });
			setView(next);
			if (next.state === "saved") setJustSaved(true);
		} catch (e) {
			setError(
				e instanceof PublicApiError && e.code === "CHANNEL_REQUIRED"
					? "Chọn ít nhất một cách nhận tin."
					: "Chưa lưu được. Vui lòng thử lại.",
			);
		} finally {
			setBusy(false);
		}
	}
	function save() {
		const d = Number(day),
			m = Number(month);
		if (!d || !m) return setError("Chọn ngày và tháng sinh.");
		if (d > MONTH_DAYS[m - 1])
			return setError(`Tháng ${m} không có ngày ${d}.`);
		const withMail = hasEmail ? mail : !!typedEmail;
		if (!hasEmail && typedEmail && !emailOk(typedEmail))
			return setError("Email chưa đúng định dạng.");
		if (!zalo && !withMail) return setError("Chọn ít nhất một cách nhận tin.");
		void send({
			day: d,
			month: m,
			zalo,
			mail: withMail,
			...(!hasEmail && typedEmail ? { email: typedEmail } : {}),
		});
	}
	return (
		<section
			className="bday birthday-gift"
			aria-labelledby="birthday-gift-title"
		>
			<div className="bday-h">
				<Icon name="gift" />
				<div>
					<h2 className="h-disp" id="birthday-gift-title">
						Sinh nhật của bạn
					</h2>
					<p>Để lại ngày sinh, ELIMAZ có thể gửi quà tặng bạn.</p>
				</div>
			</div>
			<div className="two birthday-gift-date">
				<label className="fld2">
					<span>Ngày sinh</span>
					<span className="select-wrap">
						<select
							value={day}
							onChange={(e) => (setDay(e.target.value), setError(""))}
						>
							<option value="">Chọn ngày</option>
							{Array.from({ length: 31 }, (_, i) => (
								<option key={i + 1} value={i + 1}>
									{i + 1}
								</option>
							))}
						</select>
						<Icon name="down" />
					</span>
				</label>
				<label className="fld2">
					<span>Tháng sinh</span>
					<span className="select-wrap">
						<select
							value={month}
							onChange={(e) => (setMonth(e.target.value), setError(""))}
						>
							<option value="">Chọn tháng</option>
							{Array.from({ length: 12 }, (_, i) => (
								<option key={i + 1} value={i + 1}>
									Tháng {i + 1}
								</option>
							))}
						</select>
						<Icon name="down" />
					</span>
				</label>
			</div>
			<fieldset className="birthday-gift-channels">
				<legend>Nếu có quà, gửi bạn qua</legend>
				<label className="chk checkbox-row">
					<input
						type="checkbox"
						checked={zalo}
						onChange={(e) => (setZalo(e.target.checked), setError(""))}
					/>
					<span>Zalo số {view.phone}</span>
				</label>
				{hasEmail ? (
					<label className="chk checkbox-row">
						<input
							type="checkbox"
							checked={mail}
							onChange={(e) => (setMail(e.target.checked), setError(""))}
						/>
						<span>Email {view.email}</span>
					</label>
				) : (
					<label className="fld2 birthday-gift-email">
						<span>Thêm email (không bắt buộc)</span>
						<input
							className="inp"
							type="email"
							inputMode="email"
							autoComplete="email"
							placeholder="Email của bạn"
							maxLength={200}
							value={email}
							onChange={(e) => (setEmail(e.target.value), setError(""))}
						/>
					</label>
				)}
			</fieldset>
			{error && (
				<em className="ferr field-error" role="alert">
					{error}
				</em>
			)}
			<div className="row2">
				<button
					type="button"
					className="btn btn-dark"
					disabled={busy}
					onClick={save}
				>
					{busy ? "Đang lưu…" : "Lưu ngày sinh"}
				</button>
				<button
					type="button"
					className="btn btn-line birthday-gift-skip"
					disabled={busy}
					onClick={() => void send({ decline: true })}
				>
					Không, cảm ơn
				</button>
			</div>
			<small className="muted birthday-gift-note">
				ELIMAZ chỉ lưu ngày và tháng, để gửi quà. Bỏ nhận bất cứ lúc nào qua
				liên kết trong tin.{" "}
				<Link href="/thong-tin/bao-mat">Chính sách bảo mật</Link>
			</small>
		</section>
	);
}
