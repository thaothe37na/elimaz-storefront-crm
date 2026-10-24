"use client";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "../FormField";

// Operator area (Task 11): connection health, orders needing a check in Nhanh, checkout pause, web publication, audit.
type Status = {
	integration: {
		mode: string;
		connected: boolean;
		note?: string;
		missingSettings?: string[];
		token?: { expiresAt: string; daysLeft: number; warn: boolean } | null;
		revokedAt?: string | null;
		catalogSyncedAt?: string | null;
		inventorySyncedAt?: string | null;
		lastSyncError?: string | null;
		catalogReview?: number;
		webhooks?: { pending: number; failed: number };
	};
	checkout: { paused: boolean; reason?: string; at?: number; by?: string };
	reviewQueue: {
		orderRef: string;
		intentRef: string;
		status: string;
		failed: string | null;
		createdAt: string | null;
	}[];
};
type Product = {
	slug: string;
	name: string | null;
	code: string | null;
	hidden: boolean;
	reason?: string;
	by?: string;
};
type ContactRequest = {
	ref: string;
	name: string;
	mobile: string;
	orderRef?: string;
	message: string;
	createdAt: string;
	handled: boolean;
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

type DryRunOrder = {
	appOrderId: string;
	createdAt: string;
	summary: {
		recipient: { name: string; mobile: string; address: string };
		lines: {
			nhanhProductId: number;
			name: string | null;
			code: string | null;
			color: string | null;
			size: string | null;
			quantity: number;
			unitPrice: number;
			listPrice?: number;
			lineTotal: number;
		}[];
		merchandiseTotal: number;
		shippingFee: { state: string; amount?: number };
		shipping: { carrierName: string; serviceName: string } | null;
		payableTotal: number | null;
	} | null;
	payload: unknown;
};
export function AdminConsole() {
	const [staff, setStaff] = useState<string | null | undefined>(undefined);
	const [status, setStatus] = useState<Status | null>(null);
	const [products, setProducts] = useState<Product[]>([]);
	const [audit, setAudit] = useState<Audit[]>([]);
	const [contacts, setContacts] = useState<ContactRequest[]>([]);
	const [cases, setCases] = useState<SupportCaseRow[]>([]);
	const [dryRuns, setDryRuns] = useState<DryRunOrder[]>([]);
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		const [s, p, a, c] = await Promise.all([
			api<Status>("status"),
			api<Product[]>("products"),
			api<Audit[]>("audit"),
			api<ContactRequest[]>("contact-requests"),
		]);
		const sc = await api<SupportCaseRow[]>("support-cases");
		setCases(sc.data ?? []);
		const dr = await api<DryRunOrder[]>("dry-run-orders");
		setDryRuns(dr.data ?? []);
		if (s.status === 401) {
			setStaff(null);
			return;
		}
		setStatus(s.data ?? null);
		setProducts(p.data ?? []);
		setAudit(a.data ?? []);
		setContacts(c.data ?? []);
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
					Dành cho nhân viên ELIMAZ. Sản phẩm, tồn kho và đơn hàng vẫn quản lý
					trên Nhanh.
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
				<h2 id="admin-integration">Kết nối Nhanh</h2>
				{!i ? (
					<p>Đang tải…</p>
				) : i.mode === "fixture" ? (
					<p>{i.note}</p>
				) : (
					<dl className="admin-facts">
						<dt>Trạng thái</dt>
						<dd>{i.connected ? "Đã kết nối" : "Chưa kết nối"}</dd>
						{i.missingSettings?.length ? (
							<>
								<dt>Thiếu cấu hình</dt>
								<dd>{i.missingSettings.join(", ")}</dd>
							</>
						) : null}
						<dt>Hạn token</dt>
						<dd className={i.token?.warn ? "field-error" : undefined}>
							{i.token
								? `${time(i.token.expiresAt)} (còn ${i.token.daysLeft} ngày)${i.token.warn ? " — cần cấp quyền lại" : ""}`
								: "Chưa cấp quyền"}
						</dd>
						{i.revokedAt && (
							<>
								<dt>Ứng dụng bị gỡ</dt>
								<dd className="field-error">{time(i.revokedAt)}</dd>
							</>
						)}
						<dt>Đồng bộ sản phẩm</dt>
						<dd>{time(i.catalogSyncedAt)}</dd>
						<dt>Đồng bộ tồn kho</dt>
						<dd>{time(i.inventorySyncedAt)}</dd>
						{i.lastSyncError && (
							<>
								<dt>Lỗi đồng bộ gần nhất</dt>
								<dd className="field-error">{i.lastSyncError}</dd>
							</>
						)}
						<dt>SKU cần kiểm tra</dt>
						<dd>{i.catalogReview ?? 0}</dd>
						<dt>Webhook chờ / lỗi</dt>
						<dd>
							{i.webhooks?.pending ?? 0} / {i.webhooks?.failed ?? 0}
						</dd>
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
							placeholder="Ví dụ: Nhanh đang bảo trì, kiểm kê kho"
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
				<h2 id="admin-review">Đơn cần kiểm tra</h2>
				<p className="muted">
					Website chưa xác nhận được kết quả tạo đơn. Tìm theo mã đơn trong
					Nhanh trước khi liên hệ khách; không tạo lại đơn.
				</p>
				{status?.reviewQueue.length ? (
					<table className="admin-table">
						<thead>
							<tr>
								<th>Mã đơn</th>
								<th>Trạng thái</th>
								<th>Lỗi</th>
								<th>Tạo lúc</th>
							</tr>
						</thead>
						<tbody>
							{status.reviewQueue.map((r) => (
								<tr key={r.intentRef}>
									<td>{r.orderRef}</td>
									<td>
										{r.status === "PROCESSING" ? "Đang kiểm tra" : r.status}
									</td>
									<td>{r.failed ?? "—"}</td>
									<td>{time(r.createdAt)}</td>
								</tr>
							))}
						</tbody>
					</table>
				) : (
					<p>Không có đơn cần kiểm tra.</p>
				)}
			</section>

			{dryRuns.length > 0 && (
				<section className="admin-card" aria-labelledby="admin-dry-run">
					<h2 id="admin-dry-run">Đơn chạy thử (chưa gửi Nhanh)</h2>
					<p className="muted">
						Dữ liệu đúng như website sẽ gửi qua order/add. Dùng để đối chiếu với
						cách nhập đơn trong CRM; không có đơn nào được tạo trong Nhanh.
					</p>
					{dryRuns.map((d) => (
						<details key={d.appOrderId} className="admin-dry-run">
							<summary>
								{d.appOrderId} · {time(d.createdAt)}
								{d.summary?.payableTotal != null &&
									" · " + d.summary.payableTotal.toLocaleString("vi-VN") + "đ"}
							</summary>
							{d.summary && (
								<>
									<p>
										{d.summary.recipient.name} · {d.summary.recipient.mobile}
										<br />
										{d.summary.recipient.address}
									</p>
									<table className="admin-table">
										<thead>
											<tr>
												<th>ID Nhanh</th>
												<th>Sản phẩm</th>
												<th>Phân loại</th>
												<th>SL</th>
												<th>Đơn giá</th>
												<th>Thành tiền</th>
											</tr>
										</thead>
										<tbody>
											{d.summary.lines.map((l) => (
												<tr key={l.nhanhProductId}>
													<td>{l.nhanhProductId}</td>
													<td>
														{l.name ?? "—"}
														{l.code ? " (" + l.code + ")" : ""}
													</td>
													<td>
														{[l.color, l.size].filter(Boolean).join(" / ") ||
															"—"}
													</td>
													<td>{l.quantity}</td>
													<td>
														{l.unitPrice.toLocaleString("vi-VN")}
														{l.listPrice
															? " (giá gốc " +
																l.listPrice.toLocaleString("vi-VN") +
																")"
															: ""}
													</td>
													<td>{l.lineTotal.toLocaleString("vi-VN")}</td>
												</tr>
											))}
										</tbody>
									</table>
									<p>
										Tiền hàng sau giảm:{" "}
										{d.summary.merchandiseTotal.toLocaleString("vi-VN")}đ · Phí
										giao:{" "}
										{d.summary.shippingFee.state === "QUOTED"
											? (d.summary.shippingFee.amount ?? 0).toLocaleString(
													"vi-VN",
												) + "đ"
											: "chờ xác nhận"}
										{d.summary.shipping
											? " (" +
												d.summary.shipping.carrierName +
												" · " +
												d.summary.shipping.serviceName +
												")"
											: ""}
									</p>
								</>
							)}
							<pre className="admin-json">
								{JSON.stringify(d.payload, null, 2)}
							</pre>
						</details>
					))}
				</section>
			)}

			<section className="admin-card" aria-labelledby="admin-products">
				<h2 id="admin-products">Hiển thị sản phẩm trên web</h2>
				<p className="muted">
					Ẩn khỏi website khi ảnh, giá hoặc nội dung chưa đúng. Không thay đổi
					sản phẩm trên Nhanh.
				</p>
				<table className="admin-table">
					<thead>
						<tr>
							<th>Sản phẩm</th>
							<th>Mã</th>
							<th>Trạng thái</th>
							<th />
						</tr>
					</thead>
					<tbody>
						{products.map((p) => (
							<tr key={p.slug}>
								<td>{p.name ?? p.slug}</td>
								<td>{p.code ?? "—"}</td>
								<td>
									{p.hidden ? `Đang ẩn: ${p.reason ?? ""}` : "Đang hiển thị"}
								</td>
								<td>
									{p.hidden ? (
										<button
											type="button"
											className="text-link"
											disabled={busy}
											onClick={() =>
												act(
													"product-visibility",
													{ slug: p.slug, hidden: false },
													"Đã hiển thị lại sản phẩm.",
												)
											}
										>
											Hiển thị lại
										</button>
									) : (
										<button
											type="button"
											className="text-link"
											disabled={busy}
											onClick={() => {
												const reason = window.prompt("Lý do ẩn sản phẩm này?");
												if (reason?.trim())
													void act(
														"product-visibility",
														{
															slug: p.slug,
															hidden: true,
															reason: reason.trim(),
														},
														"Đã ẩn sản phẩm.",
													);
											}}
										>
											Ẩn
										</button>
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</section>

			<section className="admin-card" aria-labelledby="admin-cases">
				<h2 id="admin-cases">Yêu cầu hỗ trợ</h2>
				<p className="muted">
					Ghi nhận quyết định và trả lời khách. Hủy đơn, tạo đơn đổi hoặc hoàn
					tiền vẫn thao tác trên Nhanh.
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

			<section className="admin-card" aria-labelledby="admin-contacts">
				<h2 id="admin-contacts">Yêu cầu liên hệ</h2>
				{contacts.length ? (
					<table className="admin-table">
						<thead>
							<tr>
								<th>Mã</th>
								<th>Khách</th>
								<th>Nội dung</th>
								<th />
							</tr>
						</thead>
						<tbody>
							{contacts.map((c) => (
								<tr key={c.ref}>
									<td>
										{c.ref}
										<br />
										<small>{time(c.createdAt)}</small>
									</td>
									<td>
										{c.name}
										<br />
										<a href={`tel:${c.mobile}`}>{c.mobile}</a>
										{c.orderRef ? (
											<>
												<br />
												Đơn {c.orderRef}
											</>
										) : null}
									</td>
									<td>{c.message}</td>
									<td>
										{c.handled ? (
											"Đã xử lý"
										) : (
											<button
												type="button"
												className="text-link"
												disabled={busy}
												onClick={() =>
													act(
														"contact-handled",
														{ ref: c.ref },
														"Đã đánh dấu xử lý.",
													)
												}
											>
												Đánh dấu đã xử lý
											</button>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				) : (
					<p>Chưa có yêu cầu liên hệ.</p>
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
