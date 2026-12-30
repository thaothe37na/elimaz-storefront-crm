"use client";
// The hold page /dat-hang/flash/[ref] (Task 217; mockup Task 216 "giu-suat-*"): the checkout page turned into "Hoàn
// tất đơn flash sale". A strip with the hold's end and a red mm:ss clock (from the CRM's expiresAt) instead of the
// steps; the phone fixed (the slot is tied to it, QĐ27); address, carrier, fee, total; "Hoàn tất đặt hàng" (COD); no
// coupon (QĐ6). Time up → "Hết thời gian giữ suất". The order is made only by the CRM (webFlashComplete) [FS15].
import { useEffect, useRef, useState, type RefObject } from "react";
import { colorLabel } from "../features/catalog/swatch";
import { useProducts } from "../features/catalog/use-products";
import {
	recipientSchema,
	shippingOptionsSchema,
} from "../features/checkout/contracts";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import {
	flashCompleteSchema,
	flashHoldSchema,
	type FlashHold as Hold,
	openTime,
	useFlashClock,
} from "../features/flash/client";
import { money } from "../features/format/money";
import {
	HUMAN_CHECK_MESSAGE,
	isHumanCheckCode,
} from "../features/security/human-check";
import { AddressPicker } from "./AddressPicker";
import { Bolt, FlashCells } from "./FlashSale";
import { FormField } from "./FormField";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Image from "./Photo";
import Link from "./SmartLink";

type Option = {
	ref: string;
	carrierName: string;
	serviceName: string;
	customerFee: number;
	fullFee?: number;
	preferred?: true;
	expiresAt: string;
};
/** "20:41" in Vietnam time (UTC+7, no daylight saving). */
const hm = (iso: string) => openTime(iso, Date.parse(iso)).slice(0, 5);

function Expired() {
	return (
		<div className="checkout-page state-page flash-hold-page">
			<StateBlock
				icon="info"
				level={1}
				title="Hết thời gian giữ suất"
				text="Suất đã được trả lại cho đợt flash sale. Nếu đợt còn suất, bạn có thể giữ lại một lần nữa."
				className="flash-expired"
			>
				<Link className="btn btn-buy" href="/flash-sale">
					Quay lại flash sale
				</Link>
				<Link className="btn btn-line" href="/san-pham">
					Xem sản phẩm
				</Link>
			</StateBlock>
		</div>
	);
}

export function FlashHoldPage({ holdRef }: { holdRef: string }) {
	const [hold, setHold] = useState<Hold | null>(null);
	const [status, setStatus] = useState<
		"loading" | "ready" | "missing" | "error"
	>("loading");
	const [reload, setReload] = useState(0);
	// The order was sent and its answer never came (server: CRM_UNAVAILABLE on the hold itself).
	const [unsure, setUnsure] = useState(false);
	const unanswered = useRef(false);
	useEffect(() => {
		const controller = new AbortController();
		commerceRequest(
			`flash/holds/${encodeURIComponent(holdRef)}`,
			flashHoldSchema,
			{
				method: "GET",
				signal: controller.signal,
			},
		)
			.then((h) => {
				setHold(h);
				setStatus("ready");
			})
			.catch((e) => {
				if (controller.signal.aborted) return;
				setUnsure(e instanceof PublicApiError && e.code === "CRM_UNAVAILABLE");
				setStatus(
					e instanceof PublicApiError && e.code === "NOT_FOUND"
						? "missing"
						: "error",
				);
			});
		return () => controller.abort();
	}, [holdRef, reload]);
	if (status === "loading")
		return (
			<div className="checkout-page state-page flash-hold-page">
				<h1 className="sr-only">Hoàn tất đơn flash sale</h1>
				<StateBlock icon="clock" role="status" title="Đang tải suất của bạn…" />
			</div>
		);
	if (status === "error")
		return (
			<div className="checkout-page state-page flash-hold-page">
				<h1 className="sr-only">Hoàn tất đơn flash sale</h1>
				<StateBlock
					icon="info"
					role="alert"
					title={
						unsure
							? "Chưa xác nhận được đơn của bạn."
							: "Chưa tải được suất của bạn."
					}
					text={
						unsure
							? "Đơn đã gửi, ELIMAZ đang chờ kết quả. Không cần đặt lại."
							: "Suất vẫn được giữ tới hết giờ."
					}
				>
					<button
						className="btn btn-dark"
						type="button"
						onClick={() => setReload((x) => x + 1)}
					>
						{unsure ? "Kiểm tra lại" : "Thử lại"}
					</button>
				</StateBlock>
			</div>
		);
	if (status === "missing" || !hold)
		return (
			<div className="checkout-page state-page flash-hold-page">
				<StateBlock
					icon="info"
					level={1}
					title="Không tìm thấy suất giữ"
					text="Suất chỉ mở được trên trình duyệt đã giữ nó."
				>
					<Link className="btn btn-buy" href="/flash-sale">
						Quay lại flash sale
					</Link>
				</StateBlock>
			</div>
		);
	if (hold.status === "completed")
		return <Done code={hold.code ?? ""} total={hold.grandTotal ?? 0} />;
	if (hold.status === "expired") return <Expired />;
	return (
		<HoldForm
			hold={hold}
			unanswered={unanswered}
			onUnanswered={() => setReload((x) => x + 1)}
			onExpired={() => setHold({ ...hold, status: "expired" })}
			onDone={(code, total) =>
				setHold({ ...hold, status: "completed", code, grandTotal: total })
			}
		/>
	);
}

function Done({ code, total }: { code: string; total: number }) {
	return (
		<div className="checkout-page state-page flash-hold-page">
			<StateBlock
				icon="check"
				level={1}
				title="Đặt hàng thành công"
				text={
					<>
						Mã đơn <b>{code}</b> · Tổng {money(total)} · Thanh toán khi nhận
						hàng. ELIMAZ sẽ gọi xác nhận đơn.
					</>
				}
				className="flash-done"
			>
				<Link className="btn btn-buy" href="/san-pham">
					Tiếp tục mua sắm
				</Link>
			</StateBlock>
		</div>
	);
}

function HoldForm({
	hold,
	unanswered,
	onUnanswered,
	onExpired,
	onDone,
}: {
	hold: Hold;
	/** "Hoàn tất" was sent and its answer never came (kept by the page: the form is gone while an error shows). */
	unanswered: RefObject<boolean>;
	/** Its time is up: the server asks the CRM, the page never guesses. */
	onUnanswered: () => void;
	onExpired: () => void;
	onDone: (code: string, total: number) => void;
}) {
	const now = useFlashClock();
	const left = Math.max(0, Date.parse(hold.expiresAt) - now);
	const asked = useRef(false);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		if (left !== 0 || busy) return;
		if (!unanswered.current) {
			onExpired();
			return;
		}
		if (!asked.current) {
			asked.current = true;
			onUnanswered();
			return;
		}
		// Answered (a new `hold`) and still running by the server's clock: ask again, never while one is under way.
		const again = setTimeout(onUnanswered, 3000);
		return () => clearTimeout(again);
	}, [left === 0, busy, hold]);
	const { items } = useProducts([hold.variantId]);
	const product = items[0];
	const variant = product?.variants.find((v) => v.id === hold.variantId);
	const photo = variant
		? product?.galleryByColor[variant.color]?.[0]
		: undefined;
	const [name, setName] = useState("");
	const [address, setAddress] = useState("");
	const [place, setPlace] = useState({ cityId: 0, wardId: 0 });
	const [note, setNote] = useState("");
	const [options, setOptions] = useState<Option[]>([]);
	const [shipping, setShipping] = useState<
		"idle" | "loading" | "ready" | "error"
	>("idle");
	const [selected, setSelected] = useState("");
	const [retry, setRetry] = useState(0);
	const [showErrors, setShowErrors] = useState(false);
	const [error, setError] = useState("");
	const run = useRef(0);
	useEffect(() => {
		const mine = ++run.current;
		setOptions([]);
		setSelected("");
		if (!place.cityId || !place.wardId) {
			setShipping("idle");
			return;
		}
		setShipping("loading");
		const timer = setTimeout(() => {
			commerceRequest("flash/shipping", shippingOptionsSchema, {
				body: {
					ref: hold.ref,
					recipient: { ...place, locationVersion: "v2" },
				},
			})
				.then((r) => {
					if (mine !== run.current) return;
					setOptions(r.options);
					setShipping("ready");
					const first =
						r.options.find((o) => o.preferred) ??
						[...r.options].sort((a, b) => a.customerFee - b.customerFee)[0];
					if (first) setSelected(first.ref);
				})
				.catch((e) => {
					if (mine !== run.current) return;
					if (e instanceof PublicApiError && e.code === "HOLD_EXPIRED")
						onExpired();
					else setShipping("error");
				});
		}, 120);
		return () => clearTimeout(timer);
	}, [place.cityId, place.wardId, retry]);
	const recipient = {
		name: name.trim(),
		mobile: hold.phone,
		address: address.trim(),
		cityId: place.cityId,
		wardId: place.wardId,
		locationVersion: "v2" as const,
	};
	const fieldErrors = {
		name:
			recipient.name.length >= 2
				? undefined
				: "Nhập họ và tên (ít nhất 2 ký tự).",
		address:
			recipient.address.length >= 5 ? undefined : "Nhập số nhà, tên đường.",
		city: place.cityId && place.wardId ? undefined : "Chọn tỉnh và phường/xã.",
	};
	const option = options.find((o) => o.ref === selected);
	const fee = option?.customerFee ?? null;
	const total = hold.salePrice + (fee ?? 0);
	const saved = hold.regularPrice - hold.salePrice;
	async function submit(e: React.FormEvent) {
		e.preventDefault();
		if (busy) return;
		setError("");
		if (
			fieldErrors.name ||
			fieldErrors.address ||
			fieldErrors.city ||
			!recipientSchema.safeParse(recipient).success
		) {
			setShowErrors(true);
			return;
		}
		if (!option || Date.parse(option.expiresAt) <= Date.now()) {
			setError("Chọn một dịch vụ giao hàng trước khi đặt.");
			if (option) setRetry((x) => x + 1);
			return;
		}
		setBusy(true);
		try {
			const r = await commerceRequest("flash/complete", flashCompleteSchema, {
				body: {
					ref: hold.ref,
					recipient,
					shippingOptionRef: option.ref,
					...(note.trim() ? { note: note.trim() } : {}),
				},
			});
			if (r.result === "expired") onExpired();
			else onDone(r.code, r.grandTotal);
		} catch (err) {
			const code = err instanceof PublicApiError ? err.code : "";
			// No answer (network, CRM): the order may exist. The server's own refusals mean it does not.
			if (!code || code === "CRM_UNAVAILABLE" || code === "INVALID_RESPONSE")
				unanswered.current = true;
			if (isHumanCheckCode(code)) setError(HUMAN_CHECK_MESSAGE);
			else if (code === "SHIPPING_OPTION_INVALID") {
				setError(
					"Phí giao hàng vừa cập nhật. Kiểm tra lại dịch vụ giao rồi bấm hoàn tất.",
				);
				setRetry((x) => x + 1);
			} else if (code === "NOT_FOUND")
				setError("Không tìm thấy suất giữ. Vui lòng quay lại flash sale.");
			// The same address resends with the same key: no second order (the CRM keeps the first answer).
			else
				setError(
					"Chưa gửi được đơn. Suất vẫn được giữ; vui lòng bấm hoàn tất lại.",
				);
		} finally {
			setBusy(false);
		}
	}
	const mm = String(Math.floor(left / 60_000)).padStart(2, "0");
	const ss = String(Math.floor((left % 60_000) / 1000)).padStart(2, "0");
	return (
		<div className="checkout-page flash-hold-page">
			<div className="page-h">
				<div
					className="fs-hold"
					role="timer"
					aria-live="off"
					aria-label={`Còn ${mm} phút ${ss} giây`}
				>
					<Bolt />
					<p>
						<b>Suất của bạn được giữ đến {hm(hold.expiresAt)}</b>
						Điền địa chỉ và hoàn tất trước khi hết giờ. Quá giờ, suất được trả
						lại cho đợt.
					</p>
					<FlashCells cells={[mm, ss]} />
				</div>
				<h1 className="h-disp">Hoàn tất đơn flash sale</h1>
			</div>
			<div className="cwrap co2 checkout-layout">
				<aside className="co-sum checkout-summary">
					<details className="summary-toggle" open>
						<summary className="sumtog">
							<Icon name="bag" />
							<span>Đơn hàng (1 món)</span>
							<b className="money">{money(total)}</b>
							<Icon name="down" />
						</summary>
						<div className="sum">
							<h2>Đơn hàng (1 món)</h2>
							<div className="checkout-products">
								<article className="oi">
									<span className="th">
										{photo ? (
											<Image
												src={photo.url}
												alt={product?.name ?? ""}
												fill
												sizes="48px"
											/>
										) : (
											<span className="noimg sm">ELIMAZ</span>
										)}
										<i aria-label="Số lượng 1">1</i>
									</span>
									<span>
										<b>{product?.name ?? hold.saleName}</b>
										{variant && (
											<small>
												{colorLabel(variant.color)} · Size {variant.size}
											</small>
										)}
										<span className="ltag">Giá flash sale</span>
									</span>
									<span className="checkout-price is-sale">
										<b className="money sale">{money(hold.salePrice)}</b>{" "}
										<s className="was">{money(hold.regularPrice)}</s>
									</span>
								</article>
							</div>
							<div className="lp line-pair">
								<span>Tiền hàng</span>
								<span className="money">{money(hold.salePrice)}</span>
							</div>
							<div className="lp line-pair">
								<span>Phí giao hàng</span>
								<span>
									{fee === null ? (
										"Chọn dịch vụ"
									) : fee === 0 ? (
										<span className="fee-free">Miễn phí</span>
									) : (
										<span className="money">{money(fee)}</span>
									)}
								</span>
							</div>
							<div className="lp tot line-pair total">
								<span>{fee === null ? "Tạm tính" : "Tổng"}</span>
								<span className="money" data-testid="flash-total">
									{money(total)}
								</span>
							</div>
							{saved > 0 && (
								<span className="save checkout-saved">
									Bạn tiết kiệm {money(saved)}
								</span>
							)}
							<p className="cod checkout-cod">
								<Icon name="cash" /> Thanh toán khi nhận hàng (COD) · được kiểm
								tra hàng trước khi trả tiền. Đơn flash sale không dùng kèm mã
								giảm giá.
							</p>
						</div>
					</details>
					<div className="odock-slot">
						<div className="odock order-dock">
							<div className="dock-total">
								<small>
									{fee === null ? "Tạm tính" : "Tổng"} · 1 suất flash sale
								</small>
								<b className="money">{money(total)}</b>
								{saved > 0 && (
									<span className="dock-save">Tiết kiệm {money(saved)}</span>
								)}
							</div>
							<button
								type="submit"
								form="flash-form"
								className="btn btn-buy button buy"
								disabled={busy || left === 0}
							>
								{busy ? "Đang gửi…" : "Hoàn tất đặt hàng"}
							</button>
						</div>
					</div>
				</aside>
				<form
					id="flash-form"
					className="checkout-form"
					noValidate
					onSubmit={submit}
				>
					<section className="fsec">
						<h2>
							<i>01</i>Người đặt hàng
						</h2>
						<div className="two">
							<FormField
								id="recipientName"
								label="Họ và tên"
								placeholder="Họ và tên"
								value={name}
								onChange={(e) => setName(e.target.value)}
								required
								minLength={2}
								maxLength={100}
								autoComplete="shipping name"
								error={showErrors ? fieldErrors.name : undefined}
							/>
							<FormField
								id="recipientMobile"
								label="Số điện thoại"
								type="tel"
								value={hold.phone}
								readOnly
								aria-readonly
								className="fs-ro"
								autoComplete="off"
							/>
						</div>
						<p className="fs-ro-h">Đã dùng để giữ suất, không đổi được.</p>
					</section>
					<section className="fsec">
						<h2>
							<i>02</i>Địa chỉ giao hàng
						</h2>
						<AddressPicker
							cityId={place.cityId}
							wardId={place.wardId}
							fieldError={showErrors ? fieldErrors.city : undefined}
							onChange={(cityId, wardId) => setPlace({ cityId, wardId })}
						/>
						<FormField
							id="recipientAddress"
							label="Số nhà, tên đường"
							placeholder="Ví dụ: 12 Nguyễn Trãi"
							value={address}
							onChange={(e) => setAddress(e.target.value)}
							required
							minLength={5}
							maxLength={250}
							autoComplete="shipping street-address"
							error={showErrors ? fieldErrors.address : undefined}
						/>
						<details className="disc checkout-note">
							<summary>
								<Icon name="plus" /> Thêm ghi chú cho đơn hàng
							</summary>
							<label className="sr-only" htmlFor="orderNote">
								Ghi chú
							</label>
							<textarea
								id="orderNote"
								className="inp ta"
								placeholder="Ví dụ: gọi trước khi giao (không bắt buộc)"
								value={note}
								onChange={(e) => setNote(e.target.value)}
								maxLength={500}
							/>
						</details>
					</section>
					<fieldset className="fsec shipping-section" id="shipping-section">
						<legend className="sr-only">Phương thức giao hàng</legend>
						<h2 aria-hidden="true">
							<i>03</i>Phương thức giao hàng
						</h2>
						{shipping === "idle" && (
							<p className="muted shipping-prompt">
								Chọn tỉnh và phường/xã để xem dịch vụ giao hàng.
							</p>
						)}
						{shipping === "loading" && (
							<p className="muted loading shipping-prompt" role="status">
								Đang tìm dịch vụ phù hợp địa chỉ…
							</p>
						)}
						{shipping === "error" && (
							<div className="warnbox shipping-prompt" role="alert">
								<Icon name="info" />
								<span>
									Chưa tải được dịch vụ và phí giao. Thông tin đã nhập vẫn được
									giữ.
								</span>
								<button
									type="button"
									className="btn btn-line sm"
									onClick={() => setRetry((x) => x + 1)}
								>
									Thử lại
								</button>
							</div>
						)}
						{shipping === "ready" && !options.length && (
							<div className="warnbox shipping-prompt" role="status">
								<Icon name="info" />
								<span>
									<b>Chưa có dịch vụ giao phù hợp địa chỉ này.</b> Kiểm tra lại
									địa chỉ hoặc liên hệ ELIMAZ.
								</span>
							</div>
						)}
						{options.length > 0 && (
							<div className="shipopts">
								{options.map((o) => (
									<label
										key={o.ref}
										className={
											"radio2 shipping-option" +
											(selected === o.ref ? " on is-selected" : "")
										}
									>
										<input
											type="radio"
											className="sr-only"
											name="shipping"
											value={o.ref}
											checked={selected === o.ref}
											onChange={() => setSelected(o.ref)}
										/>
										<i />
										<span>
											<b>{o.carrierName}</b>
											<small>{o.serviceName}</small>
										</span>
										<b>
											{o.customerFee === 0 ? "Miễn phí" : money(o.customerFee)}
										</b>
									</label>
								))}
							</div>
						)}
					</fieldset>
					{error && (
						<em className="ferr field-error checkout-error" role="alert">
							{error}
						</em>
					)}
					<p className="fine legal order-legal">
						Bằng việc đặt hàng, bạn đồng ý{" "}
						<Link href="/thong-tin/dieu-khoan">Điều khoản sử dụng</Link> và{" "}
						<Link href="/thong-tin/bao-mat">Chính sách bảo mật</Link>.
					</p>
				</form>
			</div>
		</div>
	);
}
