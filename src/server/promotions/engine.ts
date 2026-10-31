/**
 * One server-side promotions engine (spec 22/Q03–Q05). Order: flash-sale unit price → voucher → points.
 * Pure: no I/O. Prices come from the server catalog; the browser never sends prices or discounts.
 * Sources (fixture or Nhanh `promotion/*`, `customer/list`) are read elsewhere and passed in.
 */
export type PromoFlags = {
	voucher: boolean;
	flash: boolean;
	campaigns?: boolean;
	loyalty: boolean;
	/** VND per point when redeeming (LOYALTY_POINT_VALUE); undefined = redemption off. */
	pointValue?: number;
};
export type FlashProgram = {
	/** Website campaign: `prices` only marks which variants it covers; the price is `percent` off the line's own list price. */
	campaign?: {
		id: string;
		revision: number;
		allowCoupon: boolean;
		name: string;
		percent: number;
	};
	id: string;
	name: string;
	startsAt: string;
	endsAt: string;
	/** Sale unit price by variant id (server-owned, from a Nhanh price list or fixture). */
	prices: Record<string, number>;
};
export type Coupon = {
	code: string;
	/** 1 = money, 2 = percent (Nhanh valueType). */
	valueType: 1 | 2;
	value: number;
	valueMax?: number;
	startsAt: string;
	endsAt: string;
	active: boolean;
	/** Uses left according to the source (Nhanh totalCanUsed − totalUsed); Infinity = no limit. */
	remainingUses: number;
	/** Uses the source has counted (Nhanh totalUsed); 0 when unknown. */
	usedCount?: number;
	minOrder?: number;
	maxOrder?: number;
	/** Product codes the coupon applies to; empty = all products. */
	productCodes: string[];
	notWithSale: boolean;
};
export type EngineLine = {
	variantId: string;
	productCode?: string;
	unitPrice: number;
	quantity: number;
};
export type EngineInput = {
	lines: EngineLine[];
	couponCode?: string;
	usePoints?: number;
	/** Points balance of a phone-verified account; undefined = not verified (spec 22/Q04). */
	pointsBalance?: number;
};
export type PricedLine = EngineLine & {
	listPrice: number;
	campaign?: FlashProgram["campaign"];
	flashProgramId?: string;
	/** Integer VND voucher discount allocated to this line (whole line, not per unit). */
	couponDiscount: number;
	pointsDiscount: number;
};
export type EngineResult = {
	lines: PricedLine[];
	merchandiseBeforeDiscounts: number;
	merchandiseTotal: number;
	coupon?: { code: string; amount: number };
	couponError?:
		| "FEATURE_DISABLED"
		| "NOT_FOUND"
		| "INACTIVE"
		| "EXPIRED"
		| "NOT_STARTED"
		| "USED_UP"
		| "MIN_ORDER"
		| "MAX_ORDER"
		| "NO_ELIGIBLE_ITEMS";
	points?: { used: number; amount: number };
	pointsError?: "FEATURE_DISABLED" | "PHONE_NOT_VERIFIED" | "INSUFFICIENT";
	/** Earliest end of an applied flash program: the quote must expire no later than this. */
	priceValidUntil?: string;
};
const t = (iso: string) => Date.parse(iso);
/**
 * Uses left once the website's own ledger is counted. Nhanh's order/add does not validate a coupon and may or may not
 * count web orders in totalUsed, so neither number alone can be trusted:
 *   allowed = remainingUses + usedCount (Nhanh's limit), used = max(usedCount, localUsed).
 * max, not a sum: if Nhanh does count web orders, each web use is already inside usedCount and adding the ledger would
 * count it twice; if it does not, the ledger still blocks reuse. Uses made elsewhere (shop counter) arrive through
 * usedCount. Result: remainingUses − max(0, localUsed − usedCount).
 */
export function couponRemaining(coupon: Coupon, localUsed = 0) {
	return (
		coupon.remainingUses - Math.max(0, localUsed - (coupon.usedCount ?? 0))
	);
}
export function activeFlash(programs: FlashProgram[], now: number) {
	return programs.filter((p) => t(p.startsAt) <= now && now < t(p.endsAt));
}
export const campaignPrice = (listPrice: number, percent: number) =>
	Math.round((listPrice * (100 - percent)) / 100);
/** Stable cheapest winner shared by server catalog and checkout. */
export function cheapestProgram(
	programs: FlashProgram[],
	variantId: string,
	listPrice: number,
) {
	let best: { price: number; program: FlashProgram } | undefined;
	for (const program of programs) {
		const price = program.campaign
			? variantId in program.prices
				? campaignPrice(listPrice, program.campaign.percent)
				: undefined
			: program.prices[variantId];
		if (
			price !== undefined &&
			Number.isSafeInteger(price) &&
			price > 0 &&
			price < listPrice &&
			(!best ||
				price < best.price ||
				(price === best.price && program.id < best.program.id))
		)
			best = { price, program };
	}
	return best;
}
export function enabledPrograms(
	programs: FlashProgram[],
	flags: PromoFlags,
	now: number,
) {
	return activeFlash(
		programs.filter((p) => (p.campaign ? flags.campaigns : flags.flash)),
		now,
	);
}
/** Split an integer amount over weights without losing or inventing a đồng. */
export function allocate(amount: number, weights: number[]) {
	const total = weights.reduce((s, w) => s + w, 0);
	if (!total || amount <= 0) return weights.map(() => 0);
	const raw = weights.map((w) => (amount * w) / total);
	const out = raw.map(Math.floor);
	let rest = amount - out.reduce((s, v) => s + v, 0);
	const order = raw
		.map((r, i) => [r - Math.floor(r), i] as const)
		.sort((a, b) => b[0] - a[0]);
	for (const [, i] of order) {
		if (!rest) break;
		out[i]++;
		rest--;
	}
	return out;
}
export function applyPromotions(
	input: EngineInput,
	ctx: {
		now: number;
		flags: PromoFlags;
		flash: FlashProgram[];
		findCoupon: (code: string) => Coupon | undefined;
		/** Website orders holding a use of this code (the commerce usage ledger). */
		localUses?: (code: string) => number;
	},
): EngineResult {
	const running = enabledPrograms(ctx.flash, ctx.flags, ctx.now);
	let priceValidUntil: string | undefined;
	const lines: PricedLine[] = input.lines.map((line) => {
		const best = cheapestProgram(running, line.variantId, line.unitPrice);
		if (
			best &&
			(!priceValidUntil || t(best.program.endsAt) < t(priceValidUntil))
		)
			priceValidUntil = best.program.endsAt;
		return {
			...line,
			listPrice: line.unitPrice,
			unitPrice: best?.price ?? line.unitPrice,
			flashProgramId: best?.program.id,
			campaign: best?.program.campaign,
			couponDiscount: 0,
			pointsDiscount: 0,
		};
	});
	const merchandiseBeforeDiscounts = lines.reduce(
		(s, l) => s + l.unitPrice * l.quantity,
		0,
	);
	const result: EngineResult = {
		lines,
		merchandiseBeforeDiscounts,
		merchandiseTotal: merchandiseBeforeDiscounts,
		priceValidUntil,
	};
	const code = input.couponCode?.trim().toUpperCase();
	if (code) {
		const coupon = ctx.flags.voucher ? ctx.findCoupon(code) : undefined;
		const error: EngineResult["couponError"] = !ctx.flags.voucher
			? "FEATURE_DISABLED"
			: !coupon
				? "NOT_FOUND"
				: !coupon.active
					? "INACTIVE"
					: ctx.now < t(coupon.startsAt)
						? "NOT_STARTED"
						: ctx.now >= t(coupon.endsAt)
							? "EXPIRED"
							: couponRemaining(coupon, ctx.localUses?.(coupon.code) ?? 0) <= 0
								? "USED_UP"
								: coupon.minOrder &&
										merchandiseBeforeDiscounts < coupon.minOrder
									? "MIN_ORDER"
									: coupon.maxOrder &&
											merchandiseBeforeDiscounts > coupon.maxOrder
										? "MAX_ORDER"
										: undefined;
		if (error || !coupon) result.couponError = error ?? "NOT_FOUND";
		else {
			const eligible = lines.map(
				(l) =>
					(!coupon.productCodes.length ||
						coupon.productCodes.includes(l.productCode ?? "")) &&
					!(coupon.notWithSale && l.flashProgramId) &&
					l.campaign?.allowCoupon !== false,
			);
			const base = lines.reduce(
				(s, l, i) => s + (eligible[i] ? l.unitPrice * l.quantity : 0),
				0,
			);
			if (!base) result.couponError = "NO_ELIGIBLE_ITEMS";
			else {
				let amount =
					coupon.valueType === 1
						? coupon.value
						: Math.floor((base * coupon.value) / 100);
				if (coupon.valueMax) amount = Math.min(amount, coupon.valueMax);
				amount = Math.max(0, Math.min(amount, base));
				const shares = allocate(
					amount,
					lines.map((l, i) => (eligible[i] ? l.unitPrice * l.quantity : 0)),
				);
				lines.forEach((l, i) => {
					l.couponDiscount = shares[i];
				});
				result.coupon = { code: coupon.code, amount };
				result.merchandiseTotal -= amount;
			}
		}
	}
	if (input.usePoints) {
		if (!ctx.flags.loyalty || !ctx.flags.pointValue)
			result.pointsError = "FEATURE_DISABLED";
		else if (input.pointsBalance === undefined)
			result.pointsError = "PHONE_NOT_VERIFIED";
		else if (
			!Number.isInteger(input.usePoints) ||
			input.usePoints < 0 ||
			input.usePoints > input.pointsBalance
		)
			result.pointsError = "INSUFFICIENT";
		else {
			const amount = Math.min(
				input.usePoints * ctx.flags.pointValue,
				result.merchandiseTotal,
			);
			const used = Math.ceil(amount / ctx.flags.pointValue);
			const shares = allocate(
				amount,
				lines.map((l) => l.unitPrice * l.quantity - l.couponDiscount),
			);
			lines.forEach((l, i) => {
				l.pointsDiscount = shares[i];
			});
			result.points = { used, amount };
			result.merchandiseTotal -= amount;
		}
	}
	return result;
}
