"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { orderSchema, type PublicOrder } from "../features/checkout/contracts";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import {
	HUMAN_CHECK_MESSAGE,
	isHumanCheckCode,
} from "../features/security/human-check";
import {
	CANCEL_MESSAGE_MAX,
	reasons,
	uploadEvidence,
} from "../features/support/client";
import {
	attachmentSchema,
	type ServiceRequest,
	serviceRequestSchema,
	serviceRequestsSchema,
} from "../features/support/contracts";
import { StateBlock } from "./lab/StateBlock";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";
export function SupportForm({
	orderRef,
	initialType = "QUESTION",
}: {
	orderRef: string;
	initialType?: "CANCEL" | "QUESTION";
}) {
	const support = useSupport();
	const [order, setOrder] = useState<PublicOrder | null>(null),
		[loadError, setLoadError] = useState(false),
		[revision, setRevision] = useState(0),
		[type] = useState<"CANCEL" | "QUESTION">(initialType),
		[reason, setReason] = useState<keyof typeof reasons | "">(""),
		[message, setMessage] = useState(""),
		[files, setFiles] = useState<z.infer<typeof attachmentSchema>[]>([]),
		[cases, setCases] = useState<ServiceRequest[]>([]),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[uncertain, setUncertain] = useState(false),
		[checking, setChecking] = useState(false);
	const router = useRouter(),
		photoInput = useRef<HTMLInputElement>(null),
		key = useRef(""),
		sending = useRef(false),
		storageKey = "elimaz-support-key-" + orderRef;
	async function recover() {
		if (!key.current) return;
		setChecking(true);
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
				setUncertain(false);
				setError(
					"Chưa thấy yêu cầu đã nhận. Bạn có thể kiểm tra nội dung và gửi lại.",
				);
			} else {
				setUncertain(true);
				setError("Chưa kiểm tra được kết quả. Vui lòng thử lại.");
			}
		} finally {
			setChecking(false);
		}
	}
	useEffect(() => {
		let live = true;
		setLoadError(false);
		Promise.all([
			commerceRequest("orders/" + encodeURIComponent(orderRef), orderSchema),
			commerceRequest(
				"orders/" + encodeURIComponent(orderRef) + "/service-requests",
				serviceRequestsSchema,
			),
			commerceRequest(
				"orders/" + encodeURIComponent(orderRef) + "/attachments",
				z.array(attachmentSchema),
			),
		])
			.then(([o, c, f]) => {
				if (live) {
					setOrder(o);
					setCases(c);
					setFiles(f);
				}
			})
			.catch(() => {
				if (live) setLoadError(true);
			});
		try {
			key.current = sessionStorage.getItem(storageKey) ?? "";
			if (key.current) {
				setUncertain(true);
				recover();
			}
		} catch {
			/* Storage capability is checked again before submit. */
		}
		return () => {
			live = false;
		};
	}, [orderRef, revision]);
	if (loadError)
		return (
			<div className="narrow2">
				{/* 07/11 audit G3-10: the shared state block, a way to the order lookup and Zalo, no "phiên". */}
				<StateBlock
					icon="lock"
					level={1}
					title="Chưa mở được yêu cầu hỗ trợ"
					text="Liên kết có thể đã hết hạn hoặc được mở trên trình duyệt khác."
					role="alert"
				>
					<Link className="btn btn-dark" href="/tra-cuu">
						Tra cứu đơn hàng
					</Link>
					<a
						className="btn btn-line"
						href={support.zalo}
						target="_blank"
						rel="noopener noreferrer"
					>
						Nhắn Zalo ELIMAZ
					</a>
					<button
						type="button"
						className="lnk"
						onClick={() => setRevision((x) => x + 1)}
					>
						Thử lại
					</button>
				</StateBlock>
			</div>
		);
	if (!order)
		return (
			<div className="narrow2 page-h">
				<h1 className="h-disp">Yêu cầu hỗ trợ</h1>
				<p role="status">Đang tải thông tin đơn…</p>
			</div>
		);
	const reasonKeys = (
		type === "CANCEL"
			? ["CHANGED_MIND", "DUPLICATE", "ADDRESS_CHANGE", "OTHER"]
			: ["QUALITY", "WRONG_ITEM", "OTHER"]
	) as (keyof typeof reasons)[];
	return (
		<div className="narrow2 support-form-shell">
			<Link className="lnk" href={"/don-hang/" + encodeURIComponent(orderRef)}>
				← Quay lại đơn hàng
			</Link>
			<span className="eyebrow support-ref">{order.code ?? orderRef}</span>
			<h1 className="h-disp">
				{type === "CANCEL" ? "Yêu cầu hủy đơn" : "Yêu cầu hỗ trợ"}
			</h1>
			<div className="helpbox support-order">
				<strong>Đơn hàng cần hỗ trợ</strong>
				<p>{order.lines.length} dòng sản phẩm trong đơn</p>
			</div>
			{cases.length > 0 && (
				<details className="disc box support-history">
					<summary>Yêu cầu đã gửi ({cases.length})</summary>
					{cases.map((item) => (
						<Link key={item.ref} href={"/yeu-cau/" + item.ref}>
							{item.ref}
						</Link>
					))}
				</details>
			)}
			<form
				className="support-form"
				onSubmit={async (e) => {
					e.preventDefault();
					if (sending.current) return;
					if (!reason) {
						setError("Vui lòng chọn lý do.");
						return;
					}
					sending.current = true;
					setBusy(true);
					setError("");
					try {
						if (!key.current) key.current = crypto.randomUUID();
						sessionStorage.setItem(storageKey, key.current);
						const result = await commerceRequest(
							"orders/" + encodeURIComponent(orderRef) + "/service-requests",
							serviceRequestSchema,
							{
								body: {
									idempotencyKey: key.current,
									type,
									reason,
									message,
									items: [],
									attachmentRefs: files.map((f) => f.ref),
								},
							},
						);
						sessionStorage.removeItem(storageKey);
						router.push("/yeu-cau/" + result.ref);
					} catch (e) {
						const code = e instanceof PublicApiError ? e.code : "";
						if (isHumanCheckCode(code)) setError(HUMAN_CHECK_MESSAGE);
						else if (
							[
								"INVALID_INPUT",
								"NOT_ELIGIBLE",
								"RATE_LIMITED",
								"INVALID_ATTACHMENT",
								"IDEMPOTENCY_CONFLICT",
							].includes(code)
						) {
							setError(
								code === "NOT_ELIGIBLE"
									? "Chưa thể gửi yêu cầu này. ELIMAZ cần kiểm tra trạng thái đơn trước khi xử lý yêu cầu."
									: code === "IDEMPOTENCY_CONFLICT"
										? "Yêu cầu hỗ trợ đang được xử lý. Xem hồ sơ đang mở trong đơn để tiếp tục, không cần gửi lại."
										: code === "RATE_LIMITED"
											? "Yêu cầu tạm giới hạn. Vui lòng liên hệ ELIMAZ."
											: "Vui lòng kiểm tra lại nội dung và ảnh đính kèm.",
							);
						} else {
							setUncertain(true);
							setError(
								"Chưa xác định được kết quả gửi. Hãy kiểm tra lại yêu cầu để tránh gửi trùng.",
							);
						}
					} finally {
						sending.current = false;
						setBusy(false);
					}
				}}
			>
				<div className="fld2 form-field">
					<label htmlFor="supportReason">Lý do</label>
					<select
						id="supportReason"
						value={reason}
						disabled={busy || uncertain}
						onChange={(e) => setReason(e.target.value as typeof reason)}
					>
						<option value="">Chọn lý do</option>
						{reasonKeys.map((value) => (
							<option key={value} value={value}>
								{reasons[value]}
							</option>
						))}
					</select>
				</div>
				<div className="fld2 form-field">
					<label htmlFor="supportMessage">Mô tả thêm</label>
					<textarea
						id="supportMessage"
						placeholder="Mô tả nhu cầu hoặc vấn đề cần ELIMAZ hỗ trợ..."
						value={message}
						onChange={(e) => setMessage(e.target.value)}
						required
						minLength={5}
						maxLength={type === "CANCEL" ? CANCEL_MESSAGE_MAX : 1000}
						aria-describedby={
							type === "CANCEL" ? "supportMessageHint" : undefined
						}
						disabled={busy || uncertain}
					/>
					{type === "CANCEL" && (
						<small className="muted" id="supportMessageHint">
							Tối đa {CANCEL_MESSAGE_MAX} ký tự.
						</small>
					)}
				</div>
				<div className="fld2 support-upload">
					<button
						type="button"
						className="btn btn-line"
						disabled={busy || uncertain || files.length >= 3}
						onClick={() => photoInput.current?.click()}
					>
						Thêm ảnh đính kèm
					</button>
					<input
						ref={photoInput}
						hidden
						id="supportPhotos"
						type="file"
						aria-label="Ảnh đính kèm"
						accept="image/jpeg,image/png,image/webp"
						multiple
						disabled={busy || uncertain || files.length >= 3}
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
								setError(
									"Chưa tải được ảnh. Các ảnh đã tải vẫn được giữ; bạn có thể thử lại. Không tải được ảnh? Liên hệ ELIMAZ qua Zalo.",
								);
							} finally {
								setBusy(false);
							}
						}}
					/>
					<small className="muted">
						JPG, PNG, WebP · Tối đa 3 ảnh, mỗi ảnh 5 MB.
					</small>
					<div className="upl support-thumbnails">
						{files.map((file, i) => (
							<div key={file.ref}>
								<img
									src={"/commerce/v1/attachments/" + file.ref}
									alt={"Ảnh đính kèm " + (i + 1)}
									width={88}
									height={88}
								/>
								<button
									type="button"
									disabled={busy || uncertain}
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
									Bỏ ảnh {i + 1}
								</button>
							</div>
						))}
					</div>
				</div>
				<p className="warnbox notice">
					ELIMAZ kiểm tra điều kiện trước khi xác nhận. Gửi yêu cầu chưa đồng
					nghĩa đã hủy, đổi hoặc hoàn tiền.
				</p>
				{error && (
					<p className="ferr field-error" role="alert">
						{error}
					</p>
				)}
				{busy && (
					<p className="muted" role="status">
						Nội dung đang được gửi; không cần bấm lại.
					</p>
				)}
				{uncertain ? (
					<button
						type="button"
						className="btn btn-dark"
						disabled={checking || busy}
						onClick={recover}
					>
						{checking ? "Đang kiểm tra…" : "Kiểm tra yêu cầu đã gửi"}
					</button>
				) : (
					<button className="btn btn-dark" disabled={busy}>
						{busy ? "Đang gửi yêu cầu…" : "Gửi yêu cầu"}
					</button>
				)}
			</form>
		</div>
	);
}
