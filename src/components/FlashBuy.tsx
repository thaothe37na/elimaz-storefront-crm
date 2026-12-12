"use client";
// Product page flash sale (Task 217; mockup Task 216 "pdp-*" and "sdt-*"): the flash panel in place of the price, one
// "Mua ngay giá flash" button (no cart, no quantity, no coupon: QĐ6, behaviour 9), and the "Giữ suất flash sale" box
// asking for the phone number first (FS18) with the automatic retries while the CRM is busy (QĐ21, FS04).
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { colorLabel } from "../features/catalog/swatch";
import type {
	PublicProduct,
	PublicVariant,
} from "../features/commerce/contracts";
import {
	type BuyProgress,
	buyWithRetries,
	FLASH_MAX_TRIES,
	type FlashBuyAnswer,
	type FlashItem,
	type FlashSale,
	flashFor,
	openTime,
	percent,
	useFlashState,
} from "../features/flash/client";
import { money } from "../features/format/money";
import { Dialog } from "./Dialog";
import { Bolt, FlashClock, PausedNote } from "./FlashSale";
import Image from "./Photo";

const LIMIT_KEY = "elimaz-flash-limit-v1";
function limitReached(itemId: string) {
	try {
		return (
			JSON.parse(sessionStorage.getItem(LIMIT_KEY) ?? "[]") as unknown[]
		).includes(itemId);
	} catch {
		return false;
	}
}
function markLimit(itemId: string) {
	try {
		const list = JSON.parse(sessionStorage.getItem(LIMIT_KEY) ?? "[]");
		const next = Array.isArray(list)
			? [...list.filter((x) => typeof x === "string"), itemId]
			: [itemId];
		sessionStorage.setItem(LIMIT_KEY, JSON.stringify(next.slice(-50)));
	} catch {
		/* private mode: the CRM still refuses a second slot */
	}
}

export type ProductFlash =
	| { mode: "none" }
	| { mode: "paused" }
	| {
			mode: "running" | "upcoming" | "out" | "limit";
			sale: FlashSale;
			item: FlashItem;
			now: number;
	  };
/**
 * The flash offer for the piece shown: the chosen variant, or (no size chosen yet) the colour's first flash variant.
 * "out" and "limit" keep the regular price and buttons (behaviour 6 and 9). `on` false: flash sale off, nothing.
 */
export function useProductFlash(
	on: boolean,
	product: PublicProduct,
	color: string,
	variant: PublicVariant | undefined,
): ProductFlash & { markLimit: (itemId: string) => void } {
	const { state, now, lastGood } = useFlashState(on);
	const [limits, setLimits] = useState(0);
	const mark = (itemId: string) => {
		markLimit(itemId);
		setLimits((x) => x + 1);
	};
	void limits;
	if (!on || !state || state === "off")
		return { mode: "none", markLimit: mark };
	const ids = variant
		? [variant.id]
		: product.variants.filter((v) => v.color === color).map((v) => v.id);
	// Paused: the note only on a piece the last good answer had on sale (other products say nothing) [FS11].
	if (state.paused)
		return lastGood && ids.some((id) => flashFor(lastGood, id, now))
			? { mode: "paused", markLimit: mark }
			: { mode: "none", markLimit: mark };
	for (const id of ids) {
		const f = flashFor(state, id, now);
		if (!f) continue;
		if (f.phase === "upcoming")
			return {
				mode: "upcoming",
				sale: f.sale,
				item: f.item,
				now,
				markLimit: mark,
			};
		if (f.item.soldOut)
			return { mode: "out", sale: f.sale, item: f.item, now, markLimit: mark };
		if (limitReached(f.item.id))
			return {
				mode: "limit",
				sale: f.sale,
				item: f.item,
				now,
				markLimit: mark,
			};
		return {
			mode: "running",
			sale: f.sale,
			item: f.item,
			now,
			markLimit: mark,
		};
	}
	return { mode: "none", markLimit: mark };
}

/** The flash panel in the buy box (replaces the price for running / upcoming; under the regular price otherwise). */
export function FlashPanel({ flash }: { flash: ProductFlash }) {
	if (flash.mode === "none") return null;
	if (flash.mode === "paused")
		return (
			<PausedNote text="Flash sale đang tạm ngưng. Bạn vẫn mua được sản phẩm này với giá thường." />
		);
	const { sale, item, now } = flash;
	const head = (label: string, clock: React.ReactNode) => (
		<div className="fs-pdp-h">
			<b>
				<Bolt />
				{label}
			</b>
			{clock}
		</div>
	);
	const endClock = (
		<FlashClock label="Kết thúc sau" target={sale.endsAt} now={now} />
	);
	if (flash.mode === "out")
		return (
			<div className="fs-pdp is-out flash-panel" data-state="out">
				{head("Flash sale · Hết suất", endClock)}
				<div className="fs-sold">
					<div className="fs-bar" aria-hidden="true">
						<i style={{ width: "100%" }} />
					</div>
					<span className="fs-lab">
						Đã bán{" "}
						<b>
							{item.quantity}/{item.quantity}
						</b>{" "}
						suất giá {money(item.salePrice)}
					</span>
				</div>
				<p className="fs-pdp-note">
					Có thể mở lại nếu người giữ suất không hoàn tất trong{" "}
					{item.holdMinutes} phút. Bạn vẫn mua được với giá thường ở dưới.
				</p>
			</div>
		);
	if (flash.mode === "limit")
		return (
			<div className="fs-pdp is-out flash-panel" data-state="limit">
				{head("Flash sale", endClock)}
				<p className="fs-pdp-note">
					<b>Bạn đã mua đủ số lượng cho phép</b> ({item.perCustomerLimit} suất
					giá {money(item.salePrice)} cho món này). Bạn vẫn mua thêm được với
					giá thường ở dưới.
				</p>
			</div>
		);
	const sold = item.quantity - item.remaining;
	return (
		<div
			className="fs-pdp price product-price sale-price flash-panel"
			data-state={flash.mode}
		>
			{head(
				"Flash sale",
				flash.mode === "upcoming" ? (
					<FlashClock label="Bắt đầu sau" target={sale.startsAt} now={now} />
				) : (
					endClock
				),
			)}
			<div>
				<span className="money sale">{money(item.salePrice)}</span>{" "}
				<span className="pd-was">
					<s className="was">{money(item.regularPrice)}</s>
					<span className="pct discount-pill">−{percent(item)}%</span>
				</span>
			</div>
			{flash.mode === "upcoming" ? (
				<p className="fs-lim">
					<b>{item.quantity} suất</b> · Mỗi khách tối đa {item.perCustomerLimit}{" "}
					suất
				</p>
			) : (
				<div className="fs-sold">
					<div className="fs-bar" aria-hidden="true">
						<i
							style={{ width: `${Math.round((sold / item.quantity) * 100)}%` }}
						/>
					</div>
					<span className="fs-lab">
						Đã bán{" "}
						<b>
							{sold}/{item.quantity}
						</b>{" "}
						· còn {item.remaining} suất · mỗi khách tối đa{" "}
						{item.perCustomerLimit}
					</span>
				</div>
			)}
		</div>
	);
}

/** The single buy button's label and the line under it while a flash price shows. */
export function flashButton(flash: ProductFlash) {
	if (flash.mode === "running")
		return {
			label: "Mua ngay giá flash",
			disabled: false,
			note: "Món flash sale được đặt riêng, không qua giỏ hàng và không dùng kèm mã giảm giá.",
		};
	if (flash.mode === "upcoming")
		return {
			label: `Mở bán lúc ${openTime(flash.sale.startsAt, flash.now).split(" ")[0]}`,
			disabled: true,
			note: `Giá flash chỉ áp dụng khi đợt mở. Trước giờ mở, giá thường là ${money(flash.item.regularPrice)}.`,
		};
	return null;
}

type SheetState =
	| { kind: "phone"; error?: boolean }
	| { kind: "busy"; attempt: number; waitMs: number }
	| {
			kind:
				| "sold_out"
				| "over_limit"
				| "too_fast"
				| "failed"
				| "not_open"
				| "paused";
	  };

/** "Giữ suất flash sale": the phone number, then one click with automatic retries; a slot opens the hold page. */
export function FlashSheet({
	open,
	onOpenChange,
	product,
	variant,
	sale,
	item,
	onLimit,
	onRegular,
	returnFocusRef,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	product: PublicProduct;
	variant: PublicVariant;
	sale: FlashSale;
	item: FlashItem;
	onLimit: (itemId: string) => void;
	/** "Mua giá thường" after "Vừa hết suất" (only when regular stock is left). */
	onRegular?: () => void;
	returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
	const router = useRouter();
	const [phone, setPhone] = useState("");
	const [state, setState] = useState<SheetState>({ kind: "phone" });
	const [left, setLeft] = useState(0);
	const sending = useRef(false);
	const [wide, setWide] = useState(false);
	useEffect(() => {
		const media = matchMedia("(min-width: 760px)");
		setWide(media.matches);
		const on = () => setWide(media.matches);
		media.addEventListener("change", on);
		return () => media.removeEventListener("change", on);
	}, []);
	useEffect(() => {
		if (open) setState({ kind: "phone" });
	}, [open]);
	// "… n giây" counts down the wait before the next automatic try.
	useEffect(() => {
		if (state.kind !== "busy") return;
		const end = Date.now() + state.waitMs;
		setLeft(Math.ceil(state.waitMs / 1000));
		const id = setInterval(
			() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))),
			250,
		);
		return () => clearInterval(id);
	}, [state]);
	async function hold() {
		if (sending.current) return;
		// Same rule as the server (server/crm/flash.ts normalizePhone): spaces, dots, dashes, +84/84 accepted.
		let clean = phone.replace(/[\s.\-()]/g, "");
		if (/^\+?84\d{9}$/.test(clean)) clean = "0" + clean.replace(/^\+?84/, "");
		if (!/^0\d{9}$/.test(clean)) {
			setState({ kind: "phone", error: true });
			return;
		}
		sending.current = true;
		setState({ kind: "busy", attempt: 1, waitMs: 0 });
		const answer: FlashBuyAnswer = await buyWithRetries(
			{ saleId: sale.id, itemId: item.id, phone: clean },
			(p: BuyProgress) => {
				if (p.kind === "trying")
					setState({ kind: "busy", attempt: p.attempt, waitMs: p.waitMs });
			},
		);
		sending.current = false;
		if (answer.result === "bought") {
			router.push(`/dat-hang/flash/${encodeURIComponent(answer.ref)}`);
			return;
		}
		if (answer.result === "over_limit") onLimit(item.id);
		setState(
			answer.result === "phone_invalid"
				? { kind: "phone", error: true }
				: answer.result === "not_found"
					? { kind: "sold_out" }
					: answer.result === "busy"
						? { kind: "failed" }
						: { kind: answer.result },
		);
	}
	const photo = product.galleryByColor[variant.color]?.[0];
	const field = (err?: boolean) => (
		<>
			<label className="l" htmlFor="fs-phone">
				Số điện thoại
			</label>
			<input
				id="fs-phone"
				className={"inp" + (err ? " err" : "")}
				type="tel"
				inputMode="tel"
				autoComplete="tel"
				maxLength={16}
				placeholder="Ví dụ: 0912345678"
				value={phone}
				disabled={state.kind === "busy"}
				aria-invalid={err || undefined}
				aria-describedby={err ? "fs-phone-err" : undefined}
				onChange={(e) => setPhone(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") void hold();
				}}
			/>
			{err && (
				<em className="ferr" id="fs-phone-err" role="alert">
					Số điện thoại cần đủ 10 số, bắt đầu bằng 0.
				</em>
			)}
		</>
	);
	const result = (title: string, text: string) => (
		<div className="fs-res" role="alert">
			<b>{title}</b>
			<span>{text}</span>
		</div>
	);
	let body: React.ReactNode;
	let footer: React.ReactNode;
	const holdButton = (
		<button
			className="btn btn-buy wide"
			type="button"
			onClick={() => void hold()}
		>
			Giữ suất
		</button>
	);
	const close = (
		<button
			className="btn btn-line wide"
			type="button"
			onClick={() => onOpenChange(false)}
		>
			Đóng
		</button>
	);
	switch (state.kind) {
		case "phone":
			body = (
				<>
					{field(state.error)}
					<p className="fine">
						Dùng để giữ suất và để shop gọi xác nhận đơn. Suất được giữ{" "}
						{item.holdMinutes} phút cho bạn điền địa chỉ.
					</p>
				</>
			);
			footer = holdButton;
			break;
		case "busy":
			body = (
				<>
					{field()}
					<div className="fs-try" role="status">
						<b>
							{state.attempt > 1
								? `Đang đông, đang thử lại… ${left} giây`
								: "Đang giữ suất…"}
						</b>
						{state.attempt > 1 && (
							<span className="muted">
								Lần thử {state.attempt}/{FLASH_MAX_TRIES}. Bạn không cần bấm
								lại, hệ thống tự thử lại và không đặt trùng.
							</span>
						)}
						<div className="fs-bar" aria-hidden="true">
							<i
								style={{
									width: `${Math.round((state.attempt / FLASH_MAX_TRIES) * 100)}%`,
								}}
							/>
						</div>
					</div>
				</>
			);
			footer = (
				<button className="btn btn-buy wide" type="button" disabled>
					<span className="fs-spin" aria-hidden="true" />{" "}
					{state.attempt > 1 ? "Đang thử lại…" : "Đang giữ suất…"}
				</button>
			);
			break;
		case "sold_out":
			body = result(
				"Vừa hết suất",
				`Có thể mở lại nếu người giữ suất không hoàn tất trong ${item.holdMinutes} phút.${variant.available > 0 ? " Bạn vẫn mua được với giá thường." : ""}`,
			);
			footer =
				variant.available > 0 && onRegular ? (
					<>
						<button
							className="btn btn-line"
							type="button"
							onClick={() => onOpenChange(false)}
						>
							Đóng
						</button>
						<button
							className="btn btn-buy"
							type="button"
							onClick={() => {
								onOpenChange(false);
								onRegular();
							}}
						>
							Mua giá thường
						</button>
					</>
				) : (
					close
				);
			break;
		case "over_limit":
			body = result(
				"Bạn đã mua đủ số lượng cho phép",
				`Mỗi khách mua tối đa ${item.perCustomerLimit} suất cho món này trong đợt flash sale.`,
			);
			footer = close;
			break;
		case "too_fast":
			body = (
				<>
					{field()}
					{result("Thao tác quá nhanh", "Vui lòng đợi vài giây rồi bấm lại.")}
				</>
			);
			footer = holdButton;
			break;
		case "not_open":
			body = result(
				"Đợt chưa mở bán",
				"Giá flash áp dụng khi đợt mở. Vui lòng quay lại đúng giờ.",
			);
			footer = close;
			break;
		case "paused":
			body = result(
				"Flash sale đang tạm ngưng",
				"Bạn vẫn mua được sản phẩm này với giá thường.",
			);
			footer = close;
			break;
		default:
			body = (
				<>
					{field()}
					{result(
						"Chưa giữ được suất",
						"Hệ thống đang đông. Chưa có suất nào được giữ cho bạn; vui lòng bấm lại sau ít giây.",
					)}
				</>
			);
			footer = holdButton;
	}
	return (
		<Dialog
			title="Giữ suất flash sale"
			open={open}
			onOpenChange={(next) => {
				// No closing while a try is on the way: the answer would be lost to the shopper (the server keeps it).
				if (!next && state.kind === "busy") return;
				onOpenChange(next);
			}}
			variant={wide ? "dialog" : "standard"}
			className="fs-sheet flash-sheet"
			returnFocusRef={returnFocusRef}
			footer={footer}
		>
			<div className="oi">
				<span className="th">
					{photo && <Image src={photo.url} alt="" fill sizes="56px" />}
				</span>
				<span>
					<b>{product.name}</b>
					<small>
						{colorLabel(variant.color)} · Size {variant.size} · 1 suất
					</small>
				</span>
				<span className="p">
					<span className="money">{money(item.salePrice)}</span>
					<s className="was">{money(item.regularPrice)}</s>
				</span>
			</div>
			{body}
		</Dialog>
	);
}
