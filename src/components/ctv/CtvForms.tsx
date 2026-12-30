"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { shareLinks } from "../../features/affiliate/portal";
import { FormField } from "../FormField";
import Link from "../SmartLink";

type Terms = { id: string; title: string; body: string; version: string };
const ERRORS: Record<string, string> = {
	affiliate_phone_taken: "Số điện thoại này đã đăng ký CTV",
	program_closed: "Chương trình đang tạm đóng",
	already_applied: "Tài khoản này đã đăng ký CTV",
	terms_outdated: "Điều khoản vừa được cập nhật, vui lòng tải lại trang",
	link_not_ours: "Chỉ nhận link của elimaz.com.vn",
	login_required: "Vui lòng đăng nhập lại",
	invalid_input: "Thông tin chưa hợp lệ, vui lòng kiểm tra lại",
};
/** One Idempotency-Key per form opening; a new one only after the CRM took the request. */
const newKey = () => crypto.randomUUID();

async function post(op: string, body: Record<string, unknown>) {
	try {
		const res = await fetch(`/api/affiliate/portal/${op}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
		const json = (await res.json()) as {
			ok: boolean;
			error?: string;
			data?: unknown;
		};
		return json.ok
			? { ok: true as const, data: json.data }
			: {
					ok: false as const,
					error:
						ERRORS[json.error ?? ""] ??
						"Chưa gửi được, vui lòng thử lại sau ít phút",
				};
	} catch {
		return {
			ok: false as const,
			error: "Chưa gửi được, vui lòng thử lại sau ít phút",
		};
	}
}

export function TermsText({ terms }: { terms: Terms }) {
	return (
		<div
			className="ctv-terms"
			tabIndex={0}
			aria-label={`Điều khoản ${terms.title}`}
		>
			<h3>{terms.title}</h3>
			{terms.body.split(/\n{2,}/).map((p, i) => (
				<p key={i}>{p}</p>
			))}
		</div>
	);
}

export function CtvApplyForm({
	terms,
	defaults,
}: {
	terms: Terms;
	defaults: { name: string; phone: string; email: string };
}) {
	const router = useRouter();
	const key = useRef(newKey());
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	return (
		<form
			className="account-form"
			onSubmit={async (e) => {
				e.preventDefault();
				if (busy) return;
				const f = new FormData(e.currentTarget);
				setBusy(true);
				setError("");
				const r = await post("apply", {
					key: key.current,
					fullName: String(f.get("fullName") ?? ""),
					phone: String(f.get("phone") ?? ""),
					email: String(f.get("email") ?? ""),
					channels: String(f.get("channels") ?? ""),
					termsId: terms.id,
				});
				setBusy(false);
				if (r.ok) router.refresh();
				else setError(r.error);
			}}
		>
			<FormField
				id="ctvName"
				name="fullName"
				label="Họ và tên"
				defaultValue={defaults.name}
				required
				minLength={2}
				maxLength={120}
			/>
			<FormField
				id="ctvPhone"
				name="phone"
				label="Số điện thoại"
				defaultValue={defaults.phone}
				required
				inputMode="tel"
			/>
			<FormField
				id="ctvEmail"
				name="email"
				label="Email"
				type="email"
				defaultValue={defaults.email}
				maxLength={200}
			/>
			<label className="fld2 form-field" htmlFor="ctvChannels">
				<span>Kênh mạng xã hội (mỗi dòng một link)</span>
				<textarea
					id="ctvChannels"
					name="channels"
					className="inp ta"
					maxLength={1000}
					placeholder="https://www.tiktok.com/@ten-kenh"
				/>
			</label>
			<TermsText terms={terms} />
			<label className="account-consent">
				<input type="checkbox" name="accept" required />
				<span>
					Tôi đã đọc và chấp nhận điều khoản cộng tác viên (phiên bản{" "}
					{terms.version}).
				</span>
			</label>
			{error && (
				<p className="ferr field-error" role="alert">
					{error}
				</p>
			)}
			<button className="btn btn-dark" disabled={busy}>
				{busy ? "Đang gửi…" : "Đăng ký cộng tác viên"}
			</button>
		</form>
	);
}

export function CtvAcceptTerms({ terms }: { terms: Terms }) {
	const router = useRouter();
	const key = useRef(newKey());
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	return (
		<div className="helpbox help-panel" data-testid="ctv-terms-required">
			<h2>Có điều khoản mới cần bạn chấp nhận</h2>
			<TermsText terms={terms} />
			{error && (
				<p className="ferr field-error" role="alert">
					{error}
				</p>
			)}
			<button
				type="button"
				className="btn btn-dark"
				disabled={busy}
				onClick={async () => {
					setBusy(true);
					setError("");
					const r = await post("accept-terms", {
						key: key.current,
						termsId: terms.id,
					});
					setBusy(false);
					if (r.ok) router.refresh();
					else setError(r.error);
				}}
			>
				Tôi chấp nhận điều khoản mới
			</button>
		</div>
	);
}

function CopyButton({ text, label }: { text: string; label: string }) {
	const [done, setDone] = useState(false);
	return (
		<button
			type="button"
			className="btn btn-line"
			aria-label={label}
			onClick={async () => {
				try {
					await navigator.clipboard.writeText(text);
					setDone(true);
					setTimeout(() => setDone(false), 1500);
				} catch {
					/* No clipboard access: the link stays selectable on the page. */
				}
			}}
		>
			{done ? "Đã chép" : "Sao chép"}
		</button>
	);
}

type CtvLink = {
	id: string;
	landingPath: string;
	label: string;
	clicks30d: number;
};
export function CtvLinkTool({
	code,
	origin,
	links,
}: {
	code: string;
	origin: string;
	links: CtvLink[];
}) {
	const router = useRouter();
	const key = useRef(newKey());
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [made, setMade] = useState<string | null>(null);
	const show = (path: string) => {
		const s = shareLinks(origin, code, path);
		return (
			<>
				{[
					["Link ngắn", s.redirect],
					["Link trang kèm mã", s.direct],
				].map(([name, url]) => (
					<div key={name} className="cform">
						<input className="inp" readOnly aria-label={name} value={url} />
						<CopyButton text={url} label={`Chép ${name.toLowerCase()}`} />
					</div>
				))}
			</>
		);
	};
	return (
		<>
			<form
				className="account-form ctv-card"
				onSubmit={async (e) => {
					e.preventDefault();
					if (busy) return;
					const f = new FormData(e.currentTarget);
					setBusy(true);
					setError("");
					const r = await post("create-link", {
						key: key.current,
						input: String(f.get("input") ?? ""),
						label: String(f.get("label") ?? ""),
					});
					setBusy(false);
					if (!r.ok) return setError(r.error);
					key.current = newKey();
					setMade((r.data as { landingPath?: string })?.landingPath ?? null);
					router.refresh();
				}}
			>
				<FormField
					id="ctvLinkUrl"
					name="input"
					label="Dán link trang ELIMAZ"
					placeholder="https://elimaz.com.vn/san-pham/…"
					required
					maxLength={600}
				/>
				<FormField
					id="ctvLinkLabel"
					name="label"
					label="Tên gợi nhớ (không bắt buộc)"
					maxLength={80}
				/>
				{error && (
					<p className="ferr field-error" role="alert">
						{error}
					</p>
				)}
				<button className="btn btn-dark" disabled={busy}>
					{busy ? "Đang tạo…" : "Tạo link"}
				</button>
				<small>Ghi rõ đây là nội dung quảng cáo khi đăng.</small>
			</form>
			{made && (
				<div className="helpbox help-panel" data-testid="ctv-new-link">
					<h2>Link của bạn</h2>
					{show(made)}
				</div>
			)}
			<h2>Link đã tạo</h2>
			{links.length === 0 && <p className="muted">Chưa có link nào.</p>}
			<ul className="ctv-list">
				{links.map((l) => {
					const url = shareLinks(origin, code, l.landingPath).redirect;
					const name = l.label || l.landingPath;
					return (
						<li key={l.id} data-testid="ctv-link-row">
							<div className="ctv-row">
								<b className="ctv-cut">{name}</b>
								<small>
									{l.clicks30d.toLocaleString("vi-VN")} lượt bấm / 30 ngày
								</small>
							</div>
							<small className="ctv-cut">
								{/* Readable form of the address; "Sao chép" copies the real one. */}
								{`${origin.replace(/^https?:\/\//, "")}/r/${code}?to=${l.landingPath}`}
							</small>
							<div className="ctv-two">
								<CopyButton text={url} label={`Sao chép link ${name}`} />
								{/* The page itself, not the CTV's link: opening it here is not a shopper's click. */}
								<Link
									className="btn btn-line"
									href={l.landingPath}
									aria-label={`Mở trang ${name}`}
								>
									Mở trang
								</Link>
							</div>
							<ArchiveButton id={l.id} name={name} />
						</li>
					);
				})}
			</ul>
		</>
	);
}

function ArchiveButton({ id, name }: { id: string; name: string }) {
	const router = useRouter();
	const key = useRef(newKey());
	const [busy, setBusy] = useState(false);
	return (
		<button
			type="button"
			className="lnk"
			aria-label={`Cất link ${name}`}
			disabled={busy}
			onClick={async () => {
				setBusy(true);
				const r = await post("archive-link", { key: key.current, id });
				setBusy(false);
				if (r.ok) router.refresh();
			}}
		>
			Cất link
		</button>
	);
}

/** Shown at once while there is no profile; after that only when the CTV asks to change it. */
export function CtvPayoutForm({ exists }: { exists: boolean }) {
	const [editing, setEditing] = useState(false);
	const router = useRouter();
	const key = useRef(newKey());
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [saved, setSaved] = useState(false);
	if (exists && !editing)
		return (
			<>
				{saved && (
					<p className="account-status" role="status">
						Đã lưu hồ sơ nhận tiền.
					</p>
				)}
				<button
					type="button"
					className="lnk ctv-edit"
					onClick={() => {
						setSaved(false);
						setEditing(true);
					}}
				>
					Sửa hồ sơ nhận tiền
				</button>
			</>
		);
	return (
		<form
			className="account-form ctv-card"
			autoComplete="off"
			onSubmit={async (e) => {
				e.preventDefault();
				if (busy) return;
				const form = e.currentTarget;
				const f = new FormData(form);
				setBusy(true);
				setError("");
				const taxCode = String(f.get("taxCode") ?? "").trim();
				const r = await post("payout-profile", {
					key: key.current,
					idNumber: String(f.get("idNumber") ?? "").trim(),
					...(taxCode ? { taxCode } : {}),
					bankBin: String(f.get("bankBin") ?? "").trim(),
					bankName: String(f.get("bankName") ?? "").trim(),
					bankAccount: String(f.get("bankAccount") ?? "").trim(),
					accountHolder: String(f.get("accountHolder") ?? "").trim(),
					taxCommitment: f.get("taxCommitment") === "on",
				});
				setBusy(false);
				if (!r.ok) return setError(r.error);
				key.current = newKey();
				// The numbers leave the page at once; only the masked copy from the CRM is shown after the refresh.
				form.reset();
				setEditing(false);
				setSaved(true);
				router.refresh();
			}}
		>
			<FormField
				id="ctvId"
				name="idNumber"
				label="Số định danh (12 số)"
				required
				pattern="[0-9]{12}"
				inputMode="numeric"
				maxLength={12}
			/>
			<FormField
				id="ctvTax"
				name="taxCode"
				label="Mã số thuế (không bắt buộc)"
				pattern="([0-9]{10}|[0-9]{13})?"
				inputMode="numeric"
				maxLength={13}
			/>
			<FormField
				id="ctvBin"
				name="bankBin"
				label="Mã BIN ngân hàng (6 số)"
				required
				pattern="[0-9]{6}"
				inputMode="numeric"
				maxLength={6}
			/>
			<FormField
				id="ctvBank"
				name="bankName"
				label="Tên ngân hàng"
				required
				maxLength={120}
			/>
			<FormField
				id="ctvAcc"
				name="bankAccount"
				label="Số tài khoản"
				required
				pattern="[0-9]{6,20}"
				inputMode="numeric"
				maxLength={20}
			/>
			<FormField
				id="ctvHolder"
				name="accountHolder"
				label="Tên chủ tài khoản"
				required
				maxLength={120}
			/>
			<label className="account-consent">
				<input type="checkbox" name="taxCommitment" />
				<span>Tôi có bản cam kết thu nhập</span>
			</label>
			<p className="muted">Hồ sơ cần ELIMAZ xác minh lại sau mỗi lần sửa.</p>
			{error && (
				<p className="ferr field-error" role="alert">
					{error}
				</p>
			)}
			<button className="btn btn-dark" disabled={busy}>
				{busy ? "Đang lưu…" : "Lưu hồ sơ nhận tiền"}
			</button>
		</form>
	);
}
