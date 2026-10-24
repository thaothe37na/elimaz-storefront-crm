"use client";
import { useMemo, useSyncExternalStore } from "react";
import {
	addCartLine,
	applyPurchasedLines,
	type CartLine,
	type CartState,
	parseCart,
	reduceCartLine,
	removeCartLineChecked,
	replaceCartLine,
	writableCartState,
} from "./model";

const key = "elimaz-cart-v1",
	event = "elimaz-cart-change";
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
// Every app writer uses one origin-scoped lock. Never await network work inside it.
async function changeCart(change: (state: CartState) => CartState) {
	if (!navigator.locks) throw new Error("CART_LOCK_UNSUPPORTED");
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 5000);
	try {
		await navigator.locks.request(
			key,
			{ mode: "exclusive", signal: controller.signal },
			() => {
				const state = writableCartState(localStorage.getItem(key));
				const next = change(state);
				// Cart and cleanup receipts commit in a single atomic storage write.
				localStorage.setItem(key, JSON.stringify(next));
				window.dispatchEvent(new Event(event));
			},
		);
	} finally {
		clearTimeout(timer);
	}
}
export function cartWriteMessage(error: unknown) {
	if (error instanceof Error && error.message === "CART_LOCK_UNSUPPORTED")
		return "Trình duyệt chưa hỗ trợ lưu giỏ an toàn. Vui lòng cập nhật hoặc dùng trình duyệt khác.";
	if (error instanceof Error && error.name === "AbortError")
		return "Chưa thể cập nhật giỏ lúc này. Vui lòng thử lại sau ít giây.";
	return null;
}
export function addToCart(line: CartLine) {
	return changeCart((state) => ({
		...state,
		lines: addCartLine(state.lines, line),
	}));
}
export function useCart() {
	const raw = useSyncExternalStore(subscribe, snapshot, () => "");
	return useMemo(() => parseCart(raw), [raw]);
}
export function replaceInCart(
	expected: CartLine,
	replacement: CartLine,
	available: number,
) {
	return changeCart((state) => ({
		...state,
		lines: replaceCartLine(state.lines, expected, replacement, available),
	}));
}
export function confirmRemoveFromCart(expected: CartLine) {
	return changeCart((state) => ({
		...state,
		lines: removeCartLineChecked(state.lines, expected),
	}));
}
/** "Hoàn tác" after a remove: the line goes back where it was (merged if the same SKU was added again meanwhile). */
export function restoreToCart(line: CartLine, index: number) {
	return changeCart((state) => {
		const merged = addCartLine(state.lines, line);
		if (state.lines.some((l) => l.variantId === line.variantId))
			return { ...state, lines: merged };
		const restored = merged.filter((l) => l.variantId !== line.variantId);
		restored.splice(Math.min(index, restored.length), 0, line);
		return { ...state, lines: restored };
	});
}
// A draft decrement may remain above stock; checkout stays blocked until resolved.
export function reduceInCart(expected: CartLine) {
	return changeCart((state) => ({
		...state,
		lines: reduceCartLine(state.lines, expected),
	}));
}
export function applyPurchaseToCart(orderRef: string, lines: CartLine[]) {
	return changeCart((state) =>
		applyPurchasedLines(
			state,
			orderRef,
			lines,
			!!localStorage.getItem("elimaz-applied-" + orderRef),
		),
	);
}
