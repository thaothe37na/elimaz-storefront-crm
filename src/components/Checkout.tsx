"use client";
import { Check, ChevronDown, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { cartItems, useTrackOnce } from "../features/analytics/track";
import { dropGiftCode, readGiftCode } from "../features/birthday/gift-link";
import { itemsLabel } from "../features/cart/model";
import { selectedLines, useCartSkip } from "../features/cart/selection";
import { useCart } from "../features/cart/store";
import {
	type DeliveryEstimate as DeliveryEstimateValue,
	deliveryEstimateSchema,
} from "../features/catalog/delivery";
import { useProducts } from "../features/catalog/use-products";
import {
	checkoutResultSchema,
	type Quote,
	quoteSchema,
	recipientSchema,
	type ShippingOption,
	shippingOptionsSchema,
} from "../features/checkout/contracts";
import {
	type PriceChange,
	priceDifferences,
} from "../features/checkout/price-review";
import {
	cartChangedSince,
	clearPending,
	keepPending,
	type PendingCheckout,
	pendingCheckout,
} from "../features/checkout/recovery";
import { commerceRequest } from "../features/commerce/client";
import { PublicApiError } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { usePromotions, variantSale } from "../features/promotions/client";
import { isHumanCheckCode } from "../features/security/human-check";
import { useBottomBarSpace } from "../features/ui/bottom-bar";
import { AddressPicker, cityName } from "./AddressPicker";
import { useDeliveryRange } from "./DeliveryEstimate";
import { FormField } from "./FormField";
import Image from "./Photo";
import { PriceReview } from "./PriceReview";
import { money } from "./ProductCard";
import Link from "./SmartLink";

/** Engine coupon errors (spec 22/Q03) in customer words. */
const couponMessages: Record<string, string> = {
	NOT_FOUND: "Mã ưu đãi không đúng hoặc không còn áp dụng.",
	INACTIVE: "Mã ưu đãi không đúng hoặc không còn áp dụng.",
	EXPIRED: "Mã ưu đãi đã hết hạn.",
	NOT_STARTED: "Mã ưu đãi chưa đến thời gian áp dụng.",
	USED_UP: "Mã ưu đãi đã hết lượt sử dụng.",
	MIN_ORDER: "Đơn chưa đạt giá trị tối thiểu để dùng mã này.",
	MAX_ORDER: "Đơn vượt giá trị tối đa áp dụng mã này.",
	NO_ELIGIBLE_ITEMS:
		"Mã không áp dụng cho sản phẩm trong giỏ (kể cả sản phẩm đang ưu đãi).",
	UNAVAILABLE: "Chưa kiểm tra được mã lúc này. Vui lòng thử lại sau.",
	OTHER_PHONE:
		"Mã quà sinh nhật chỉ dùng cho đơn giao tới số điện thoại được tặng mã.",
	FEATURE_DISABLED: "Hiện chưa áp dụng mã ưu đãi trên website.",
};
const couponMessage = (code: string) =>
	couponMessages[code] ?? couponMessages.NOT_FOUND;
const DRAFT_KEY = "elimaz-checkout-draft-v1";
const draftSchema = z.object({
	recipient: z
		.object({
			name: z.string().max(100),
			mobile: z.string().max(14),
			address: z.string().max(250),
			email: z.string().max(200),
			cityId: z.number().int().nonnegative(),
			wardId: z.number().int().nonnegative(),
		})
		.partial(),
	note: z.string().max(500).optional(),
});
export function Checkout({
	freeShipThreshold,
}: {
	/** Same threshold the server quote applies (site config); unset shows nothing. */
	freeShipThreshold?: number;
} = {}) {
	// Only what was ticked in the cart and can be bought now (owner 29/10); the rest stays in the cart, and the
	// post-order cleanup removes only what this order bought.
	const all = useCart(),
		skip = useCartSkip(),
		ticked = useMemo(() => selectedLines(all, skip), [all, skip]),
		{ items, status, retry } = useProducts(ticked.map((l) => l.variantId)),
		cart = useMemo(
			() =>
				status === "ready"
					? selectedLines(
							ticked,
							new Set(),
							(id) =>
								!items.some((p) =>
									p.variants.some((v) => v.id === id && v.available > 0),
								),
						)
					: ticked,
			[ticked, items, status],
		),
		leftInCart = all.length - cart.length,
		router = useRouter();
	const [hydrated, setHydrated] = useState(false),
		[recipient, setRecipient] = useState({
			name: "",
			mobile: "",
			address: "",
			email: "",
			cityId: 0,
			wardId: 0,
			locationVersion: "v2" as const,
		}),
		[note, setNote] = useState(""),
		[options, setOptions] = useState<ShippingOption[]>([]),
		[selected, setSelected] = useState(""),
		[quote, setQuote] = useState<Quote | null>(null),
		[shippingState, setShippingState] = useState<
			"idle" | "loading" | "ready" | "error"
		>("idle"),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[sourceNotice, setSourceNotice] = useState(""),
		[priceChanges, setPriceChanges] = useState<PriceChange[]>([]),
		[retryShipping, setRetryShipping] = useState(0),
		[pending, setPending] = useState<PendingCheckout | null>(null),
		[keyboard, setKeyboard] = useState(false),
		[time, setTime] = useState(Date.now()),
		[desktop, setDesktop] = useState(false),
		[summaryOpen, setSummaryOpen] = useState(false),
		[showErrors, setShowErrors] = useState(false),
		[shippingMissing, setShippingMissing] = useState(false),
		[couponInput, setCouponInput] = useState(""),
		[couponCode, setCouponCode] = useState(""),
		[couponPreview, setCouponPreview] = useState<number | null>(null),
		[couponError, setCouponError] = useState(""),
		[couponBusy, setCouponBusy] = useState(false),
		[couponOpen, setCouponOpen] = useState(false),
		[giftCode, setGiftCode] = useState<string | null>(null);
	const promos = usePromotions();
	const priceBaseline = useRef<
			{ variantId: string; unitPrice: number }[] | null
		>(null),
		submitButton = useRef<HTMLButtonElement>(null),
		dock = useRef<HTMLDivElement>(null);
	useBottomBarSpace(dock);
	const lastBody = useRef(""),
		selectionRun = useRef(0),
		shippingRun = useRef(0),
		submitting = useRef(false);
	useEffect(() => {
		setHydrated(true);
		setPending(pendingCheckout());
		// The draft of this tab (name, phone, address, note) survives a trip back to the cart.
		try {
			const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null");
			const parsed = draftSchema.safeParse(draft);
			if (parsed.success) {
				setRecipient((r) => ({ ...r, ...parsed.data.recipient }));
				setNote(parsed.data.note ?? "");
			}
		} catch {
			/* No usable draft: start empty. */
		}
	}, []);
	useEffect(() => {
		if (!hydrated) return;
		try {
			sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ recipient, note }));
		} catch {
			/* Storage blocked: the form still works, it just is not kept. */
		}
	}, [hydrated, recipient, note]);
	// "Dự kiến nhận hàng" for the chosen province (approved 2026-10-24), from the shop's real delivery times.
	const [estimate, setEstimate] = useState<DeliveryEstimateValue>(null);
	useEffect(() => {
		if (!recipient.cityId) {
			setEstimate(null);
			return;
		}
		const controller = new AbortController();
		commerceRequest(
			`delivery-estimate?cityId=${recipient.cityId}`,
			deliveryEstimateSchema,
			{ method: "GET", signal: controller.signal },
		)
			.then(setEstimate)
			.catch(() => {
				/* Optional information: no line rather than an error. */
			});
		return () => controller.abort();
	}, [recipient.cityId]);
	const eta = useDeliveryRange(estimate);
	// The clock only matters while a confirmed price can expire; no per-second re-render otherwise.
	useEffect(() => {
		const timer = setInterval(() => setTime(Date.now()), quote ? 1000 : 30000);
		return () => clearInterval(timer);
	}, [quote]);
	useEffect(() => {
		const media = matchMedia("(min-width:1000px)");
		const sync = () => setDesktop(media.matches);
		sync();
		media.addEventListener("change", sync);
		return () => media.removeEventListener("change", sync);
	}, []);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const update = () => setKeyboard(innerHeight - viewport.height > 150);
		viewport.addEventListener("resize", update);
		return () => viewport.removeEventListener("resize", update);
	}, []);
	// Email is optional: an empty box is left out of the request.
	const { email, ...required } = recipient;
	const sent = email.trim() ? { ...required, email: email.trim() } : required;
	const bodyKey = JSON.stringify({ lines: cart, recipient: sent });
	const recipientValid = recipientSchema.safeParse(sent).success;
	// The fee depends only on the cart and the destination: options load as soon as city and ward are chosen,
	// before the shopper types a name or phone number.
	const shippingKey = JSON.stringify({
		lines: cart,
		recipient: {
			cityId: recipient.cityId,
			wardId: recipient.wardId,
			locationVersion: recipient.locationVersion,
		},
	});
	useEffect(() => {
		setSourceNotice("");
	}, [bodyKey]);
	useEffect(() => {
		const run = ++shippingRun.current;
		++selectionRun.current;
		setSelected("");
		setQuote(null);
		setPriceChanges([]);
		setOptions([]);
		setError("");
		const destination = JSON.parse(shippingKey).recipient;
		if (!destination.cityId || !destination.wardId || !cart.length) {
			setShippingState("idle");
			return;
		}
		setShippingState("loading");
		const timer = setTimeout(() => {
			commerceRequest("shipping-options", shippingOptionsSchema, {
				body: JSON.parse(shippingKey),
			})
				.then((result) => {
					if (run !== shippingRun.current) return;
					setOptions(result.options);
					setShippingState("ready");
					// Preselect the cheapest service so the total shows right away; the shopper can still change it.
					const cheapest = [...result.options].sort(
						(a, b) => a.customerFee - b.customerFee,
					)[0];
					if (cheapest) setSelected(cheapest.ref);
				})
				.catch(() => {
					if (run === shippingRun.current) setShippingState("error");
				});
			// Short pause only to merge a quick province → ward change into one request.
		}, 120);
		return () => clearTimeout(timer);
	}, [shippingKey, retryShipping]);
	// The quote needs the full recipient: confirm the chosen service once name, phone and street are valid, and again
	// whenever they change.
	useEffect(() => {
		// Any change to who or where invalidates a confirmed price at once (no stale quote can be submitted).
		++selectionRun.current;
		setQuote(null);
		const option = options.find((o) => o.ref === selected);
		if (!option || !recipientValid) return;
		// Wait for a pause only while the shopper is typing; a chosen service is confirmed at once.
		const typing = lastBody.current !== bodyKey;
		lastBody.current = bodyKey;
		const timer = setTimeout(() => void choose(option), typing ? 300 : 0);
		return () => clearTimeout(timer);
		// choose reads the latest recipient, note and coupon; rerun only when the request itself would change.
	}, [bodyKey, selected, options, recipientValid]);
	function change(key: "name" | "mobile" | "address" | "email", value: string) {
		setRecipient((r) => ({
			...r,
			[key]:
				key === "mobile"
					? value.replace(/\s/g, "").replace(/^\+84/, "0")
					: value,
		}));
	}
	async function choose(option: ShippingOption, coupon = couponCode) {
		const run = ++selectionRun.current;
		const before = resolved.flatMap(({ line, variant }) =>
			variant
				? [
						{
							variantId: line.variantId,
							unitPrice:
								priceBaseline.current?.find(
									(p) => p.variantId === line.variantId,
								)?.unitPrice ??
								variantSale(promos, variant)?.price ??
								variant.unitPrice,
						},
					]
				: [],
		);
		setSelected(option.ref);
		setShippingMissing(false);
		setQuote(null);
		setError("");
		if (!recipientSchema.safeParse(JSON.parse(bodyKey).recipient).success)
			return;
		try {
			const next = await commerceRequest("quotes", quoteSchema, {
				body: {
					...JSON.parse(bodyKey),
					shippingOptionRef: option.ref,
					...(note.trim() ? { note: note.trim() } : {}),
					...(coupon ? { couponCode: coupon } : {}),
				},
			});
			if (run !== selectionRun.current) return;
			if (next.promotion?.couponError) {
				setCouponError(couponMessage(next.promotion.couponError));
				setCouponCode("");
				setCouponPreview(null);
			}
			const changes = priceDifferences(before, next.lines);
			priceBaseline.current = changes.length ? before : next.lines;
			setPriceChanges(changes);
			setQuote(next);
			setSourceNotice("");
		} catch {
			if (run === selectionRun.current) {
				setSelected("");
				setError("Chưa thể xác nhận phí giao hàng. Vui lòng chọn lại dịch vụ.");
			}
		}
	}
	// A birthday gift link opened in this browser (GiftLink): its code is applied once, as if typed.
	const giftTried = useRef(false);
	useEffect(() => {
		if (giftTried.current || !promos?.flags.voucher || !cart.length) return;
		giftTried.current = true;
		const code = readGiftCode();
		if (!code || couponCode) return;
		setGiftCode(code);
		setCouponInput(code);
		setCouponOpen(true);
		void applyCoupon(code);
	});
	async function applyCoupon(typed = couponInput) {
		const code = typed.trim().toUpperCase();
		if (!code || couponBusy) return;
		setCouponBusy(true);
		setCouponError("");
		try {
			const response = await fetch("/api/engagement/promotions/preview", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ couponCode: code, lines: cart }),
			});
			const body = (await response.json().catch(() => null)) as {
				data?: { coupon?: { amount: number }; couponError?: string };
				error?: { code?: string };
			} | null;
			const serverCode = body?.error?.code ?? "";
			const failure =
				body?.data?.couponError ??
				(response.ok
					? ""
					: serverCode === "FEATURE_DISABLED"
						? serverCode
						: "UNAVAILABLE");
			if (failure || !body?.data?.coupon) {
				setCouponError(couponMessage(failure || "NOT_FOUND"));
				// A gift link whose code is spent or over stops being offered.
				if (code === readGiftCode() && failure !== "UNAVAILABLE")
					dropGiftCode();
				return;
			}
			setCouponCode(code);
			setCouponPreview(body.data.coupon.amount);
			const option = options.find((o) => o.ref === selected);
			if (option) void choose(option, code);
		} catch {
			setCouponError(couponMessage("UNAVAILABLE"));
		} finally {
			setCouponBusy(false);
		}
	}
	function removeCoupon() {
		setCouponCode("");
		setCouponPreview(null);
		setCouponError("");
		const option = options.find((o) => o.ref === selected);
		if (option) void choose(option, "");
	}
	// The server says no order was created (Nhanh refused it, or points are not open yet) and keeps that answer for
	// the quote, so the next try needs a fresh quote and key. An unknown outcome never lands here: it is PROCESSING.
	const sourceRefused = [
		"ORDER_NOT_CREATED",
		"INTEGRATION_REVIEW",
		"NOT_STARTED",
	];
	// Refused before any order was started (the server decides a retry of a started order first): the same quote can
	// be sent again with a new key, so the shopper goes back to the form with its "Đặt hàng" button.
	const notStarted = ["STOCK_CHECK_UNAVAILABLE", "CHECKOUT_BUSY"];
	function message(e: unknown) {
		const code = e instanceof PublicApiError ? e.code : "";
		if (isHumanCheckCode(code))
			return "Chưa xác minh được bạn là người thật nên yêu cầu chưa đi tiếp. Vui lòng bấm Kiểm tra lại đơn; ELIMAZ không tạo đơn trùng.";
		if (code === "NOT_FOUND")
			return "Chưa thể xác minh yêu cầu này. Vui lòng đăng nhập đúng tài khoản hoặc liên hệ ELIMAZ; không cần đặt thêm đơn.";
		if (code === "REQUOTE_REQUIRED" || code === "SHIPPING_OPTION_INVALID")
			return "Giá hoặc dịch vụ đã thay đổi. Vui lòng kiểm tra và chọn lại dịch vụ trước khi đặt hàng.";
		if (code === "STOCK_CHECK_UNAVAILABLE" || code === "CHECKOUT_BUSY")
			return "Chưa xác nhận được tồn kho với kho hàng ELIMAZ, đơn chưa được tạo. Vui lòng bấm Đặt hàng lại sau ít giây.";
		if (code === "INSUFFICIENT_AVAILABLE" || code === "VARIANT_UNAVAILABLE")
			return "Một sản phẩm không còn đủ số lượng. Vui lòng kiểm tra lại giỏ hàng.";
		if (code === "CHECKOUT_PAUSED")
			return "ELIMAZ đang tạm dừng nhận đơn trên website, đơn chưa được tạo. Vui lòng quay lại sau hoặc nhắn ELIMAZ qua Zalo.";
		if (code === "NOT_STARTED")
			return "Lần gửi trước chưa tạo đơn. Giỏ hàng đã thay đổi, vui lòng chọn lại dịch vụ giao hàng rồi bấm Đặt hàng.";
		if (sourceRefused.includes(code))
			return "Kho hàng ELIMAZ chưa nhận đơn này nên đơn chưa được tạo. Vui lòng kiểm tra lại thông tin rồi bấm Đặt hàng lại.";
		// Same key, so trying again later can never make a second order.
		if (code === "RATE_LIMITED" || code === "CRM_UNAVAILABLE")
			return "Kho hàng ELIMAZ đang bận. Vui lòng đợi ít phút rồi bấm Đặt hàng lại; ELIMAZ không tạo đơn trùng.";
		return "Chưa xác định được kết quả gửi đơn. Vui lòng kiểm tra lại bằng nút bên dưới; đừng đặt thêm đơn mới.";
	}
	async function send(saved: PendingCheckout, resumeOnly = false) {
		if (submitting.current) return;
		submitting.current = true;
		setBusy(true);
		setError("");
		try {
			const result = await commerceRequest("checkouts", checkoutResultSchema, {
				body: {
					quoteId: saved.quoteId,
					quoteVersion: saved.quoteVersion,
					idempotencyKey: saved.idempotencyKey,
					...(resumeOnly ? { resumeOnly: true } : {}),
				},
			});
			try {
				sessionStorage.removeItem(DRAFT_KEY);
			} catch {
				/* Nothing to clear. */
			}
			router.push(
				"/ket-qua-dat-hang?intent=" + encodeURIComponent(result.intentRef),
			);
		} catch (e) {
			if (
				e instanceof PublicApiError &&
				[
					"REQUOTE_REQUIRED",
					"SHIPPING_REQUIRED",
					"INSUFFICIENT_AVAILABLE",
					"VARIANT_UNAVAILABLE",
					"INVALID_INPUT",
					...sourceRefused,
				].includes(e.code)
			) {
				clearPending();
				setPending(null);
				setQuote(null);
				setSelected("");
				setSourceNotice(message(e));
				setError("");
				setRetryShipping((x) => x + 1);
			} else if (e instanceof PublicApiError && notStarted.includes(e.code)) {
				clearPending();
				setPending(null);
				setError(message(e));
			} else setError(message(e));
			// A failed "Tôi là con người" check keeps the pending request and its idempotency key on purpose: a
			// retry ("Kiểm tra lại đơn") resends the same key, so it can never create a second order even if an
			// earlier attempt did reach Nhanh.
		} finally {
			submitting.current = false;
			setBusy(false);
		}
	}
	const resolved = cart.map((line) => {
		const product = items.find((p) =>
				p.variants.some((v) => v.id === line.variantId),
			),
			variant = product?.variants.find((v) => v.id === line.variantId);
		return { line, product, variant };
	});
	useTrackOnce("begin_checkout", status === "ready" && cart.length > 0, () => {
		const list = cartItems(
			cart,
			items,
			(v) => variantSale(promos, v, time)?.price ?? v.unitPrice,
		);
		return {
			value: list.reduce((n, i) => n + i.price * i.quantity, 0),
			items: list,
		};
	});
	const valid = resolved.every(
			(x) => x.variant && x.line.quantity <= x.variant.available,
		),
		expired = !!quote && Date.parse(quote.expiresAt) <= time;
	const unitOf = (variantId: string, list: number) =>
		quote?.lines.find((p) => p.variantId === variantId)?.unitPrice ??
		variantSale(
			promos,
			items.flatMap((p) => p.variants).find((v) => v.id === variantId),
			time,
		)?.price ??
		list;
	const merchandise =
		quote?.promotion?.merchandiseBeforeDiscounts ??
		quote?.merchandiseTotal ??
		resolved.reduce(
			(sum, x) =>
				sum +
				(x.variant ? unitOf(x.line.variantId, x.variant.unitPrice) : 0) *
					x.line.quantity,
			0,
		);
	// List prices of the same lines: the difference to "Tiền hàng" after sale prices is the saving shown in red.
	const listTotal = Math.max(
		merchandise,
		resolved.reduce(
			(sum, x) => sum + (x.variant ? x.variant.unitPrice : 0) * x.line.quantity,
			0,
		),
	);
	const couponAmount = quote
		? (quote.promotion?.coupon?.amount ?? null)
		: couponPreview;
	const count = cart.reduce((s, l) => s + l.quantity, 0);
	const cartChanged = !!pending && cartChangedSince(pending, cart);
	// The server compares the merchandise total after flash prices and the coupon with the threshold.
	const forFreeShip =
		quote?.merchandiseTotal ?? merchandise - (couponAmount ?? 0);
	// Before the quote confirms it, the chosen service's fee is shown as an estimate.
	const option = options.find((o) => o.ref === selected),
		optionFee = option?.customerFee;
	const fee =
		quote?.shippingFee.state === "QUOTED"
			? quote.shippingFee.amount
			: (optionFee ?? null);
	const payable = quote?.payableTotal ?? null;
	// Free shipping shows what it saved: the carrier's own fee struck through (approved 2026-10-24, as SHEIN).
	const savedFee =
		fee === 0
			? (option?.fullFee ?? (optionFee ? optionFee : undefined))
			: undefined;
	const totalLabel =
		payable != null
			? "Tổng thanh toán"
			: couponAmount || fee !== null
				? "Tạm tính"
				: "Tiền hàng";
	const totalValue =
		payable != null ? payable : merchandise - (couponAmount ?? 0) + (fee ?? 0);
	const fieldErrors = {
		name: recipient.name.trim().length < 2 ? "Nhập tên người nhận." : undefined,
		mobile: !/^0\d{9}$/.test(recipient.mobile)
			? "Số điện thoại chưa hợp lệ."
			: undefined,
		city: !recipient.cityId ? "Chọn tỉnh/thành và phường/xã." : undefined,
		address:
			recipient.address.trim().length < 5
				? "Nhập số nhà, tên đường."
				: undefined,
		email:
			email.trim() &&
			!recipientSchema.shape.email.safeParse(email.trim()).success
				? "Email chưa đúng định dạng."
				: undefined,
	};
	const addressReady = recipient.cityId > 0 && recipient.wardId > 0;
	if (!hydrated || status === "loading")
		return (
			<div className="shell-container checkout-page">
				<h1>Thông tin đặt hàng</h1>
				<p role="status">Đang kiểm tra giỏ hàng…</p>
			</div>
		);
	if (status === "error")
		return (
			<div className="shell-container state-page">
				<h1>Thông tin đặt hàng</h1>
				<p role="alert">Chưa tải được giỏ hàng. Các lựa chọn vẫn được giữ.</p>
				<button className="button" type="button" onClick={retry}>
					Thử lại
				</button>
			</div>
		);
	if (!cart.length && !pending && all.length > 0 && status === "ready")
		return (
			<div className="shell-container state-page">
				<h1>Chưa chọn món nào để đặt</h1>
				<p>Quay lại giỏ hàng và tích chọn những món bạn muốn mua.</p>
				<Link className="button full" href="/gio-hang">
					Quay lại giỏ hàng
				</Link>
			</div>
		);
	if (!cart.length && !pending)
		return (
			<div className="shell-container state-page">
				<h1>Giỏ hàng còn trống</h1>
				<p>Khám phá sản phẩm mới và chọn món bạn yêu thích.</p>
				<Link className="button full" href="/san-pham">
					Khám phá sản phẩm
				</Link>
			</div>
		);
	// The code box stays in the form on every width: in the summary it pushed the total and "Đặt hàng" below the
	// fold on a 900px-high desktop (owner chose this 2026-10-24 after comparing both).
	const couponBlock = promos?.flags.voucher ? (
		<details
			className="checkout-note checkout-coupon"
			open={couponOpen}
			onToggle={(e) => setCouponOpen(e.currentTarget.open)}
		>
			<summary>Nhập mã ưu đãi</summary>
			{couponCode ? (
				<div className="coupon-applied" role="status">
					<span>
						{couponCode === giftCode ? "Quà sinh nhật" : "Đã áp dụng"}{" "}
						<strong>{couponCode}</strong>
						{couponAmount != null && <> · −{money(couponAmount)}</>}
					</span>
					<button type="button" className="text-link" onClick={removeCoupon}>
						Bỏ mã
					</button>
				</div>
			) : (
				<div className="coupon-row">
					<input
						id="couponCode"
						aria-label="Mã ưu đãi"
						placeholder="Mã ưu đãi"
						value={couponInput}
						onChange={(e) => {
							setCouponInput(e.target.value);
							setCouponError("");
						}}
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
								void applyCoupon();
							}
						}}
						maxLength={40}
						autoComplete="off"
						autoCapitalize="characters"
						aria-invalid={couponError ? true : undefined}
						aria-describedby={couponError ? "couponError" : undefined}
					/>
					<button
						type="button"
						className="button secondary"
						disabled={!couponInput.trim() || couponBusy}
						onClick={() => void applyCoupon()}
					>
						{couponBusy ? "Đang kiểm tra…" : "Áp dụng"}
					</button>
				</div>
			)}
			{couponError && (
				<p className="field-error" id="couponError" role="alert">
					{couponError}
				</p>
			)}
			<p className="coupon-hint">
				Mỗi đơn dùng một mã. Mức giảm cuối cùng được tính lại khi đặt hàng.
			</p>
		</details>
	) : null;
	return (
		<div className="shell-container checkout-page">
			<ul className="checkout-trust" aria-label="Cam kết của ELIMAZ">
				{freeShipThreshold ? (
					<li>
						<Check aria-hidden="true" />
						Miễn phí giao từ {money(freeShipThreshold)}
					</li>
				) : null}
				<li>
					<Check aria-hidden="true" />
					Kiểm tra hàng khi nhận
				</li>
				<li>
					<Check aria-hidden="true" />
					Đổi size trong 7 ngày
				</li>
				<li>
					<Check aria-hidden="true" />
					Bảo mật thông tin khách hàng
				</li>
			</ul>
			<h1>Thông tin đặt hàng</h1>
			<nav className="steps" aria-label="Các bước đặt hàng">
				<span>01 Giỏ hàng</span>
				<span className="active" aria-current="step">
					02 Thông tin
				</span>
				<span>03 Hoàn tất</span>
			</nav>
			<div className="checkout-layout">
				<div className="checkout-summary">
					<details
						className="summary-toggle"
						open={desktop || summaryOpen}
						onToggle={(e) => {
							if (!desktop) setSummaryOpen(e.currentTarget.open);
						}}
					>
						<summary>
							<span>
								Đơn hàng <small>({itemsLabel(cart)})</small>
							</span>
							<span>
								{money(totalValue)}
								<ChevronDown aria-hidden="true" />
							</span>
						</summary>
						<div className="summary">
							<h2 className="sr-only">Tóm tắt đơn hàng</h2>
							<div className="checkout-products">
								{resolved.map(({ line, product, variant }) => {
									const photo =
										product && variant
											? product.galleryByColor[variant.color]?.[0]
											: undefined;
									return (
										<article key={line.variantId}>
											{photo ? (
												<Image
													src={photo.url}
													alt={product?.name ?? ""}
													width={58}
													height={87}
												/>
											) : (
												<span className="checkout-product-placeholder">
													ELIMAZ
												</span>
											)}
											<div>
												<strong>
													{product?.name ?? "Sản phẩm không còn khả dụng"}
												</strong>
												{variant && (
													<p>
														{variant.color} / {variant.size} · SL{" "}
														{line.quantity}
													</p>
												)}
												{variant &&
												unitOf(line.variantId, variant.unitPrice) <
													variant.unitPrice ? (
													<span className="checkout-price is-sale">
														<b>
															{money(
																unitOf(line.variantId, variant.unitPrice) *
																	line.quantity,
															)}
														</b>{" "}
														<s>{money(variant.unitPrice * line.quantity)}</s>
													</span>
												) : (
													<span>
														{variant
															? money(
																	unitOf(line.variantId, variant.unitPrice) *
																		line.quantity,
																)
															: "—"}
													</span>
												)}
											</div>
										</article>
									);
								})}
							</div>
							{leftInCart > 0 && status === "ready" && (
								<p className="checkout-left-note">
									{leftInCart} món chưa chọn hoặc tạm hết hàng vẫn nằm trong
									giỏ, không có trong đơn này.
								</p>
							)}
							<div className="line-pair">
								<span>Tiền hàng</span>
								<span>{money(listTotal)}</span>
							</div>
							{listTotal > merchandise && (
								<div className="line-pair discount">
									<span>Giảm giá</span>
									<span>−{money(listTotal - merchandise)}</span>
								</div>
							)}
							{couponCode && couponAmount != null && (
								<div className="line-pair discount" data-testid="coupon-line">
									<span>Mã ưu đãi {couponCode}</span>
									<span>−{money(couponAmount)}</span>
								</div>
							)}
							<div className="line-pair">
								<span>Phí giao hàng</span>
								<span>
									{fee === null ? (
										"Chọn dịch vụ"
									) : fee === 0 ? (
										<>
											{savedFee ? (
												<s className="fee-was">{money(savedFee)}</s>
											) : null}{" "}
											<span className="fee-free">Miễn phí</span>
										</>
									) : (
										money(fee)
									)}
								</span>
							</div>
							<div className="line-pair total">
								<span>{payable != null ? "Tổng đơn hàng" : "Tiền hàng"}</span>
								<span data-testid="checkout-total">{money(totalValue)}</span>
							</div>
							{listTotal > merchandise && (
								<p className="checkout-saved">
									Bạn tiết kiệm {money(listTotal - merchandise)}
								</p>
							)}
							<p className="checkout-cod">
								Thanh toán khi nhận hàng (COD) · được kiểm tra hàng trước khi
								trả tiền
							</p>
						</div>
					</details>
					{freeShipThreshold && valid && !pending && (
						<div className="freeship-progress checkout-freeship">
							<p>
								{forFreeShip >= freeShipThreshold ? (
									"Đơn đủ điều kiện miễn phí giao hàng."
								) : (
									<>
										Mua thêm{" "}
										<strong>{money(freeShipThreshold - forFreeShip)}</strong> để
										được miễn phí giao hàng.
									</>
								)}
							</p>
							<span
								role="progressbar"
								aria-label="Tiến độ miễn phí giao hàng"
								aria-valuemin={0}
								aria-valuemax={freeShipThreshold}
								aria-valuenow={Math.min(forFreeShip, freeShipThreshold)}
							>
								<span
									style={{
										width: `${Math.min(100, (forFreeShip / freeShipThreshold) * 100)}%`,
									}}
								/>
							</span>
						</div>
					)}
					{!pending && (
						<div
							ref={dock}
							className={"order-dock " + (keyboard ? "keyboard-open" : "")}
						>
							<div className="dock-total">
								<span>{totalLabel}</span>
								<strong>{money(totalValue)}</strong>
							</div>
							<button
								type="submit"
								form="checkout-form"
								className="button buy"
								ref={submitButton}
								disabled={
									busy ||
									!valid ||
									priceChanges.length > 0 ||
									!!sourceNotice ||
									(!!selected && !quote && !expired && recipientValid)
								}
							>
								{busy ? "Đang gửi…" : "Đặt hàng"}
							</button>
						</div>
					)}
				</div>
				{pending ? (
					<section className="checkout-form checkout-recovery">
						<h2>Kiểm tra đơn đang gửi</h2>
						<p>Giữ nguyên yêu cầu để tránh tạo trùng đơn.</p>
						{cartChanged && (
							<p className="notice">
								Giỏ hàng đã thay đổi sau lần gửi này. Kiểm tra lại chỉ xem lần
								gửi trước đã thành đơn chưa, không đặt theo giỏ cũ.
							</p>
						)}
						{error && (
							<p role="alert" className="field-error">
								{error}
							</p>
						)}
						<Link href="/thong-tin/lien-he" className="text-link">
							Liên hệ về đơn hàng
						</Link>
						<button
							className="button"
							type="button"
							onClick={() => send(pending, cartChanged)}
							disabled={busy}
						>
							{busy ? "Đang kiểm tra…" : "Kiểm tra lại đơn"}
						</button>
					</section>
				) : (
					<form
						id="checkout-form"
						className="checkout-form"
						noValidate
						onSubmit={async (e) => {
							e.preventDefault();
							setError("");
							const invalidField = Object.values(fieldErrors).some(Boolean);
							if (invalidField) {
								setShowErrors(true);
								requestAnimationFrame(() =>
									document
										.querySelector<HTMLElement>(
											"#checkout-form [aria-invalid=true], #checkout-form .address-trigger",
										)
										?.focus(),
								);
								return;
							}
							if (priceChanges.length) {
								setError(
									"Vui lòng kiểm tra và xác nhận giá cập nhật trước khi đặt.",
								);
								return;
							}
							if (!valid) {
								setError("Vui lòng kiểm tra số lượng trong giỏ hàng.");
								return;
							}
							if (!quote || !selected || expired) {
								setShippingMissing(true);
								document
									.getElementById("shipping-section")
									?.scrollIntoView({ block: "center" });
								return;
							}
							const saved = {
								quoteId: quote.id,
								quoteVersion: quote.version,
								idempotencyKey: crypto.randomUUID(),
								lines: quote.lines.map((l) => ({
									variantId: l.variantId,
									quantity: l.quantity,
								})),
							};
							try {
								keepPending(saved);
							} catch {
								setError(
									"Trình duyệt chưa cho phép lưu yêu cầu. Vui lòng bật lưu trữ rồi thử lại.",
								);
								return;
							}
							setPending(saved);
							await send(saved);
						}}
					>
						<div className="form-section-title">
							<span>01</span>
							<h2>Thông tin người nhận</h2>
						</div>
						<div className="field-pair">
							<FormField
								id="recipientName"
								label="Họ và tên"
								placeholder="Họ và tên"
								value={recipient.name}
								onChange={(e) => change("name", e.target.value)}
								required
								minLength={2}
								maxLength={100}
								autoComplete="shipping name"
								error={showErrors ? fieldErrors.name : undefined}
							/>
							<FormField
								id="recipientMobile"
								label="Số điện thoại"
								placeholder="Số điện thoại"
								type="tel"
								value={recipient.mobile}
								onChange={(e) => change("mobile", e.target.value)}
								required
								inputMode="tel"
								autoComplete="shipping tel"
								maxLength={14}
								error={showErrors ? fieldErrors.mobile : undefined}
							/>
						</div>
						<FormField
							id="recipientEmail"
							label="Email (không bắt buộc)"
							placeholder="Email nhận thông tin đơn hàng"
							type="email"
							value={recipient.email}
							onChange={(e) => change("email", e.target.value)}
							inputMode="email"
							autoComplete="email"
							maxLength={200}
							error={showErrors ? fieldErrors.email : undefined}
						/>
						<div className="form-section-title">
							<span>02</span>
							<h2>Địa chỉ giao hàng</h2>
						</div>
						<AddressPicker
							cityId={recipient.cityId}
							wardId={recipient.wardId}
							fieldError={showErrors ? fieldErrors.city : undefined}
							onChange={(cityId, wardId) =>
								setRecipient((r) => ({ ...r, cityId, wardId }))
							}
						/>
						<FormField
							id="recipientAddress"
							label="Số nhà, tên đường"
							placeholder="Số nhà, tên đường, tòa nhà"
							value={recipient.address}
							onChange={(e) => change("address", e.target.value)}
							required
							minLength={5}
							maxLength={250}
							autoComplete="shipping street-address"
							error={showErrors ? fieldErrors.address : undefined}
						/>
						<details className="checkout-note" open={note ? true : undefined}>
							<summary>Thêm ghi chú cho đơn hàng</summary>
							<label className="form-field" htmlFor="orderNote">
								Ghi chú
								<textarea
									id="orderNote"
									placeholder="Ví dụ: gọi trước khi giao (không bắt buộc)"
									value={note}
									onChange={(e) => {
										++selectionRun.current;
										setNote(e.target.value);
										setQuote(null);
										setSelected("");
									}}
									maxLength={500}
								/>
							</label>
						</details>
						{couponBlock}
						{priceChanges.length > 0 && (
							<PriceReview
								changes={priceChanges}
								products={items}
								disabled={!quote || expired || busy}
								onAccept={() => {
									if (!quote || expired) return;
									priceBaseline.current = quote.lines;
									setPriceChanges([]);
									setError("");
									requestAnimationFrame(() => submitButton.current?.focus());
								}}
							/>
						)}
						{sourceNotice && (
							<p className="checkout-source-notice" role="alert">
								{sourceNotice}
							</p>
						)}
						<fieldset className="shipping-section" id="shipping-section">
							<legend className="sr-only">Phương thức giao hàng</legend>
							<div className="form-section-title">
								<span>03</span>
								<h2>Phương thức giao hàng</h2>
							</div>
							{shippingState === "idle" && (
								<p className="shipping-prompt">
									Chọn tỉnh và phường/xã để xem dịch vụ giao hàng.
								</p>
							)}
							{shippingState === "loading" && (
								<p className="shipping-prompt" role="status">
									Đang tìm dịch vụ phù hợp địa chỉ…
								</p>
							)}
							{shippingState === "error" && (
								<div className="shipping-prompt" role="alert">
									<p>
										Chưa tải được dịch vụ và phí giao. Thông tin đã nhập vẫn
										được giữ.
									</p>
									<button
										type="button"
										className="button secondary"
										onClick={() => setRetryShipping((x) => x + 1)}
									>
										Thử lại
									</button>
								</div>
							)}
							{shippingState === "ready" && !options.length && (
								<div className="shipping-prompt" role="status">
									<p>
										Chưa có dịch vụ giao phù hợp địa chỉ này. Kiểm tra lại địa
										chỉ hoặc liên hệ ELIMAZ.
									</p>
									<a
										className="text-link"
										href={support.zalo}
										target="_blank"
										rel="noopener noreferrer"
									>
										Nhắn {support.label}
									</a>
								</div>
							)}
							{expired ? (
								<div className="shipping-prompt" role="alert">
									<p>
										Lựa chọn giao hàng đã hết hiệu lực. Cập nhật phí trước khi
										đặt.
									</p>
									<button
										type="button"
										className="button secondary"
										onClick={() => setRetryShipping((x) => x + 1)}
									>
										Cập nhật dịch vụ
									</button>
								</div>
							) : (
								options.map((option) => (
									<label
										className={
											"shipping-option" +
											(selected === option.ref ? " is-selected" : "")
										}
										key={option.ref}
									>
										<input
											type="radio"
											name="shipping"
											value={option.ref}
											checked={selected === option.ref}
											onChange={() => {
												setSelected(option.ref);
												setShippingMissing(false);
											}}
										/>
										<span>
											<strong>{option.carrierName}</strong>
											<small>{option.serviceName}</small>
										</span>
										<b>
											{option.customerFee === 0
												? "Miễn phí"
												: money(option.customerFee)}
										</b>
									</label>
								))
							)}
							{eta && options.length > 0 && !expired && (
								<div className="delivery-estimate">
									<Truck aria-hidden="true" />
									<span className="delivery-estimate-main">
										<b>
											Dự kiến nhận hàng
											{cityName(recipient.cityId)
												? ` tại ${cityName(recipient.cityId)}`
												: ""}
											:
										</b>{" "}
										<strong>{eta}</strong>
									</span>
								</div>
							)}
							{/* The line keeps its height so the form does not jump when the price is confirmed. */}
							{options.length > 0 && !expired && (
								<p className="shipping-status" role="status">
									{selected && !quote && recipientValid
										? "Đang xác nhận phí…"
										: ""}
								</p>
							)}
							{shippingMissing && !selected && (
								<p className="field-error" role="alert">
									Chọn một dịch vụ giao hàng trước khi đặt.
								</p>
							)}
						</fieldset>
						{!valid && (
							<p className="field-error" role="alert">
								Một sản phẩm không còn đủ số lượng.{" "}
								<Link href="/gio-hang">Kiểm tra giỏ hàng</Link>
							</p>
						)}
						{error && (
							<p className="field-error checkout-error" role="alert">
								{error}
							</p>
						)}
						<p className="order-legal">
							Bằng việc đặt hàng, bạn đồng ý{" "}
							<Link className="text-link" href="/thong-tin/dieu-khoan">
								Điều khoản mua hàng
							</Link>{" "}
							và{" "}
							<Link className="text-link" href="/thong-tin/bao-mat">
								Chính sách bảo mật
							</Link>
							.
						</p>
					</form>
				)}
			</div>
		</div>
	);
}
