"use client";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "../FormField";

// Operator area (Task 11): shop source, orders still on their way, checkout pause, web publication, audit.
type Status = {
	integration: {
		mode: string;
		connected: boolean;
		note?: string;
		missingSettings?: string[];
	};
	checkout: { paused: boolean; reason?: string; at?: number; by?: string };
	reviewQueue: {
		orderRef: string;
		intentRef: string;
		status: string;
		failed: string | null;
		outcome: "waiting" | "refused" | "gave_up";
		untold: boolean;
		createdAt: string | null;
	}[];
};
type SupportCaseRow = {
	ref: string;
	orderRef: string;
	type: string;
	reason: string;
	message: string;
	state: string;
	createdAt: string;
	replies: { ref: string; message: string; from?: string }[];
};
const caseLabels: Record<string, string> = {
	RECEIVED: "Đã tiếp nhận",
	IN_REVIEW: "Đang kiểm tra",
	NEEDS_INFO: "Cần bổ sung",
	CONFIRMED: "Đã xác nhận đổi",
	ITEMS_RECEIVED: "Đã nhận hàng gửi về",
	RESOLVED: "Hoàn tất",
	REJECTED: "Từ chối",
	CANCELLED: "Khách đã hủy",
};
const caseNext: Record<string, string[]> = {
	RECEIVED: ["IN_REVIEW", "NEEDS_INFO", "CONFIRMED", "RESOLVED", "REJECTED"],
	IN_REVIEW: ["NEEDS_INFO", "CONFIRMED", "RESOLVED", "REJECTED"],
	NEEDS_INFO: ["IN_REVIEW", "REJECTED"],
	CONFIRMED: ["ITEMS_RECEIVED", "REJECTED"],
	ITEMS_RECEIVED: ["RESOLVED", "REJECTED"],
};
type Audit = {
	at: string;
	actor: string;
	action: string;
	detail: Record<string, unknown>;
};

const time = (iso?: string | null) =>
	iso ? new Date(iso).toLocaleString("vi-VN") : "Chưa có";
async function api<T>(
	path: string,
	body?: unknown,
): Promise<{ ok: boolean; status: number; data?: T; code?: string }> {
	const r = await fetch(`/api/admin/${path}`, {
		method: body === undefined ? "GET" : "POST",
		credentials: "same-origin",
		cache: "no-store",
		headers:
			body === undefined ? undefined : { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const json = await r.json().catch(() => ({}));
	return {
		ok: r.ok,
		status: r.status,
		data: json.data,
		code: json.error?.code,
	};
}
const errorText: Record<string, string> = {
	INVALID_CREDENTIALS: "Tài khoản hoặc mật khẩu không đúng.",
	RATE_LIMITED: "Thử sai quá nhiều lần. Vui lòng đợi 15 phút.",
	INVALID_INPUT: "Vui lòng nhập đủ thông tin, kể cả lý do.",
	UNAUTHORIZED: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.",
};

type ReviewRow = Status["reviewQueue"][number];
function ReviewTable({
	title,
	note,
	rows,
}: {
	title: string;
	note: string;
	rows: ReviewRow[];
}) {
	if (!rows.length) return null;
	return (
		<>
			<h3>
				{title} ({rows.length})
			</h3>
			<p className="muted">{note}</p>
			<table className="admin-table">
				<thead>
					<tr>
						<th>Mã đơn</th>
						<th>Lỗi</th>
						<th>Báo nhân viên</th>
						<th>Tạo lúc</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((r) => (
						<tr key={r.intentRef}>
							<td>{r.orderRef}</td>
							<td>{r.failed ?? "—"}</td>
							<td>{r.untold ? "Chưa gửi được Telegram" : "—"}</td>
							<td>{time(r.createdAt)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</>
	);
}

export function AdminConsole() {
	const [staff, setStaff] = useState<string | null | undefined>(undefined);
	const [status, setStatus] = useState<Status | null>(null);
	const [audit, setAudit] = useState<Audit[]>([]);
	const [cases, setCases] = useState<SupportCaseRow[]>([]);
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		const [s, a] = await Promise.all([
			api<Status>("status"),
			api<Audit[]>("audit"),
		]);
		const sc = await api<SupportCaseRow[]>("support-cases");
		setCases(sc.data ?? []);
		if (s.status === 401) {
			setStaff(null);
			return;
		}
		setStatus(s.data ?? null);
		setAudit(a.data ?? []);
	}, []);
	useEffect(() => {
		api<{ email: string }>("me").then((r) => {
			setStaff(r.ok && r.data ? r.data.email : null);
			if (r.ok) void load();
		});
	}, [load]);

	async function act(path: string, body: unknown, done: string) {
		setBusy(true);
		setMessage("");
		const r = await api(path, body);
		setBusy(false);
		if (!r.ok) {
			setMessage(
				errorText[r.code ?? ""] ?? "Chưa lưu được thay đổi. Vui lòng thử lại.",
			);
			if (r.status === 401) setStaff(null);
			return false;
		}
		setMessage(done);
		await load();
		return true;
	}

	async function login(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const form = new FormData(e.currentTarget);
		setBusy(true);
		setMessage("");
		const r = await api<{ email: string }>("login", {
			email: form.get("email"),
			password: form.get("password"),
		});
		setBusy(false);
		if (!r.ok || !r.data)
			return setMessage(errorText[r.code ?? ""] ?? "Chưa đăng nhập được.");
		setStaff(r.data.email);
		await load();
	}

	if (staff === undefined)
		return (
			<div className="shell-container admin-console">
				<p>Đang tải…</p>
			</div>
		);
	if (staff === null)
		return (
			<div className="shell-container admin-console admin-login">
				<h1>Quản trị website</h1>
				<p className="muted">
					Dành cho nhân viên ELIMAZ. Sản phẩm, tồn kho và đơn hàng quản lý trên
					CRM.
				</p>
				<form onSubmit={login} className="admin-form">
					<FormField
						id="admin-email"
						name="email"
						type="text"
						label="Tài khoản (email hoặc tên đăng nhập)"
						placeholder="Ví dụ: kho@elimaz.com"
						autoComplete="username"
						required
					/>
					<FormField
						id="admin-password"
						name="password"
						type="password"
						label="Mật khẩu"
						autoComplete="current-password"
						required
					/>
					{message && (
						<p role="alert" className="field-error">
							{message}
						</p>
					)}
					<button className="button" disabled={busy}>
						{busy ? "Đang đăng nhập…" : "Đăng nhập"}
					</button>
				</form>
			</div>
		);

	const i = status?.integration;
	return (
		<div className="shell-container admin-console">
			<div className="admin-head">
				<h1>Quản trị website</h1>
				<p className="muted">
					{staff} ·{" "}
					<button
						type="button"
						className="text-link"
						onClick={() =>
							act("logout", {}, "Đã đăng xuất.").then(() => setStaff(null))
						}
					>
						Đăng xuất
					</button>
				</p>
			</div>
			{message && (
				<p role="status" className="admin-message">
					{message}
				</p>
			)}

			<section className="admin-card" aria-labelledby="admin-integration">
				<h2 id="admin-integration">Nguồn dữ liệu</h2>
				{!i ? (
					<p>Đang tải…</p>
				) : i.mode === "fixture" ? (
					<p>{i.note}</p>
				) : (
					<dl className="admin-facts">
						<dt>Nguồn</dt>
						<dd>{i.note ?? i.mode}</dd>
						<dt>Trạng thái</dt>
						<dd>{i.connected ? "Đã kết nối" : "Chưa kết nối"}</dd>
						{i.missingSettings?.length ? (
							<>
								<dt>Thiếu cấu hình</dt>
								<dd>{i.missingSettings.join(", ")}</dd>
							</>
						) : null}
					</dl>
				)}
			</section>

			<section className="admin-card" aria-labelledby="admin-checkout">
				<h2 id="admin-checkout">Nhận đơn trên website</h2>
				{status?.checkout.paused ? (
					<>
						<p className="field-error">
							Đang tạm dừng: {status.checkout.reason}{" "}
							{status.checkout.by ? `(${status.checkout.by})` : ""}
						</p>
						<button
							type="button"
							className="button"
							disabled={busy}
							onClick={() =>
								act("checkout-pause", { paused: false }, "Đã mở lại nhận đơn.")
							}
						>
							Mở lại nhận đơn
						</button>
					</>
				) : (
					<form
						className="admin-form inline"
						onSubmit={(e) => {
							e.preventDefault();
							const reason = String(
								new FormData(e.currentTarget).get("reason") ?? "",
							);
							void act(
								"checkout-pause",
								{ paused: true, reason },
								"Đã tạm dừng nhận đơn.",
							);
						}}
					>
						<p>
							Đang nhận đơn. Tạm dừng khi kho/CRM có sự cố; đơn đã gửi vẫn được
							kiểm tra tiếp.
						</p>
						<FormField
							id="pause-reason"
							name="reason"
							label="Lý do tạm dừng"
							placeholder="Ví dụ: CRM đang bảo trì, kiểm kê kho"
							required
							maxLength={300}
						/>
						<button className="button secondary" disabled={busy}>
							Tạm dừng nhận đơn
						</button>
					</form>
				)}
			</section>

			<section className="admin-card" aria-labelledby="admin-review">
				<h2 id="admin-review">Đơn chưa vào CRM</h2>
				{status?.reviewQueue.length ? (
					<>
						<ReviewTable
							title="CRM đã từ chối"
							note="Chưa có đơn trong CRM và website không gửi lại. Khách có thể đã đặt lại; nếu chưa, liên hệ khách và tạo đơn mới."
							rows={status.reviewQueue.filter((r) => r.outcome === "refused")}
						/>
						<ReviewTable
							title="Đang chờ CRM trả lời"
							note="Website tự gửi lại cùng mã; không tạo lại đơn. Ô tìm đơn của CRM không nhận mã này, chỉ nhận mã DH, tên hoặc số điện thoại."
							rows={status.reviewQueue.filter((r) => r.outcome === "waiting")}
						/>
						<ReviewTable
							title="Đã ngừng gửi sau một ngày"
							note="CRM chưa từng trả lời nên đơn có thể đã có. Ô tìm đơn của CRM không nhận mã này; đối chiếu theo giờ tạo trước khi tạo đơn mới."
							rows={status.reviewQueue.filter((r) => r.outcome === "gave_up")}
						/>
					</>
				) : (
					<p>Không có đơn cần kiểm tra.</p>
				)}
			</section>

			<section className="admin-card" aria-labelledby="admin-cases">
				<h2 id="admin-cases">Yêu cầu về đơn hàng</h2>
				<p className="muted">
					Ghi nhận quyết định và trả lời khách. Hủy đơn, tạo đơn đổi hoặc hoàn
					tiền thao tác trên CRM.
				</p>
				{cases.length ? (
					cases.map((c) => (
						<details key={c.ref} className="admin-case">
							<summary>
								{c.ref} · Đơn {c.orderRef} · {c.type} ·{" "}
								<strong>{caseLabels[c.state] ?? c.state}</strong>
							</summary>
							<p>{c.message}</p>
							{c.replies.map((r) => (
								<p key={r.ref} className="muted">
									{r.from === "customer" ? "Khách" : "ELIMAZ"}: {r.message}
								</p>
							))}
							{caseNext[c.state] && (
								<form
									className="admin-form"
									onSubmit={(e) => {
										e.preventDefault();
										const f = new FormData(e.currentTarget);
										const state = String(f.get("state") || "") || undefined;
										const message =
											String(f.get("message") || "").trim() || undefined;
										const reason = String(f.get("reason") || "").trim();
										const tracking = String(f.get("tracking") || "").trim();
										const address = String(f.get("address") || "").trim();
										const code = String(f.get("packageCode") || "").trim();
										const deadline = String(f.get("deadline") || "");
										void act(
											"support-case",
											{
												ref: c.ref,
												...(state ? { state } : {}),
												...(message ? { message } : {}),
												...(state === "REJECTED" || tracking
													? {
															outcome: {
																...(reason ? { reason } : {}),
																...(tracking ? { trackingCode: tracking } : {}),
															},
														}
													: {}),
												...(state === "CONFIRMED"
													? {
															shipBack: {
																address,
																packageCode: code,
																deadline: deadline
																	? new Date(deadline).toISOString()
																	: "",
															},
														}
													: {}),
											},
											"Đã cập nhật yêu cầu.",
										);
									}}
								>
									<div className="form-field">
										<label htmlFor={`state-${c.ref}`}>Chuyển trạng thái</label>
										<select id={`state-${c.ref}`} name="state" defaultValue="">
											<option value="">Giữ nguyên (chỉ trả lời)</option>
											{caseNext[c.state].map((s) => (
												<option key={s} value={s}>
													{caseLabels[s]}
												</option>
											))}
										</select>
									</div>
									<div className="form-field">
										<label htmlFor={`msg-${c.ref}`}>
											Trả lời khách (bắt buộc khi cần bổ sung)
										</label>
										<textarea
											id={`msg-${c.ref}`}
											name="message"
											placeholder="Ví dụ: Bạn gửi giúp ảnh tem mác và đường may bị lỗi"
											rows={2}
											maxLength={1000}
										/>
									</div>
									<FormField
										id={`reason-${c.ref}`}
										name="reason"
										label="Lý do từ chối (khi từ chối)"
										placeholder="Ví dụ: Sản phẩm đã qua sử dụng, mất tem"
										maxLength={500}
									/>
									<FormField
										id={`tracking-${c.ref}`}
										name="tracking"
										label="Mã vận đơn đơn đổi (khi hoàn tất)"
										placeholder="Mã vận đơn của hãng giao"
										maxLength={60}
									/>
									{c.type === "EXCHANGE" && (
										<fieldset className="admin-form">
											<legend>Khi xác nhận đổi: hướng dẫn gửi hàng về</legend>
											<FormField
												id={`addr-${c.ref}`}
												name="address"
												label="Địa chỉ nhận hàng gửi về"
												placeholder="Số nhà, đường, phường/xã, tỉnh/thành"
												maxLength={300}
											/>
											<FormField
												id={`pkg-${c.ref}`}
												name="packageCode"
												label="Mã ghi trên gói hàng"
												placeholder="Ví dụ: mã yêu cầu đổi"
												maxLength={40}
											/>
											<FormField
												id={`deadline-${c.ref}`}
												name="deadline"
												type="date"
												label="Gửi trước ngày"
											/>
										</fieldset>
									)}
									<button className="button secondary" disabled={busy}>
										Lưu
									</button>
								</form>
							)}
						</details>
					))
				) : (
					<p>Chưa có yêu cầu hỗ trợ.</p>
				)}
			</section>

			<section className="admin-card" aria-labelledby="admin-audit">
				<h2 id="admin-audit">Nhật ký thao tác</h2>
				<ul className="admin-audit">
					{audit.map((a) => (
						<li key={`${a.at}-${a.action}`}>
							{time(a.at)} · {a.actor} · {a.action}
							{a.detail?.reason ? ` · ${String(a.detail.reason)}` : ""}
							{a.detail?.slug ? ` · ${String(a.detail.slug)}` : ""}
						</li>
					))}
				</ul>
			</section>
		</div>
	);
}
