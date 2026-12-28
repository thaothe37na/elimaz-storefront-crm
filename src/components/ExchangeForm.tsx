"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useProducts } from "../features/catalog/use-products";
import { orderSchema, type PublicOrder } from "../features/checkout/contracts";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import {
	HUMAN_CHECK_MESSAGE,
	isHumanCheckCode,
} from "../features/security/human-check";
import {
	type ExchangeReason,
	exchangeReasons,
	exchangeRequestReason,
	uploadEvidence,
} from "../features/support/client";
import {
	attachmentSchema,
	type ExchangeEligibility,
	exchangeEligibilitySchema,
	serviceRequestSchema,
} from "../features/support/contracts";
import { Icon } from "./lab/Icon";
import Image from "./Photo";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";

type Choice = {
	quantity: number;
	reason: ExchangeReason | "";
	mode: "VARIANT" | "OTHER";
	wantVariantId: string;
	note: string;
};
const photoReasons: ExchangeReason[] = ["DEFECT", "WRONG_ITEM"];
const date = (iso: string) =>
	new Intl.DateTimeFormat("vi-VN", {
		dateStyle: "medium",
		timeZone: "Asia/Ho_Chi_Minh",
	}).format(new Date(iso));
/** Per-line exchange request (spec 22/Q06). Creates a request only; staff confirm in the CRM. */
export function ExchangeForm({ orderRef }: { orderRef: string }) {
	const support = useSupport();
	const [order, setOrder] = useState<PublicOrder | null>(null),
		[eligibility, setEligibility] = useState<ExchangeEligibility | null>(null),
		[loadError, setLoadError] = useState(false),
		[revision, setRevision] = useState(0),
		[choices, setChoices] = useState<Record<string, Choice>>({}),
		[files, setFiles] = useState<z.infer<typeof attachmentSchema>[]>([]),
		[message, setMessage] = useState(""),
		[confirmed, setConfirmed] = useState(false),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[showErrors, setShowErrors] = useState(false),
		[uncertain, setUncertain] = useState(false);
	const router = useRouter(),
		photoInput = useRef<HTMLInputElement>(null),
		key = useRef(""),
		sending = useRef(false),
		storageKey = "elimaz-exchange-key-" + orderRef;
	const { items: products } = useProducts(
		order?.lines.map((l) => l.variantId) ?? [],
	);
	useEffect(() => {
		let live = true;
		setLoadError(false);
		const base = "orders/" + encodeURIComponent(orderRef);
		Promise.all([
			commerceRequest(base, orderSchema),
			commerceRequest(
				base + "/exchange-eligibility",
				exchangeEligibilitySchema,
			),
			commerceRequest(base + "/attachments", z.array(attachmentSchema)),
		])
			.then(([o, e, f]) => {
				if (!live) return;
				setOrder(o);
				setEligibility(e);
				setFiles(f);
			})
			.catch(() => {
				if (live) setLoadError(true);
			});
		try {
			key.current = sessionStorage.getItem(storageKey) ?? "";
			if (key.current) setUncertain(true);
		} catch {
			/* Checked again before submit. */
		}
		return () => {
			live = false;
		};
	}, [orderRef, revision, storageKey]);
	async function recover() {
		if (!key.current) return;
		setBusy(true);
		setError("");
		try {
			const result = await commerceRequest(
				"service-requests/recover",
				serviceRequestSchema,
				{ body: { orderRef, idempotencyKey: key.current } },
			);
			sessionStorage.removeItem(storageKey);
			router.replace("/yeu-cau/" + result.ref);
		} catch (e) {
			if (e instanceof PublicApiError && e.code === "NOT_FOUND") {
				sessionStorage.removeItem(storageKey);
				key.current = "";
				setUncertain(false);
				setError("Chưa thấy yêu cầu đã nhận. Bạn có thể kiểm tra và gửi lại.");
			} else setError("Chưa kiểm tra được kết quả. Vui lòng thử lại.");
		} finally {
			setBusy(false);
		}
	}
	const back = (
		<Link className="lnk" href={"/don-hang/" + encodeURIComponent(orderRef)}>
			← Quay lại đơn hàng
		</Link>
	);
	if (loadError)
		return (
			<div className="narrow2 fstate empty-state">
				<h1 className="h-disp">Yêu cầu đổi hàng</h1>
				<p role="alert">
					Chưa kiểm tra được điều kiện đổi của đơn. Vui lòng dùng phiên đã có
					quyền hoặc đăng nhập đúng tài khoản.
				</p>
				<button
					type="button"
					className="btn btn-line"
					onClick={() => setRevision((x) => x + 1)}
				>
					Thử lại
				</button>
				<a
					className="lnk"
					href={support.zalo}
					target="_blank"
					rel="noopener noreferrer"
				>
					Liên hệ ELIMAZ
				</a>
			</div>
		);
	if (!order || !eligibility)
		return (
			<div className="narrow2 page-h">
				<h1 className="h-disp">Yêu cầu đổi hàng</h1>
				<p role="status">Đang kiểm tra điều kiện đổi…</p>
			</div>
		);
	if (!eligibility.eligible)
		return (
			<div className="narrow2 fstate empty-state exchange-closed">
				{back}
				<h1 className="h-disp">Yêu cầu đổi hàng</h1>
				<p role="status" data-testid="exchange-ineligible">
					{eligibility.reason === "EXPIRED" && eligibility.deliveredAt
						? `Đơn đã quá thời hạn đổi ${eligibility.windowDays} ngày (giao thành công ngày ${date(eligibility.deliveredAt)}).`
						: eligibility.reason === "NOTHING_LEFT"
							? "Tất cả sản phẩm trong đơn đã có yêu cầu đổi đang xử lý."
							: "Đơn chưa được giao thành công nên chưa thể gửi yêu cầu đổi."}
				</p>
				<p className="muted">Cần hỗ trợ thêm, nhắn {support.label}.</p>
				<Link className="btn btn-line" href="/thong-tin/doi-san-pham">
					Xem chính sách đổi sản phẩm
				</Link>
			</div>
		);
	const rows = order.lines.map((line) => {
		const product = products.find((p) =>
				p.variants.some((v) => v.id === line.variantId),
			),
			variant = product?.variants.find((v) => v.id === line.variantId),
			state = eligibility.lines.find((l) => l.variantId === line.variantId);
		return {
			line,
			product,
			variant,
			remaining: state?.remaining ?? 0,
			photo: variant && product?.galleryByColor[variant.color]?.[0],
		};
	});
	const open = rows.filter((r) => r.remaining > 0).length;
	const selected = Object.entries(choices);
	const needsPhoto = selected.some(
		([, c]) => c.reason && photoReasons.includes(c.reason),
	);
	const lineError = (c: Choice) =>
		!c.reason
			? "Chọn lý do đổi."
			: c.mode === "VARIANT" && !c.wantVariantId
				? "Chọn size/màu muốn đổi."
				: (c.mode === "OTHER" || c.reason === "OTHER") &&
						c.note.trim().length < 3
					? "Ghi chú mẫu hoặc lý do mong muốn."
					: "";
	const formError = !selected.length
		? "Chọn ít nhất một sản phẩm cần đổi."
		: selected.some(([, c]) => lineError(c))
			? "Vui lòng hoàn tất thông tin cho từng sản phẩm đã chọn."
			: needsPhoto && !files.length
				? "Thêm ít nhất 1 ảnh cho sản phẩm lỗi hoặc giao sai."
				: !confirmed
					? "Vui lòng xác nhận tình trạng sản phẩm."
					: "";
	function update(variantId: string, patch: Partial<Choice>) {
		setChoices((old) => ({
			...old,
			[variantId]: { ...old[variantId], ...patch },
		}));
	}
	async function submit(e: React.FormEvent) {
		e.preventDefault();
		if (sending.current) return;
		if (formError) {
			setShowErrors(true);
			setError(formError);
			return;
		}
		sending.current = true;
		setBusy(true);
		setError("");
		try {
			if (!key.current) key.current = crypto.randomUUID();
			sessionStorage.setItem(storageKey, key.current);
			const items = selected.map(([variantId, c]) => ({
				variantId,
				quantity: c.quantity,
				reason: c.reason as ExchangeReason,
				...(c.mode === "VARIANT" ? { wantVariantId: c.wantVariantId } : {}),
				...(c.note.trim() ? { note: c.note.trim() } : {}),
			}));
			const result = await commerceRequest(
				"orders/" + encodeURIComponent(orderRef) + "/service-requests",
				serviceRequestSchema,
				{
					body: {
						idempotencyKey: key.current,
						type: "EXCHANGE",
						reason: exchangeRequestReason(items.map((i) => i.reason)),
						message:
							message.trim().length >= 5
								? message.trim()
								: `Yêu cầu đổi ${items.reduce((s, i) => s + i.quantity, 0)} sản phẩm`,
						items,
						attachmentRefs: files.map((f) => f.ref),
						conditionConfirmed: true,
					},
				},
			);
			sessionStorage.removeItem(storageKey);
			router.push("/yeu-cau/" + result.ref);
		} catch (err) {
			const code = err instanceof PublicApiError ? err.code : "";
			if (isHumanCheckCode(code)) setError(HUMAN_CHECK_MESSAGE);
			else if (code === "PHOTO_REQUIRED")
				setError("Thêm ít nhất 1 ảnh cho sản phẩm lỗi hoặc giao sai.");
			else if (code === "NOT_ELIGIBLE") {
				setError(
					"Điều kiện đổi của đơn vừa thay đổi. Vui lòng tải lại để kiểm tra.",
				);
				sessionStorage.removeItem(storageKey);
				key.current = "";
			} else if (
				["INVALID_INPUT", "RATE_LIMITED", "INVALID_ATTACHMENT"].includes(code)
			) {
				sessionStorage.removeItem(storageKey);
				key.current = "";
				setError(
					code === "RATE_LIMITED"
						? "Yêu cầu tạm giới hạn. Vui lòng liên hệ ELIMAZ."
						: "Vui lòng kiểm tra lại thông tin và ảnh đính kèm.",
				);
			} else {
				setUncertain(true);
				setError(
					"Chưa xác định được kết quả gửi. Hãy kiểm tra lại để tránh gửi trùng.",
				);
			}
		} finally {
			sending.current = false;
			setBusy(false);
		}
	}
	const disabled = busy || uncertain;
	return (
		<div className="narrow2 support-form-shell exchange-form-shell">
			{back}
			<span className="eyebrow support-ref">{order?.code ?? orderRef}</span>
			<h1 className="h-disp">Yêu cầu đổi hàng</h1>
			{eligibility.deadline && (
				<p className="lead" data-testid="exchange-deadline">
					Hạn gửi yêu cầu: {date(eligibility.deadline)} (
					{eligibility.windowDays} ngày từ khi giao thành công).
				</p>
			)}
			{open < rows.length && (
				<p className="warnbox notice" role="status">
					{open}/{rows.length} sản phẩm có thể đổi.
				</p>
			)}
			<form className="support-form exchange-form" onSubmit={submit} noValidate>
				<fieldset className="exchange-lines">
					<legend>
						<h2 className="h2s">Chọn sản phẩm cần đổi</h2>
					</legend>
					{rows.map(({ line, product, variant, remaining, photo }) => {
						const choice = choices[line.variantId];
						const id = "ex-" + line.variantId;
						const alternatives =
							product?.variants.filter(
								(v) => v.id !== line.variantId && v.available > 0,
							) ?? [];
						const issue = choice && showErrors ? lineError(choice) : "";
						return (
							<div
								key={line.variantId}
								className={
									"exitem exchange-line" +
									(remaining ? "" : " is-disabled") +
									(choice ? " on is-selected" : "")
								}
							>
								<div className="exh exchange-line-head">
									<input
										type="checkbox"
										id={id}
										checked={!!choice}
										disabled={!remaining || disabled}
										onChange={(e) =>
											setChoices((old) => {
												const next = { ...old };
												if (e.target.checked)
													next[line.variantId] = {
														quantity: 1,
														reason: "",
														mode: alternatives.length ? "VARIANT" : "OTHER",
														wantVariantId: "",
														note: "",
													};
												else delete next[line.variantId];
												return next;
											})
										}
									/>
									<span className="th">
										{photo ? (
											<Image src={photo.url} alt="" fill sizes="48px" />
										) : (
											<span className="noimg sm">ELIMAZ</span>
										)}
									</span>
									<label htmlFor={id}>
										<b>{product?.name ?? "Sản phẩm đã đặt"}</b>
										{variant && (
											<small>
												{variant.color} / {variant.size} · Đã mua{" "}
												{line.quantity}
											</small>
										)}
										{!remaining && (
											<small className="muted">
												Đã có yêu cầu đổi đang xử lý
											</small>
										)}
									</label>
								</div>
								{choice && (
									<div className="exb exchange-line-body">
										{remaining > 1 && (
											<div className="fld2 form-field">
												<label htmlFor={id + "-qty"}>Số lượng đổi</label>
												<select
													id={id + "-qty"}
													value={choice.quantity}
													disabled={disabled}
													onChange={(e) =>
														update(line.variantId, {
															quantity: Number(e.target.value),
														})
													}
												>
													{Array.from({ length: remaining }, (_, i) => (
														<option key={i + 1} value={i + 1}>
															{i + 1}
														</option>
													))}
												</select>
											</div>
										)}
										<div className="fld2 form-field">
											<label htmlFor={id + "-reason"}>Lý do đổi</label>
											<select
												id={id + "-reason"}
												value={choice.reason}
												disabled={disabled}
												aria-invalid={
													showErrors && !choice.reason ? true : undefined
												}
												onChange={(e) =>
													update(line.variantId, {
														reason: e.target.value as ExchangeReason,
													})
												}
											>
												<option value="">Chọn lý do</option>
												{(Object.keys(exchangeReasons) as ExchangeReason[]).map(
													(r) => (
														<option key={r} value={r}>
															{exchangeReasons[r]}
														</option>
													),
												)}
											</select>
										</div>
										<fieldset className="fld2 exchange-want">
											<legend>Mong muốn</legend>
											<div className="radios exw">
												{alternatives.length > 0 && (
													<label
														className={
															"radio2" +
															(choice.mode === "VARIANT" ? " on" : "")
														}
													>
														<input
															className="sr-only"
															type="radio"
															name={id + "-mode"}
															checked={choice.mode === "VARIANT"}
															disabled={disabled}
															onChange={() =>
																update(line.variantId, { mode: "VARIANT" })
															}
														/>
														<i />
														<span>
															<b>Đổi size/màu cùng mẫu</b>
														</span>
													</label>
												)}
												<label
													className={
														"radio2" + (choice.mode === "OTHER" ? " on" : "")
													}
												>
													<input
														className="sr-only"
														type="radio"
														name={id + "-mode"}
														checked={choice.mode === "OTHER"}
														disabled={disabled}
														onChange={() =>
															update(line.variantId, {
																mode: "OTHER",
																wantVariantId: "",
															})
														}
													/>
													<i />
													<span>
														<b>Đổi sang mẫu khác</b>
													</span>
												</label>
											</div>
											{choice.mode === "VARIANT" && alternatives.length > 0 && (
												<select
													aria-label="Size/màu muốn đổi"
													value={choice.wantVariantId}
													disabled={disabled}
													onChange={(e) =>
														update(line.variantId, {
															wantVariantId: e.target.value,
														})
													}
												>
													<option value="">Chọn size/màu</option>
													{alternatives.map((v) => (
														<option key={v.id} value={v.id}>
															{v.color} / {v.size}
														</option>
													))}
												</select>
											)}
										</fieldset>
										<div className="fld2 form-field">
											<label htmlFor={id + "-note"}>
												Ghi chú
												{choice.mode === "OTHER" || choice.reason === "OTHER"
													? ""
													: " (không bắt buộc)"}
											</label>
											<textarea
												id={id + "-note"}
												value={choice.note}
												maxLength={300}
												disabled={disabled}
												placeholder={
													choice.mode === "OTHER"
														? "Mẫu, màu, size mong muốn…"
														: "Thông tin thêm cho nhân viên"
												}
												onChange={(e) =>
													update(line.variantId, { note: e.target.value })
												}
											/>
										</div>
										{issue && (
											<p className="ferr field-error" role="alert">
												{issue}
											</p>
										)}
									</div>
								)}
							</div>
						);
					})}
				</fieldset>
				<div className="fld2 support-upload">
					<span className="exchange-photo-label">
						Ảnh sản phẩm{" "}
						{needsPhoto ? (
							<strong>(bắt buộc với sản phẩm lỗi hoặc giao sai)</strong>
						) : (
							"(không bắt buộc)"
						)}
					</span>
					<input
						ref={photoInput}
						hidden
						type="file"
						aria-label="Ảnh sản phẩm"
						accept="image/jpeg,image/png,image/webp"
						multiple
						disabled={disabled || files.length >= 3}
						onChange={async (e) => {
							const chosen = [...(e.target.files ?? [])];
							e.target.value = "";
							if (chosen.length + files.length > 3) {
								setError("Mỗi yêu cầu tối đa 3 ảnh.");
								return;
							}
							if (
								chosen.some(
									(f) =>
										f.size > 5 * 1024 * 1024 ||
										!["image/jpeg", "image/png", "image/webp"].includes(f.type),
								)
							) {
								setError("Chọn ảnh JPG, PNG hoặc WebP, mỗi ảnh tối đa 5 MB.");
								return;
							}
							setBusy(true);
							setError("");
							try {
								for (const file of chosen) {
									const saved = await uploadEvidence(orderRef, file);
									setFiles((old) => [...old, saved]);
								}
							} catch {
								setError("Chưa tải được ảnh. Các ảnh đã tải vẫn được giữ.");
							} finally {
								setBusy(false);
							}
						}}
					/>
					<div className="upl support-thumbnails">
						{files.map((file, i) => (
							<span className="uth" key={file.ref}>
								<img
									src={"/commerce/v1/attachments/" + file.ref}
									alt={"Ảnh sản phẩm " + (i + 1)}
									width={88}
									height={88}
								/>
								<button
									type="button"
									className="tap"
									aria-label={"Bỏ ảnh " + (i + 1)}
									disabled={disabled}
									onClick={async () => {
										setBusy(true);
										try {
											await commerceRequest(
												"orders/" +
													encodeURIComponent(orderRef) +
													"/attachments/" +
													file.ref,
												z.object({ removed: z.literal(true) }),
												{ method: "DELETE" },
											);
											setFiles((old) => old.filter((f) => f.ref !== file.ref));
										} catch {
											setError("Chưa xóa được ảnh. Vui lòng thử lại.");
										} finally {
											setBusy(false);
										}
									}}
								>
									<Icon name="x" />
								</button>
							</span>
						))}
						{files.length < 3 && (
							<button
								type="button"
								className="uadd"
								disabled={disabled}
								onClick={() => photoInput.current?.click()}
							>
								<Icon name="camera" />
								<span>Thêm ảnh</span>
							</button>
						)}
					</div>
					<small className="muted">
						JPG, PNG, WebP · Tối đa 3 ảnh, mỗi ảnh 5 MB.
					</small>
				</div>
				<label className="fld2 form-field" htmlFor="exchangeMessage">
					<span>Thông tin thêm (không bắt buộc)</span>
					<textarea
						id="exchangeMessage"
						placeholder="Ví dụ: Mình muốn đổi sang size lớn hơn vì vòng eo hơi chật"
						value={message}
						maxLength={1000}
						disabled={disabled}
						onChange={(e) => setMessage(e.target.value)}
					/>
				</label>
				<label className="chk account-consent exchange-confirm">
					<input
						type="checkbox"
						checked={confirmed}
						disabled={disabled}
						onChange={(e) => setConfirmed(e.target.checked)}
					/>
					<span>
						Sản phẩm còn nguyên tem nhãn, chưa sử dụng, chưa giặt và chưa chỉnh
						sửa.
					</span>
				</label>
				<p className="warnbox notice">
					Phí giao và tiền chênh lệch (nếu có) được nhân viên xác nhận trước khi
					bạn gửi hàng. Website không hoàn tiền trực tuyến.
				</p>
				{error && (
					<p className="ferr field-error" role="alert">
						{error}
					</p>
				)}
				{uncertain ? (
					<button
						type="button"
						className="btn btn-dark"
						disabled={busy}
						onClick={recover}
					>
						{busy ? "Đang kiểm tra…" : "Kiểm tra yêu cầu đã gửi"}
					</button>
				) : (
					<button className="btn btn-dark" disabled={busy}>
						{busy ? "Đang gửi…" : "Gửi yêu cầu đổi"}
					</button>
				)}
			</form>
		</div>
	);
}
