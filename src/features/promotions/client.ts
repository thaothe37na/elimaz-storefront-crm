"use client";
import { useEffect, useState } from "react";
export type PublicProgram = {
	id: string;
	name: string;
	startsAt: string;
	endsAt: string;
	prices: Record<string, number>;
};
export type PromotionState = {
	flags: { voucher: boolean; flash: boolean; loyalty: boolean };
	now: string;
	programs: PublicProgram[];
};
let cache: Promise<PromotionState | null> | null = null;
export function loadPromotions() {
	cache ??= fetch("/api/engagement/promotions", { cache: "no-store" })
		.then((r) => (r.ok ? r.json() : null))
		.then((b) => (b?.data as PromotionState) ?? null)
		.catch(() => null);
	return cache;
}
/** Display-only promotion data (spec 22/Q05). The server quote decides the price actually charged. */
export function usePromotions() {
	const [state, setState] = useState<PromotionState | null>(null);
	useEffect(() => {
		let live = true;
		void loadPromotions().then((s) => live && setState(s));
		return () => {
			live = false;
		};
	}, []);
	return state;
}
export function salePrice(
	state: PromotionState | null,
	variantId: string | undefined,
	now = Date.now(),
) {
	if (!state?.flags.flash || !variantId) return undefined;
	let best: { price: number; endsAt: string; name: string } | undefined;
	for (const p of state.programs) {
		const price = p.prices[variantId];
		if (
			Date.parse(p.startsAt) <= now &&
			now < Date.parse(p.endsAt) &&
			price &&
			(!best || price < best.price)
		)
			best = { price, endsAt: p.endsAt, name: p.name };
	}
	return best;
}
/** Server catalog price wins, including campaigns absent from homepage flash programs. */
export function variantSale(
	state: PromotionState | null,
	variant:
		| {
				id: string;
				unitPrice: number;
				saleUnitPrice?: number;
				saleEndsAt?: string;
				saleKind?: "flash" | "campaign";
		  }
		| undefined,
	now = Date.now(),
) {
	if (!variant) return undefined;
	if (
		variant.saleUnitPrice !== undefined &&
		(!variant.saleEndsAt || now < Date.parse(variant.saleEndsAt))
	)
		return {
			price: variant.saleUnitPrice,
			endsAt: variant.saleEndsAt,
			kind: variant.saleKind ?? "flash",
		};
	const flash = salePrice(state, variant.id, now);
	return flash && { ...flash, kind: "flash" as const };
}
export function percentOff(list: number, sale: number) {
	return Math.round((1 - sale / list) * 100);
}
export function useCountdown(target: string | undefined) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!target) return;
		const id = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(id);
	}, [target]);
	if (!target) return null;
	const left = Math.max(0, Date.parse(target) - now);
	const h = Math.floor(left / 3600_000),
		m = Math.floor((left % 3600_000) / 60_000),
		s = Math.floor((left % 60_000) / 1000);
	const text = [h, m, s].map((x) => String(x).padStart(2, "0")).join(" : ");
	return {
		left,
		text,
		// A sale running for days reads "Còn 13 ngày", not "313 : 18 : 19" (owner 29/10); the last day ticks.
		label:
			left >= 86_400_000
				? `Còn ${Math.floor(left / 86_400_000)} ngày`
				: `Kết thúc sau ${text}`,
	};
}
