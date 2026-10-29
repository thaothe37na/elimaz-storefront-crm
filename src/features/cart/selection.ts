"use client";
import { useMemo, useSyncExternalStore } from "react";
import type { CartLine } from "./model";

/**
 * Which cart lines the shopper ticked to buy (owner 29/10, approved cart redesign). Stored apart from the cart as the
 * variant ids left unticked, so the cart format, the cross-tab lock and the post-order cleanup stay as they were: a
 * new line is ticked, an order removes only what it bought, and what was left unticked stays in the cart.
 */
const key = "elimaz-cart-skip-v1",
	event = "elimaz-cart-skip-change";

export function parseSkip(raw: string | null | undefined): Set<string> {
	try {
		const value = JSON.parse(raw || "[]");
		return new Set(
			Array.isArray(value)
				? value
						.filter((v): v is string => typeof v === "string" && v.length <= 80)
						.slice(0, 30)
				: [],
		);
	} catch {
		return new Set();
	}
}
/** Lines that are ticked and can be bought now (a known SKU with stock); unknown availability counts as buyable. */
export function selectedLines(
	lines: CartLine[],
	skip: Set<string>,
	soldOut: (variantId: string) => boolean = () => false,
) {
	return lines.filter((l) => !skip.has(l.variantId) && !soldOut(l.variantId));
}

function snapshot() {
	try {
		return localStorage.getItem(key) ?? "";
	} catch {
		return "";
	}
}
function subscribe(notify: () => void) {
	const storage = (e: StorageEvent) => {
		if (e.key === key || e.key === null) notify();
	};
	window.addEventListener("storage", storage);
	window.addEventListener(event, notify);
	return () => {
		window.removeEventListener("storage", storage);
		window.removeEventListener(event, notify);
	};
}
export function useCartSkip() {
	const raw = useSyncExternalStore(subscribe, snapshot, () => "");
	return useMemo(() => parseSkip(raw), [raw]);
}
function write(next: Set<string>) {
	try {
		if (next.size) localStorage.setItem(key, JSON.stringify([...next]));
		else localStorage.removeItem(key);
	} catch {
		/* Storage blocked: every line counts as ticked. */
	}
	window.dispatchEvent(new Event(event));
}
/** Ticks (skipped = false) or unticks the given lines; ids no longer in the cart are dropped. */
export function setSkipped(
	variantIds: string[],
	skipped: boolean,
	inCart: string[],
) {
	const live = new Set(inCart);
	const next = new Set([...parseSkip(snapshot())].filter((id) => live.has(id)));
	for (const id of variantIds) {
		if (skipped) next.add(id);
		else next.delete(id);
	}
	write(next);
}
/** A line added again, or swapped for another colour/size, is ticked unless it replaced an unticked one. */
export function carrySkip(from: string | undefined, to: string) {
	const next = parseSkip(snapshot());
	const was = from !== undefined && next.has(from);
	if (from !== undefined) next.delete(from);
	if (was) next.add(to);
	else next.delete(to);
	write(next);
}
