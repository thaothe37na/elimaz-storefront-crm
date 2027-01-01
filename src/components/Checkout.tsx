"use client";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import {
	type CheckoutStopReason,
	cartItems,
	checkoutProgress,
	track,
	trackCheckoutStop,
	useTrackOnce,
} from "../features/analytics/track";
import { dropGiftCode, readGiftCode } from "../features/birthday/gift-link";
import { selectedLines, useCartSkip } from "../features/cart/selection";
import { useCart } from "../features/cart/store";
import {
	type DeliveryEstimate as DeliveryEstimateValue,
	deliveryEstimateSchema,
} from "../features/catalog/delivery";
import { colorLabel } from "../features/catalog/swatch";
import { useProducts } from "../features/catalog/use-products";
import {
	checkoutResultSchema,
	type Quote,
	type PaymentMethod,
	quoteSchema,
	receiverSchema,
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
import { couponMessage } from "../features/commerce/coupon-messages";
import { usePromotions, variantSale } from "../features/promotions/client";
import {
	isHumanCheckCode,
	prepareHumanCheck,
} from "../features/security/human-check";
import { useBottomBarSpace } from "../features/ui/bottom-bar";
import { useOutOfSight } from "../features/ui/out-of-sight";
import { AddressPicker, cityName } from "./AddressPicker";
import { useDeliveryRange } from "./DeliveryEstimate";
import { FormField } from "./FormField";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import Image from "./Photo";
import { PriceReview } from "./PriceReview";
import { money } from "./ProductCard";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";

/** As in the cart: at or below this many pieces left, the line says "Chỉ còn N". */
const LOW_STOCK = 3;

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
	other: z.boolean().optional(),
	receiver: z
		.object({ name: z.string().max(100), mobile: z.string().max(14) })
		.optional(),
});
export function Checkout({
	freeShipThreshold,
	affiliate,
	bankQr,
}: {
	/** Same threshold the server quote applies (site config); unset shows nothing. */
	freeShipThreshold?: number;
	/** CTV programme on (AFFILIATE_ENABLED); `by` = the code in the shopper's referral cookie, already checked. Unset: nothing shown. */
	affiliate?: { by?: string };
	/** The shop takes bank transfers by QR (CRM setting); `minutes` = how long the order is held for it. */
	bankQr?: { minutes: number } | null;
} = {}) {
	const support = useSupport();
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
									p.variants.some(
										(v) => v.id === id && v.available > 0 && v.unitPrice > 0,
									),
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
		// The note box opens and closes only when the shopper taps it: tying it to the text closed it whenever the
		// box went empty, which a Vietnamese keyboard does for a moment while it adds a tone mark (owner 07/11).
		[noteOpen, setNoteOpen] = useState(false),
		// "Giao cho người khác nhận" (lab): who receives the parcel when it is not the buyer.
		[other, setOther] = useState(false),
		[receiver, setReceiver] = useState({ name: "", mobile: "" }),
		[options, setOptions] = useState<ShippingOption[]>([]),
		[selected, setSelected] = useState(""),
		// The CRM said no to transfers after this page was opened: cash only from then on.
		[qrOff, setQrOff] = useState(false),
		[method, setMethod] = useState<PaymentMethod>(bankQr ? "bank_qr" : "cod"),
		[quote, setQuote] = useState<Quote | null>(null),
		[shippingState, setShippingState] = useState<
			"idle" | "loading" | "ready" | "error" | "stock"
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
		[referralInput, setReferralInput] = useState(""),
		[referralError, setReferralError] = useState(""),
		// What the CRM said about the code now in the box: undefined = nothing said (empty, being typed, wrong),
		// a code = live, null = it could not be checked.
		[referralTyped, setReferralTyped] = useState<string | null>(),
		[giftCode, setGiftCode] = useState<string | null>(null);
	const promos = usePromotions();
	const priceBaseline = useRef<
			{ variantId: string; unitPrice: number }[] | null
		>(null),
		submitButton = useRef<HTMLButtonElement>(null),
		dock = useRef<HTMLDivElement>(null);
	useBottomBarSpace(dock);
	const dockSlot = useRef<HTMLDivElement>(null);
	const slotHidden = useOutOfSight(dockSlot);
	const lastBody = useRef(""),
		selectionRun = useRef(0),
		shippingRun = useRef(0),
		submitting = useRef(false),
		referralNow = useRef("");
	// Checkout measuring (owner 08/11): add_shipping_info once per visit; the last stop and how far the form got
	// are sent as checkout_leave when the shopper leaves without an order.
	const shippingSent = useRef(false),
		ordered = useRef(false),
		lastStop = useRef<CheckoutStopReason | "">(""),
		progress = useRef<ReturnType<typeof checkoutProgress> | "">("");
	function stop(
		reason: CheckoutStopReason,
		details?: Parameters<typeof trackCheckoutStop>[1],
	) {
		lastStop.current = reason;
		trackCheckoutStop(reason, details);
	}
	useEffect(() => {
		setHydrated(true);
		setPending(pendingCheckout());
		// Owner 05/11 ("đặt hàng chờ hơi lâu"): the "Tôi là con người" check runs while the form is filled in, so
		// "Đặt hàng" sends at once instead of waiting ~2.4 s for it.
		prepareHumanCheck();
		// The draft of this tab (name, phone, address, note) survives a trip back to the cart.
		try {
			const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null");
			const parsed = draftSchema.safeParse(draft);
			if (parsed.success) {
				setRecipient((r) => ({ ...r, ...parsed.data.recipient }));
				setNote(parsed.data.note ?? "");
				if (parsed.data.note) setNoteOpen(true);
				setOther(parsed.data.other ?? false);
				if (parsed.data.receiver) setReceiver(parsed.data.receiver);
			}
		} catch {
			/* No usable draft: start empty. */
		}
	}, []);
	useEffect(() => {
		if (!hydrated) return;
		try {
			sessionStorage.setItem(
				DRAFT_KEY,
				JSON.stringify({ recipient, note, other, receiver }),
			);
		} catch {
			/* Storage blocked: the form still works, it just is not kept. */
		}
	}, [hydrated, recipient, note, other, receiver]);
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
		const media = matchMedia("(min-width: 760px)");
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
	// The receiver travels with the quote once it is complete; the order is created from that quote.
	const receiverSent = { name: receiver.name.trim(), mobile: receiver.mobile };
	const receiverValid = receiverSchema.safeParse(receiverSent).success;
	const bodyKey = JSON.stringify({
		lines: cart,
		recipient: sent,
		...(other && receiverValid ? { receiver: receiverSent } : {}),
	});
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
					if (!result.options.length) stop("no_shipping_options");
					// Preselect the carrier staff chose ("Chọn sẵn", owner 11/11), else the cheapest, so the total shows
					// right away; the shopper can still change it.
					const first =
						result.options.find((o) => o.preferred) ??
						[...result.options].sort(
							(a, b) => a.customerFee - b.customerFee,
						)[0];
					if (first) setSelected(first.ref);
				})
				.catch((e) => {
					if (run !== shippingRun.current) return;
					// Sold out while the shopper was here: asking again gives the same answer, only the cart can change it.
					if (
						e instanceof PublicApiError &&
						["INSUFFICIENT_AVAILABLE", "VARIANT_UNAVAILABLE"].includes(e.code)
					) {
						setShippingState("stock");
						stop("stock");
						return;
					}
					setShippingState("error");
					stop("shipping_load_failed");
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
		const timer = setTimeout(() => confirmNow.current(), typing ? 300 : 0);
		return () => clearTimeout(timer);
		// confirmNow reads the latest recipient, note and coupon; rerun only when the request itself would change.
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
	// SHIPPING_CHANGED reloads the services once per address (and again after a quote succeeds).
	const shippingReloaded = useRef(false);
	useEffect(() => {
		shippingReloaded.current = false;
	}, [shippingKey]);
	// Confirm the price for what is on the page now. A timer or a voucher check that answers later must go through this
	// ref: the functions it closed over still hold the recipient, carrier and voucher of the moment it started.
	const confirmNow = useRef((_coupon?: string) => {});
	useLayoutEffect(() => {
		confirmNow.current = (coupon = couponCode) => {
			const option = options.find((o) => o.ref === selected);
			if (option) void choose(option, coupon);
		};
	});
	async function choose(option: ShippingOption, coupon: string) {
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
			// A notice (order refused, price or service changed) stays: this new price is what it speaks of.
			setQuote(next);
			shippingReloaded.current = false;
			if (!shippingSent.current) {
				shippingSent.current = true;
				const list = checkoutItems();
				track("add_shipping_info", {
					shipping_tier: option.carrierName,
					value: list.reduce((n, i) => n + i.price * i.quantity, 0),
					items: list,
				});
			}
		} catch (e) {
			if (run === selectionRun.current) {
				setSelected("");
				stop("quote_failed");
				// The carrier or its fee changed since the list was loaded (CRM, Task 492): load the services again and
				// say so, as after an order refused for a changed price.
				// Only once: a CRM that keeps refusing must not reload and re-quote in a loop.
				if (
					e instanceof PublicApiError &&
					e.code === "SHIPPING_CHANGED" &&
					!shippingReloaded.current
				) {
					shippingReloaded.current = true;
					setSourceNotice(message(e));
					setError("");
					setRetryShipping((x) => x + 1);
				} else
					setError(
						"Chưa thể xác nhận phí giao hàng. Vui lòng chọn lại dịch vụ.",
					);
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
				// The buyer's phone once typed: a birthday code is checked against it (CRM, Task 213).
				body: JSON.stringify({
					couponCode: code,
					lines: cart,
					...(/^0\d{9}$/.test(recipient.mobile)
						? { mobile: recipient.mobile }
						: {}),
				}),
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
				// Another phone typed: the gift link stays (the right phone may still be typed).
				if (
					code === readGiftCode() &&
					failure !== "UNAVAILABLE" &&
					failure !== "OTHER_PHONE"
				)
					dropGiftCode();
				return;
			}
			setCouponCode(code);
			setCouponPreview(body.data.coupon.amount);
			confirmNow.current(code);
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
		confirmNow.current("");
	}
	// The server says no order was created (the shop source refused it, or points are not open yet) and keeps that answer for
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
		if (
			code === "REQUOTE_REQUIRED" ||
			code === "SHIPPING_OPTION_INVALID" ||
			code === "SHIPPING_CHANGED"
		)
			return "Giá hoặc dịch vụ đã thay đổi. Vui lòng kiểm tra và chọn lại dịch vụ trước khi đặt hàng.";
		if (code === "STOCK_CHECK_UNAVAILABLE" || code === "CHECKOUT_BUSY")
			return "Chưa xác nhận được tồn kho với kho hàng ELIMAZ, đơn chưa được tạo. Vui lòng bấm Đặt hàng lại sau ít giây.";
		if (code === "INSUFFICIENT_AVAILABLE" || code === "VARIANT_UNAVAILABLE")
			return "Một sản phẩm không còn đủ số lượng. Vui lòng kiểm tra lại giỏ hàng.";
		if (code === "CHECKOUT_PAUSED")
			return "ELIMAZ đang tạm dừng nhận đơn trên website, đơn chưa được tạo. Vui lòng quay lại sau hoặc nhắn ELIMAZ qua Zalo.";
		if (code === "PAYMENT_METHOD_UNAVAILABLE")
			return "ELIMAZ vừa tạm ngừng nhận chuyển khoản, đơn chưa được tạo. Đơn đã đổi sang thanh toán khi nhận hàng; vui lòng bấm Đặt hàng lại nếu bạn đồng ý.";
		if (code === "NOT_STARTED")
			return "Lần gửi trước chưa tạo đơn. Giỏ hàng đã thay đổi, vui lòng chọn lại dịch vụ giao hàng rồi bấm Đặt hàng.";
		if (sourceRefused.includes(code))
			return "Kho hàng ELIMAZ chưa nhận đơn này nên đơn chưa được tạo. Vui lòng kiểm tra lại thông tin rồi bấm Đặt hàng lại.";
		// Same key, so trying again later can never make a second order.
		if (code === "RATE_LIMITED" || code === "CRM_UNAVAILABLE")
			return "Kho hàng ELIMAZ đang bận. Vui lòng đợi ít phút rồi bấm Đặt hàng lại; ELIMAZ không tạo đơn trùng.";
		return "Chưa xác định được kết quả gửi đơn. Vui lòng kiểm tra lại bằng nút bên dưới; đừng đặt thêm đơn mới.";
	}
	const noticeBox = useRef<HTMLDivElement>(null);
	/** Why the order was refused: above the form, brought into view (the button is at the other end on phones). */
	function notice(text: string) {
		setSourceNotice(text);
		requestAnimationFrame(() =>
			noticeBox.current?.scrollIntoView({ block: "center" }),
		);
	}
	async function send(saved: PendingCheckout, resumeOnly = false) {
		if (submitting.current) return;
		submitting.current = true;
		setBusy(true);
		setError("");
		setSourceNotice("");
		try {
			const result = await commerceRequest("checkouts", checkoutResultSchema, {
				body: {
					quoteId: saved.quoteId,
					quoteVersion: saved.quoteVersion,
					idempotencyKey: saved.idempotencyKey,
					...(saved.paymentMethod
						? { paymentMethod: saved.paymentMethod }
						: {}),
					...(resumeOnly ? { resumeOnly: true } : {}),
					...(affiliate && referralInput.trim()
						? { referralCode: referralInput.trim() }
						: {}),
				},
			});
			ordered.current = true;
			try {
				sessionStorage.removeItem(DRAFT_KEY);
			} catch {
				/* Nothing to clear. */
			}
			router.push(
				"/ket-qua-dat-hang?intent=" + encodeURIComponent(result.intentRef),
			);
		} catch (e) {
			stop("submit_failed", {
				error_code: e instanceof PublicApiError ? e.code : "NETWORK",
			});
			if (e instanceof PublicApiError && e.code.startsWith("COUPON_")) {
				// The CRM refused the voucher (spent by this phone, over…): no order. Take it off, keep the carrier, confirm
				// the price without it; the next click orders.
				const failure = e.code.slice("COUPON_".length);
				clearPending();
				setPending(null);
				if (couponCode && couponCode === readGiftCode()) dropGiftCode();
				setCouponCode("");
				setCouponPreview(null);
				setCouponError(couponMessage(failure));
				notice(couponMessage(failure));
				if (options.some((o) => o.ref === selected)) confirmNow.current("");
				else setRetryShipping((x) => x + 1);
			} else if (
				e instanceof PublicApiError &&
				e.code === "PAYMENT_METHOD_UNAVAILABLE"
			) {
				// No order was made. Cash is chosen for her, but she presses "Đặt hàng" again herself; the price is confirmed
				// anew because the server may keep the refusal for this quote.
				clearPending();
				setPending(null);
				setQrOff(true);
				setMethod("cod");
				notice(message(e));
				if (options.some((o) => o.ref === selected)) confirmNow.current();
				else setRetryShipping((x) => x + 1);
			} else if (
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
				notice(message(e));
				setError("");
				setRetryShipping((x) => x + 1);
			} else if (e instanceof PublicApiError && notStarted.includes(e.code)) {
				clearPending();
				setPending(null);
				setError(message(e));
			} else setError(message(e));
			// A failed "Tôi là con người" check keeps the pending request and its idempotency key on purpose: a
			// retry ("Kiểm tra lại đơn") resends the same key, so it can never create a second order even if an
			// earlier attempt did reach the CRM.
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
	/** GA4 items for the cart, at the price the shopper sees. */
	function checkoutItems() {
		return cartItems(
			cart,
			items,
			(v) => variantSale(promos, v, time)?.price ?? v.unitPrice,
		);
	}
	useTrackOnce("begin_checkout", status === "ready" && cart.length > 0, () => {
		const list = checkoutItems();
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
	// Lab dock: "Tạm tính" until the order's total is final, then "Tổng thanh toán" (owner 04/11: never two different
	// "Tiền hàng" amounts on one screen).
	const totalLabel = payable != null ? "Tổng thanh toán" : "Tạm tính";
	const totalValue =
		payable != null ? payable : merchandise - (couponAmount ?? 0) + (fee ?? 0);
	const fieldErrors = {
		name:
			recipient.name.trim().length < 2 ? "Nhập họ tên người đặt." : undefined,
		// 07/11 audit G3-15: an empty field asks for it like the others; a wrong one says what is expected.
		mobile: !recipient.mobile.trim()
			? "Nhập số điện thoại."
			: !/^0\d{9}$/.test(recipient.mobile)
				? "Số điện thoại gồm 10 số, bắt đầu bằng 0."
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
		receiverName:
			other && receiver.name.trim().length < 2
				? "Nhập tên người nhận."
				: undefined,
		receiverMobile:
			other && !/^0\d{9}$/.test(receiver.mobile)
				? "Số điện thoại người nhận chưa hợp lệ."
				: undefined,
	};
	const addressReady = recipient.cityId > 0 && recipient.wardId > 0;
	progress.current =
		status === "ready" && cart.length
			? checkoutProgress({
					contactValid:
						!fieldErrors.name &&
						!fieldErrors.mobile &&
						!fieldErrors.email &&
						!fieldErrors.receiverName &&
						!fieldErrors.receiverMobile,
					addressValid: addressReady && !fieldErrors.address,
					shippingConfirmed: !!quote && !expired,
				})
			: "";
	// Leaving checkout without an order (closing the tab, switching app, going to another page of the shop): how far
	// the form got and the last thing that stopped it. Sent once per visit; the first time the page is hidden counts.
	useEffect(() => {
		let sent = false;
		const leave = (e?: Event) => {
			if (sent || ordered.current || !progress.current) return;
			if (
				e?.type === "visibilitychange" &&
				document.visibilityState !== "hidden"
			)
				return;
			sent = true;
			track("checkout_leave", {
				step: progress.current,
				...(lastStop.current ? { last_stop: lastStop.current } : {}),
				transport_type: "beacon",
			});
		};
		document.addEventListener("visibilitychange", leave);
		window.addEventListener("pagehide", leave);
		return () => {
			document.removeEventListener("visibilitychange", leave);
			window.removeEventListener("pagehide", leave);
			leave(); // A link to another page of the shop unmounts checkout without hiding the page.
		};
	}, []);
	const steps = (
		<nav className="steps" aria-label="Các bước đặt hàng">
			<span>01 Giỏ hàng</span>
			<span aria-hidden="true">›</span>
			<b className="active" aria-current="step">
				02 Thông tin
			</b>
			<span aria-hidden="true">›</span>
			<span>03 Hoàn tất</span>
		</nav>
	);
	if (!hydrated || status === "loading")
		return (
			<div className="checkout-page state-page">
				{steps}
				<h1 className="sr-only">Thông tin đặt hàng</h1>
				<StateBlock
					icon="clock"
					role="status"
					title="Đang kiểm tra giỏ hàng…"
				/>
			</div>
		);
	if (status === "error")
		return (
			<div className="checkout-page state-page">
				{steps}
				<h1 className="sr-only">Thông tin đặt hàng</h1>
				<StateBlock
					icon="info"
					role="alert"
					title="Chưa tải được giỏ hàng."
					text="Các lựa chọn vẫn được giữ."
				>
					<button className="btn btn-dark" type="button" onClick={retry}>
						Thử lại
					</button>
				</StateBlock>
			</div>
		);
	if (!cart.length && !pending && all.length > 0 && status === "ready")
		return (
			<div className="checkout-page state-page">
				{steps}
				<StateBlock
					icon="bag"
					level={1}
					title="Chưa chọn món nào để đặt"
					text="Quay lại giỏ hàng và tích chọn những món bạn muốn mua."
				>
					<Link className="btn btn-dark" href="/gio-hang">
						Quay lại giỏ hàng
					</Link>
				</StateBlock>
			</div>
		);
	if (!cart.length && !pending)
		return (
			<div className="checkout-page state-page">
				{steps}
				<StateBlock
					icon="bag"
					level={1}
					title="Giỏ hàng còn trống"
					text="Khám phá sản phẩm mới và chọn món bạn yêu thích."
				>
					<Link className="btn btn-dark" href="/san-pham">
						Khám phá sản phẩm
					</Link>
				</StateBlock>
			</div>
		);
	// The code box stays in the form on every width: in the summary it pushed the total and "Đặt hàng" below the
	// fold on a 900px-high desktop (owner chose this 2026-10-24 after comparing both).
	const couponBlock = promos?.flags.voucher ? (
		<details
			className="disc checkout-note checkout-coupon"
			open={couponOpen}
			onToggle={(e) => setCouponOpen(e.currentTarget.open)}
		>
			<summary>
				<Icon name="gift" /> Nhập mã ưu đãi
			</summary>
			{couponCode ? (
				<div className="capplied coupon-applied" role="status">
					<Icon name="gift" />
					<span>
						<b>
							{couponCode === giftCode ? "Quà sinh nhật" : "Đã áp dụng"}{" "}
							{couponCode}
							{couponAmount != null && <> · −{money(couponAmount)}</>}
						</b>
						<small>
							Mỗi đơn dùng một mã. Mức giảm cuối cùng được tính lại khi đặt
							hàng.
						</small>
					</span>
					<button type="button" className="lnk" onClick={removeCoupon}>
						Bỏ mã
					</button>
				</div>
			) : (
				<>
					<div className="cform coupon-row">
						<input
							id="couponCode"
							className="inp"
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
							className="btn btn-dark"
							disabled={!couponInput.trim() || couponBusy}
							onClick={() => void applyCoupon()}
						>
							{couponBusy ? "Đang kiểm tra…" : "Áp dụng"}
						</button>
					</div>
					{couponError && (
						<em className="ferr field-error" id="couponError" role="alert">
							{couponError}
						</em>
					)}
					<small className="muted coupon-hint">
						Mỗi đơn dùng một mã. Mức giảm cuối cùng được tính lại khi đặt hàng.
					</small>
				</>
			)}
		</details>
	) : null;
	// CTV programme: a typed code never blocks the order; a wrong one only shows a note (the CRM decides who is credited).
	async function checkReferral() {
		const typed = referralInput.trim();
		setReferralError("");
		if (!typed) return;
		if (!/^[A-Za-z0-9]{4,12}$/.test(typed)) {
			setReferralError("Mã giới thiệu không đúng");
			return;
		}
		try {
			const res = await fetch(
				"/api/affiliate/code?c=" + encodeURIComponent(typed),
			);
			const body = (await res.json()) as { valid?: boolean | null };
			// The box changed while this was on its way: an answer about another code.
			if (referralNow.current !== typed) return;
			if (body.valid === false) {
				setReferralTyped(undefined);
				setReferralError("Mã giới thiệu không đúng");
			} else setReferralTyped(body.valid === true ? typed.toUpperCase() : null);
		} catch {
			// Could not check: say nothing, the order is not blocked.
			if (referralNow.current === typed) setReferralTyped(null);
		}
	}
	// Who the CRM will credit, as far as the website knows (its rule: a live typed code beats the link, a wrong one
	// leaves the link). Unknown → no line, never a name that may be wrong. No link → no line (nothing below moves).
	const referralBy =
		affiliate?.by &&
		(referralTyped === undefined ? affiliate.by : referralTyped);
	const referralBlock = affiliate ? (
		<>
			{referralBy && (
				<p className="muted" data-testid="referral-by">
					Được giới thiệu bởi: <b>{referralBy}</b>
				</p>
			)}
			<details className="disc checkout-note checkout-referral">
				<summary>
					<Icon name="plus" /> Mã giới thiệu (nếu có)
				</summary>
				<input
					id="referralCode"
					className="inp"
					aria-label="Mã giới thiệu (nếu có)"
					placeholder="Mã giới thiệu"
					value={referralInput}
					onChange={(e) => {
						setReferralInput(e.target.value);
						setReferralError("");
						referralNow.current = e.target.value.trim();
						setReferralTyped(undefined);
					}}
					onBlur={() => void checkReferral()}
					maxLength={40}
					autoComplete="off"
					autoCapitalize="characters"
					aria-invalid={referralError ? true : undefined}
					aria-describedby={referralError ? "referralError" : undefined}
				/>
				{referralError && (
					<em className="ferr field-error" id="referralError" role="alert">
						{referralError}
					</em>
				)}
			</details>
		</>
	) : null;
	// Lab: "Đơn hàng (N món)", N counting pieces (two of one model are two món).
	const orderLabel = `Đơn hàng (${cart.reduce((n, l) => n + l.quantity, 0)} món)`;
	// Lab "Thanh lịch tối giản" checkout (checkoutFull): steps, promises, the form on the left; the order on the right
	// (laptops) or folded under one bar at the top (phones); "Đặt hàng" in the summary or the bottom bar.
	return (
		<div className="checkout-page">
			{steps}
			<ul className="trustrow checkout-trust" aria-label="Cam kết của ELIMAZ">
				{freeShipThreshold ? (
					<li>
						<Icon name="truck" /> Miễn phí giao từ {money(freeShipThreshold)}
					</li>
				) : null}
				<li>
					<Icon name="shield" /> Kiểm tra hàng khi nhận
				</li>
				<li>
					<Icon name="swap" /> Đổi size trong 7 ngày
				</li>
				<li>
					<Icon name="lock" /> Bảo mật thông tin
				</li>
			</ul>
			<div className="page-h">
				<h1 className="h-disp">Thông tin đặt hàng</h1>
			</div>
			<div className="cwrap co2 checkout-layout">
				<aside className="co-sum checkout-summary">
					<details
						className="summary-toggle"
						open={desktop || summaryOpen}
						onToggle={(e) => {
							if (!desktop) setSummaryOpen(e.currentTarget.open);
						}}
					>
						<summary className="sumtog">
							<Icon name="bag" />
							<span>{orderLabel}</span>
							<b className="money">{money(totalValue)}</b>
							<Icon name="down" />
						</summary>
						<div className="sum">
							<h2>{orderLabel}</h2>
							<div className="checkout-products">
								{resolved.map(({ line, product, variant }) => {
									const photo =
										product && variant
											? product.galleryByColor[variant.color]?.[0]
											: undefined;
									const unit = variant
										? unitOf(line.variantId, variant.unitPrice)
										: 0;
									return (
										<article key={line.variantId} className="oi">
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
												{/* Owner 04/11: the quantity as a small badge on the photo. */}
												<i aria-label={`Số lượng ${line.quantity}`}>
													{line.quantity}
												</i>
											</span>
											<span>
												<b>{product?.name ?? "Món này đã ngừng bán"}</b>
												{variant && (
													<small>
														{colorLabel(variant.color)} · Size {variant.size}
													</small>
												)}
												{/* Owner 05/11: the cart's "Chỉ còn N" tag, only when 3 or fewer are left (never the exact
												    stock otherwise). */}
												{variant &&
													variant.available > 0 &&
													variant.available <= LOW_STOCK && (
														<span className="ltag oi-low">
															Chỉ còn {variant.available}
														</span>
													)}
											</span>
											{variant ? (
												unit < variant.unitPrice ? (
													<span className="checkout-price is-sale">
														<b className="money sale">
															{money(unit * line.quantity)}
														</b>{" "}
														<s className="was">
															{money(variant.unitPrice * line.quantity)}
														</s>
													</span>
												) : (
													<span className="money">
														{money(unit * line.quantity)}
													</span>
												)
											) : (
												<span>—</span>
											)}
										</article>
									);
								})}
							</div>
							{leftInCart > 0 && status === "ready" && (
								// Owner 05/11 ("sao lại hiển thị text như thế"): one plain line, not a boxed paragraph — the other
								// lines stay in the cart for later, with a way back to it.
								<p className="checkout-left-note">
									<Icon name="info" />
									<span>
										Còn {leftInCart} món khác trong giỏ, không có trong đơn này.{" "}
										<Link href="/gio-hang">Xem giỏ</Link>
									</span>
								</p>
							)}
							<div className="lp line-pair">
								<span>Tiền hàng</span>
								<span className="money">{money(listTotal)}</span>
							</div>
							{listTotal > merchandise && (
								<div className="lp line-pair discount">
									<span>Giảm giá</span>
									<span className="money sale">
										−{money(listTotal - merchandise)}
									</span>
								</div>
							)}
							{couponCode && couponAmount != null && (
								<div
									className="lp line-pair discount"
									data-testid="coupon-line"
								>
									<span>
										{couponCode === giftCode ? "Quà sinh nhật" : "Mã ưu đãi"}{" "}
										{couponCode}
									</span>
									<span className="money sale">−{money(couponAmount)}</span>
								</div>
							)}
							<div className="lp line-pair">
								<span>Phí giao hàng</span>
								<span>
									{/* Owner 06/11 (mockup "sửa lỗi rà soát"): an order at the free-ship threshold reads "Miễn phí"
									    before a service is chosen, as the cart does — the server makes every service free then. */}
									{fee === null &&
									!(freeShipThreshold && forFreeShip >= freeShipThreshold) ? (
										"Chọn dịch vụ"
									) : fee === null || fee === 0 ? (
										<>
											{savedFee ? (
												<s className="was fee-was">{money(savedFee)}</s>
											) : null}{" "}
											<span className="fee-free">Miễn phí</span>
										</>
									) : (
										money(fee)
									)}
								</span>
							</div>
							{/* 07/11 audit G3-02: "Tạm tính" until the total is final (as the bottom bar says) — "Tổng đơn hàng" read like
							    the amount to pay while the delivery fee was still open. */}
							<div className="lp tot line-pair total">
								<span>{payable != null ? "Tổng đơn hàng" : "Tạm tính"}</span>
								<span className="money" data-testid="checkout-total">
									{money(totalValue)}
								</span>
							</div>
							{listTotal > merchandise && (
								<span className="save checkout-saved">
									Bạn tiết kiệm {money(listTotal - merchandise)}
								</span>
							)}
							<p className="cod checkout-cod">
								<Icon name="cash" />{" "}
								{method === "bank_qr"
									? "Chuyển khoản QR · mã hiện ra sau khi đặt hàng"
									: "Thanh toán khi nhận hàng (COD) · được kiểm tra hàng trước khi trả tiền"}
							</p>
						</div>
					</details>
					{freeShipThreshold && valid && !pending && (
						<div
							className={
								"ship freeship-progress checkout-freeship" +
								(forFreeShip >= freeShipThreshold ? " ok" : "")
							}
						>
							<span>
								{forFreeShip >= freeShipThreshold ? (
									<>
										<Icon name="check" /> Đơn đủ điều kiện miễn phí giao hàng.
									</>
								) : (
									<>
										Mua thêm <b>{money(freeShipThreshold - forFreeShip)}</b> để
										được miễn phí giao hàng.
									</>
								)}
							</span>
							<div
								className="b"
								role="progressbar"
								aria-label="Tiến độ miễn phí giao hàng"
								aria-valuemin={0}
								aria-valuemax={freeShipThreshold}
								aria-valuenow={Math.min(forFreeShip, freeShipThreshold)}
							>
								<i
									style={{
										width: `${Math.min(100, (forFreeShip / freeShipThreshold) * 100)}%`,
									}}
								/>
							</div>
						</div>
					)}
					{!pending && (
						// Laptop: the slot keeps the button's place in the summary; while it is out of sight the same
						// button docks at the bottom of the screen with the total (lab "Thanh lịch tối giản", 03/11).
						<div className="odock-slot" ref={dockSlot}>
							<div
								ref={dock}
								className={
									"odock order-dock " +
									(keyboard ? "keyboard-open" : "") +
									(slotHidden ? " show" : "")
								}
							>
								<div className="dock-total">
									<small>
										{totalLabel} · {count} món
									</small>
									<b className="money">{money(totalValue)}</b>
									{/* Owner 05/11: the docked bar also says what the order saves. */}
									{listTotal > merchandise && (
										<span className="dock-save">
											Tiết kiệm {money(listTotal - merchandise)}
										</span>
									)}
								</div>
								<button
									type="submit"
									form="checkout-form"
									className="btn btn-buy button buy"
									ref={submitButton}
									disabled={
										busy ||
										!valid ||
										priceChanges.length > 0 ||
										(!!sourceNotice && !quote) ||
										(!!selected && !quote && !expired && recipientValid)
									}
								>
									{busy ? "Đang gửi…" : "Đặt hàng"}
									{/* Lab laptop: "Đặt hàng · total" in the summary; the docked bar shows the total beside it. */}
									{/* Only a final total goes on the button (07/11 audit G3-02). */}
									{!busy && payable != null && (
										<span className="in-sum" aria-hidden="true">
											{" "}
											· {money(totalValue)}
										</span>
									)}
								</button>
							</div>
						</div>
					)}
				</aside>
				{pending ? (
					<section className="fsec checkout-form checkout-recovery">
						<h2>Kiểm tra đơn đang gửi</h2>
						<p>Giữ nguyên yêu cầu để tránh tạo trùng đơn.</p>
						{cartChanged && (
							<div className="warnbox notice">
								<Icon name="info" />
								<span>
									Giỏ hàng đã thay đổi sau lần gửi này. Kiểm tra lại chỉ xem lần
									gửi trước đã thành đơn chưa, không đặt theo giỏ cũ.
								</span>
							</div>
						)}
						{error && (
							<em role="alert" className="ferr field-error">
								{error}
							</em>
						)}
						<div className="row2">
							<button
								className="btn btn-dark"
								type="button"
								onClick={() => send(pending, cartChanged)}
								disabled={busy}
							>
								{busy ? "Đang kiểm tra…" : "Kiểm tra lại đơn"}
							</button>
							<Link href="/thong-tin/lien-he" className="btn btn-line">
								Liên hệ về đơn hàng
							</Link>
						</div>
					</section>
				) : (
					<form
						id="checkout-form"
						className="checkout-form"
						noValidate
						onSubmit={async (e) => {
							e.preventDefault();
							setError("");
							track("checkout_submit", { step: progress.current });
							const invalidFields = Object.entries(fieldErrors)
								.filter(([, message]) => message)
								.map(([field]) => field);
							if (invalidFields.length) {
								stop("invalid_fields", { fields: invalidFields });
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
								stop("price_review");
								setError(
									"Vui lòng kiểm tra và xác nhận giá cập nhật trước khi đặt.",
								);
								return;
							}
							if (!valid) {
								stop("stock");
								setError("Vui lòng kiểm tra số lượng trong giỏ hàng.");
								return;
							}
							if (!quote || !selected || expired) {
								stop("no_shipping");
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
								...(bankQr && !qrOff ? { paymentMethod: method } : {}),
								lines: quote.lines.map((l) => ({
									variantId: l.variantId,
									quantity: l.quantity,
								})),
							};
							try {
								keepPending(saved);
							} catch {
								stop("storage");
								setError(
									"Trình duyệt chưa cho phép lưu yêu cầu. Vui lòng bật lưu trữ rồi thử lại.",
								);
								return;
							}
							setPending(saved);
							await send(saved);
						}}
					>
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
							<div
								className="warnbox checkout-source-notice"
								role="alert"
								ref={noticeBox}
							>
								<Icon name="info" />
								<span>{sourceNotice}</span>
							</div>
						)}
						<section className="fsec">
							<h2>
								<i>01</i>Người đặt hàng
							</h2>
							<div className="two">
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
								placeholder="Nhận xác nhận đơn qua email"
								type="email"
								value={recipient.email}
								onChange={(e) => change("email", e.target.value)}
								inputMode="email"
								autoComplete="email"
								maxLength={200}
								error={showErrors ? fieldErrors.email : undefined}
							/>
							<div className={"other" + (other ? " on" : "")}>
								<label className="chk">
									<input
										type="checkbox"
										checked={other}
										onChange={(e) => {
											setOther(e.target.checked);
											if (e.target.checked)
												requestAnimationFrame(() =>
													document.getElementById("receiverName")?.focus({
														preventScroll: true,
													}),
												);
										}}
									/>{" "}
									<span>
										<b>Giao cho người khác nhận</b>
										<small>
											{other
												? "ELIMAZ xác nhận đơn với bạn, gọi người nhận khi giao."
												: "Mua tặng hoặc nhờ người nhà nhận giúp."}
										</small>
									</span>
								</label>
								{other && (
									<div className="two">
										<FormField
											id="receiverName"
											label="Họ tên người nhận"
											placeholder="Ví dụ: Trần Thu Hà"
											value={receiver.name}
											onChange={(e) =>
												setReceiver((r) => ({ ...r, name: e.target.value }))
											}
											required
											minLength={2}
											maxLength={100}
											autoComplete="off"
											error={showErrors ? fieldErrors.receiverName : undefined}
										/>
										<FormField
											id="receiverMobile"
											label="Số điện thoại người nhận"
											placeholder="Shipper gọi số này"
											type="tel"
											value={receiver.mobile}
											onChange={(e) =>
												setReceiver((r) => ({
													...r,
													mobile: e.target.value
														.replace(/\s/g, "")
														.replace(/^\+84/, "0"),
												}))
											}
											required
											inputMode="tel"
											autoComplete="off"
											maxLength={14}
											error={
												showErrors ? fieldErrors.receiverMobile : undefined
											}
										/>
									</div>
								)}
							</div>
						</section>
						<section className="fsec">
							<h2>
								<i>02</i>Địa chỉ giao hàng
							</h2>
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
								placeholder="Ví dụ: 12 Nguyễn Trãi"
								value={recipient.address}
								onChange={(e) => change("address", e.target.value)}
								required
								minLength={5}
								maxLength={250}
								autoComplete="shipping street-address"
								error={showErrors ? fieldErrors.address : undefined}
							/>
							<details
								className="disc checkout-note"
								open={noteOpen}
								onToggle={(e) => setNoteOpen(e.currentTarget.open)}
							>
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
									onChange={(e) => {
										++selectionRun.current;
										setNote(e.target.value);
										setQuote(null);
										setSelected("");
									}}
									maxLength={500}
								/>
							</details>
							{couponBlock}
							{referralBlock}
						</section>
						<fieldset className="fsec shipping-section" id="shipping-section">
							<legend className="sr-only">Phương thức giao hàng</legend>
							<h2 aria-hidden="true">
								<i>03</i>Phương thức giao hàng
							</h2>
							{shippingState === "idle" && (
								<p className="muted shipping-prompt">
									Chọn tỉnh và phường/xã để xem dịch vụ giao hàng.
								</p>
							)}
							{shippingState === "loading" && (
								<p className="muted loading shipping-prompt" role="status">
									Đang tìm dịch vụ phù hợp địa chỉ…
								</p>
							)}
							{shippingState === "error" && (
								<div className="warnbox shipping-prompt" role="alert">
									<Icon name="info" />
									<span>
										Chưa tải được dịch vụ và phí giao. Thông tin đã nhập vẫn
										được giữ.
									</span>
									<button
										type="button"
										className="btn btn-line sm"
										onClick={() => setRetryShipping((x) => x + 1)}
									>
										Thử lại
									</button>
								</div>
							)}
							{shippingState === "stock" && (
								<div className="warnbox shipping-prompt" role="alert">
									<Icon name="info" />
									<span>
										<b>Một sản phẩm không còn đủ số lượng.</b> Vui lòng về giỏ
										hàng để đổi size hoặc giảm số lượng. Thông tin đã nhập vẫn
										được giữ.
									</span>
									<Link className="btn btn-line sm" href="/gio-hang">
										Về giỏ hàng
									</Link>
								</div>
							)}
							{shippingState === "ready" && !options.length && (
								<div className="warnbox shipping-prompt" role="status">
									<Icon name="info" />
									<span>
										<b>Chưa có dịch vụ giao phù hợp địa chỉ này.</b> Kiểm tra
										lại địa chỉ hoặc liên hệ ELIMAZ.
									</span>
									<a
										className="btn btn-line sm"
										href={support.zalo}
										target="_blank"
										rel="noopener noreferrer"
									>
										<Icon name="chat" /> Nhắn {support.label}
									</a>
								</div>
							)}
							{expired ? (
								<div className="warnbox shipping-prompt" role="alert">
									<Icon name="info" />
									<span>
										Lựa chọn giao hàng đã hết hiệu lực. Cập nhật phí trước khi
										đặt.
									</span>
									<button
										type="button"
										className="btn btn-line sm"
										onClick={() => setRetryShipping((x) => x + 1)}
									>
										Cập nhật dịch vụ
									</button>
								</div>
							) : (
								options.length > 0 && (
									<div className="shipopts">
										{options.map((option) => (
											<label
												className={
													"radio2 shipping-option" +
													(selected === option.ref ? " on is-selected" : "")
												}
												key={option.ref}
											>
												<input
													type="radio"
													className="sr-only"
													name="shipping"
													value={option.ref}
													checked={selected === option.ref}
													onChange={() => {
														setSelected(option.ref);
														setShippingMissing(false);
														setSourceNotice("");
													}}
												/>
												<i />
												<span>
													<b>{option.carrierName}</b>
													<small>{option.serviceName}</small>
												</span>
												<b>
													{option.customerFee === 0
														? "Miễn phí"
														: money(option.customerFee)}
												</b>
											</label>
										))}
									</div>
								)
							)}
							{eta && options.length > 0 && !expired && (
								<p className="msg delivery-estimate">
									<Icon name="truck" />
									<span>
										Dự kiến nhận hàng
										{cityName(recipient.cityId)
											? ` tại ${cityName(recipient.cityId)}`
											: ""}
										: <strong>{eta}</strong>
									</span>
								</p>
							)}
							{/* The line keeps its height so the form does not jump when the price is confirmed. */}
							{options.length > 0 && !expired && (
								<p className="muted sm shipping-status" role="status">
									{selected && !quote && recipientValid
										? "Đang xác nhận phí…"
										: ""}
								</p>
							)}
							{shippingMissing && !selected && shippingState !== "stock" && (
								<em className="ferr field-error" role="alert">
									Chọn một dịch vụ giao hàng trước khi đặt.
								</em>
							)}
						</fieldset>
						{bankQr && !qrOff && (
							<fieldset className="fsec shipping-section payment-section">
								<legend className="sr-only">Phương thức thanh toán</legend>
								<h2 aria-hidden="true">
									<i>04</i>Phương thức thanh toán
								</h2>
								<div className="shipopts">
									{(
										[
											[
												"bank_qr",
												"Chuyển khoản QR",
												`Quét mã bằng app ngân hàng. ELIMAZ giữ hàng ${bankQr.minutes} phút chờ bạn chuyển.`,
											],
											[
												"cod",
												"Thanh toán khi nhận hàng (COD)",
												"Kiểm tra hàng rồi trả tiền mặt cho nhân viên giao hàng.",
											],
										] as const
									).map(([value, name, about]) => (
										<label
											key={value}
											className={"radio2" + (method === value ? " on" : "")}
										>
											<input
												type="radio"
												className="sr-only"
												name="payment"
												value={value}
												checked={method === value}
												onChange={() => setMethod(value)}
											/>
											<i />
											<span>
												<b>{name}</b>
												<small>{about}</small>
											</span>
										</label>
									))}
								</div>
							</fieldset>
						)}
						{!valid && (
							<div className="warnbox field-error" role="alert">
								<Icon name="info" />
								<span>
									Một sản phẩm không còn đủ số lượng.{" "}
									<Link href="/gio-hang" className="lnk">
										Kiểm tra giỏ hàng
									</Link>
								</span>
							</div>
						)}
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
				)}
			</div>
		</div>
	);
}
